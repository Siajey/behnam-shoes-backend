import { Inject, Injectable } from '@nestjs/common'

import { CarrierTracking, IShippingCarrier } from '@api/shipping/application'
import { ShipmentCharges, ShippingCarrierError, TrackingStatus } from '@api/shipping/domain'
import { ConfigProvider } from '@common/configuration'
import { CIRCUIT_BREAKER_FACTORY, CONFIG_PROVIDER } from '@common/di'
import { rialToToman } from '@common/money'
import { CircuitBreakerError, ICircuitBreaker, ICircuitBreakerFactory } from '@common/resilience'

import { isCarrierOutage } from './carrier-outage'

interface TipaxTokenResponse {
  accessToken?: string
  expiresIn?: number
}

interface TipaxEvent {
  date?: string
  description?: string
  branch?: string
}

interface TipaxTrackingResponse {
  status?: string
  statusTitle?: string
  events?: TipaxEvent[]

  contractCode?: string
  orderNo?: string
  contractKindName?: string
  contractStatusName?: string
  contractStatusId?: string
  contractInternalTime?: string
  terminateTime?: string | null
  barcode?: string
  totalWeight?: number
  senderCityName?: string
  receiverCityName?: string
  dispatchCount?: number

  // the price, all in Rial
  shippingCost?: number | null
  packageService?: number | null
  specialService?: number | null
  smsCost?: number | null
  barcodePrintService?: number | null
  tax?: number | null
  discount?: number | null
  finalAmount?: number | null
  prePaidAmount?: number | null
  payInPlaceAmount?: number | null
  paymentKindName?: string | null
}

const DEFAULT_TOKEN_PATH = '/api/OM/v3/Account/token'

const DEFAULT_TRACKING_PATH = '/api/OM/v3/Tracking/BriefTracking/{trackingCode}'

const STATUS_RULES: { status: TrackingStatus; pattern: RegExp }[] = [
  { status: 'returned', pattern: /return|مرجوع|برگشت/i },
  { status: 'failed', pattern: /cancel|undeliver|fail|لغو|ناموفق|تحویل نشد/i },
  {
    status: 'out_for_delivery',
    pattern: /out.?for.?delivery|در حال توزیع|خروج برای تحویل|در مسیر تحویل/i,
  },
  { status: 'delivered', pattern: /deliver|تحویل به گیرنده|تحویل شد/i },
  { status: 'picked_up', pattern: /pick.?up|picked|جمع.?آوری|دریافت از فرستنده|تحویل از فرستنده/i },
  { status: 'created', pattern: /creat|regist|ثبت/i },
]

const classify = (text: string | undefined): TrackingStatus | null =>
  text ? (STATUS_RULES.find((rule) => rule.pattern.test(text))?.status ?? null) : null

const HAS_OFFSET = /(z|[+-]\d{2}:?\d{2})$/i

const parseTehranTime = (value: string): Date =>
  new Date(HAS_OFFSET.test(value) ? value : `${value}+03:30`)

const isRetryable = (status: number): boolean => status >= 500 || status === 429

@Injectable()
export class TipaxCarrier implements IShippingCarrier {
  readonly name = 'tipax'

  private readonly breaker: ICircuitBreaker

  private token: { value: string; expiresAt: number } | null = null

  private pendingLogin: Promise<string> | null = null

  constructor(
    @Inject(CONFIG_PROVIDER)
    private readonly config: ConfigProvider,

    @Inject(CIRCUIT_BREAKER_FACTORY)
    breakers: ICircuitBreakerFactory,
  ) {
    this.breaker = breakers.create({
      name: 'tipax',
      isFailure: isCarrierOutage,
    })
  }

  /** The contract code is 22 digits; the short barcode form is about 13 characters. Both are accepted. */
  isValidTrackingCode(code: string): boolean {
    return /^[a-zA-Z0-9]{10,30}$/.test(code.trim())
  }

  async checkConnection(): Promise<void> {
    if (!this.config.getOptional('TIPAX_USERNAME'))
      throw this.failure('health', 'not_configured', false)

    try {
      this.token = null
      await this.breaker.execute(() => this.accessToken())
    } catch (error) {
      if (error instanceof CircuitBreakerError) throw this.failure('health', 'circuit_open', true)
      throw error
    }
  }

  async track(trackingCode: string): Promise<CarrierTracking> {
    try {
      return await this.breaker.execute(() => this.fetchTracking(trackingCode))
    } catch (error) {
      if (error instanceof CircuitBreakerError) {
        throw this.failure('track', 'circuit_open', true)
      }

      throw error
    }
  }

  private async fetchTracking(trackingCode: string): Promise<CarrierTracking> {
    const path = this.path('TIPAX_TRACKING_PATH', DEFAULT_TRACKING_PATH).replace(
      '{trackingCode}',
      encodeURIComponent(trackingCode.trim()),
    )

    let response = await this.authorized('track', path)

    if (response.status === 401) {
      this.token = null
      response = await this.authorized('track', path)
    }

    if (response.status === 404) {
      return { status: 'created', events: [] }
    }

    if (!response.ok) {
      throw this.failure('track', `http_${response.status}`, isRetryable(response.status))
    }

    const body = await this.json<TipaxTrackingResponse>('track', response)

    return this.toTracking(body)
  }

  private toTracking(body: TipaxTrackingResponse): CarrierTracking {
    const events = (body.events ?? [])
      .flatMap((event) => {
        if (!event.date) return []

        const occurredAt = parseTehranTime(event.date)

        if (Number.isNaN(occurredAt.getTime())) return []

        return [
          {
            key: `${event.date}|${event.description ?? ''}`,
            status: classify(event.description) ?? ('in_transit' as TrackingStatus),
            description: event.description ?? '',
            location: event.branch ?? null,
            occurredAt,
          },
        ]
      })
      .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())

    const currentStatus =
      classify(body.contractStatusName) ?? classify(body.statusTitle) ?? classify(body.status)

    const lastEvent = events[events.length - 1]

    return {
      status: currentStatus ?? lastEvent?.status ?? 'created',
      events,
      charges: this.toCharges(body),
    }
  }

  /** Tipax speaks Rial; the rest of the app speaks Toman, so the conversion happens here, at the edge. */
  private toCharges(body: TipaxTrackingResponse): ShipmentCharges | null {
    // no price in the answer: the shipment keeps whatever price it already has
    if (body.finalAmount === undefined || body.finalAmount === null) return null

    const toman = (rial: number | null | undefined): number => rialToToman(rial ?? 0)

    return {
      freight: toman(body.shippingCost),
      packaging: toman(body.packageService),
      specialService: toman(body.specialService),
      sms: toman(body.smsCost),
      barcodePrint: toman(body.barcodePrintService),
      tax: toman(body.tax),
      discount: toman(body.discount),
      total: toman(body.finalAmount),
      prePaid: toman(body.prePaidAmount),
      payInPlace: toman(body.payInPlaceAmount),
      paymentKind: body.paymentKindName?.trim() || null,
    }
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now()) {
      return this.token.value
    }

    this.pendingLogin ??= this.login().finally(() => {
      this.pendingLogin = null
    })

    return this.pendingLogin
  }

  private async login(): Promise<string> {
    const response = await this.send('login', this.path('TIPAX_TOKEN_PATH', DEFAULT_TOKEN_PATH), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: this.config.get('TIPAX_USERNAME'),
        password: this.config.get('TIPAX_PASSWORD'),
        apiKey: this.config.get('TIPAX_API_KEY'),
      }),
    })

    if (!response.ok) {
      throw this.failure('login', `http_${response.status}`, isRetryable(response.status))
    }

    const body = await this.json<TipaxTokenResponse>('login', response)

    if (!body.accessToken) {
      throw this.failure('login', 'no_token', false)
    }

    const ttlSeconds = body.expiresIn && body.expiresIn > 120 ? body.expiresIn : 3600

    this.token = {
      value: body.accessToken,
      expiresAt: Date.now() + (ttlSeconds - 60) * 1000,
    }

    return body.accessToken
  }

  private async authorized(stage: string, path: string): Promise<Response> {
    const token = await this.accessToken()

    return this.send(stage, path, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    })
  }

  private path(key: string, fallback: string): string {
    return this.config.getOptional(key) ?? fallback
  }

  private async send(stage: string, path: string, init: RequestInit): Promise<Response> {
    const base = (this.config.getOptional('TIPAX_BASE_URL') ?? 'https://omapi.tipax.ir').replace(
      /\/+$/,
      '',
    )

    try {
      return await fetch(`${base}${path}`, {
        ...init,
        signal: AbortSignal.timeout(20_000),
      })
    } catch {
      throw this.failure(stage, 'unreachable', true)
    }
  }

  private async json<T>(stage: string, response: Response): Promise<T> {
    try {
      return (await response.json()) as T
    } catch {
      throw this.failure(stage, 'invalid_response', true)
    }
  }

  private failure(stage: string, code: string, retryable: boolean): ShippingCarrierError {
    return new ShippingCarrierError({ carrier: this.name, stage, code, retryable })
  }
}
