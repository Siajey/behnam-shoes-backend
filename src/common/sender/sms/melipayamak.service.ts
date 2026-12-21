import { HttpStatus, Inject, Injectable } from '@nestjs/common'

import { AppError, NonOperationalError } from '@common/errors'
import { ConfigProvider } from '@common/configuration'
import { CONFIG_PROVIDER } from '@common/di'

const REQUEST_TIMEOUT_MS = 15_000

interface SMSProviderConfig {
  readonly apiPath: string
  readonly username: string
  readonly password: string
  readonly from: string
}

export interface SMSProviderResponse {
  readonly Value: string
  readonly RetStatus: number
  readonly StrRetStatus?: string
}

@Injectable()
export default class MelipayamakService {
  private readonly config: SMSProviderConfig

  constructor(
    @Inject(CONFIG_PROVIDER)
    configProvider: ConfigProvider,
  ) {
    if (process.env.NODE_ENV === 'production') this.config = this.getProviderConfig(configProvider)
  }

  async send(to: string, text: string): Promise<SMSProviderResponse> {
    const payload = new URLSearchParams({
      username: this.config.username,
      password: this.config.password,
      to,
      from: this.config.from,
      text,
    })

    let response: Response

    try {
      response = await fetch(this.config.apiPath, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: payload.toString(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch (error) {
      throw this.handleRequestError(error)
    }

    if (!response.ok) {
      throw this.handleHttpError(response.status)
    }

    const result = await this.parseProviderResponse(response)

    if (result.RetStatus !== 1) {
      throw this.providerRejected({
        retStatus: result.RetStatus,
        providerMessage: result.StrRetStatus ?? result.Value,
      })
    }

    return result
  }

  private getProviderConfig(configProvider: ConfigProvider): SMSProviderConfig {
    const apiPath = configProvider.get('SMS_PROVIDER_API_PATH').trim()
    const username = configProvider.get('SMS_PROVIDER_USERNAME').trim()
    const password = configProvider.get('SMS_PROVIDER_PASSWORD').trim()
    const from = configProvider.get('SMS_PROVIDER_FROM').trim()
    let isValidUrl = false

    try {
      const url = new URL(apiPath)
      isValidUrl = url.protocol === 'https:'
    } catch {
      isValidUrl = false
    }

    if (!isValidUrl || !username || !password || !from) {
      throw new NonOperationalError({
        message: 'errors.validation.otp.internalError',
        code: 'OTP_PROVIDER_CONFIGURATION_INVALID',
      })
    }

    return {
      apiPath,
      username,
      password,
      from,
    }
  }

  private async parseProviderResponse(response: Response): Promise<SMSProviderResponse> {
    let body: unknown

    try {
      body = await response.json()
    } catch {
      throw this.providerRejected({
        reason: 'INVALID_JSON_RESPONSE',
      })
    }

    if (
      typeof body !== 'object' ||
      body === null ||
      !('RetStatus' in body) ||
      !('Value' in body) ||
      typeof body.RetStatus !== 'number' ||
      typeof body.Value !== 'string' ||
      ('StrRetStatus' in body && typeof body.StrRetStatus !== 'string')
    ) {
      throw this.providerRejected({
        reason: 'INVALID_PROVIDER_RESPONSE',
      })
    }

    return body as SMSProviderResponse
  }

  private handleRequestError(error: unknown): AppError {
    if (error instanceof Error && error.name === 'TimeoutError') {
      return new AppError({
        message: 'errors.validation.otp.sendTimeout',
        code: 'OTP_SEND_TIMEOUT',
        status: HttpStatus.GATEWAY_TIMEOUT,
        args: undefined,
        details: undefined,
        isOperational: true,
      })
    }

    return this.providerUnavailable({
      reason: 'REQUEST_FAILED',
    })
  }

  private handleHttpError(statusCode: number): AppError {
    if (
      statusCode === HttpStatus.REQUEST_TIMEOUT ||
      statusCode === HttpStatus.TOO_MANY_REQUESTS ||
      statusCode >= HttpStatus.INTERNAL_SERVER_ERROR
    ) {
      return this.providerUnavailable({
        statusCode,
      })
    }

    return this.providerRejected({
      statusCode,
    })
  }

  private providerUnavailable(details?: unknown): AppError {
    return new AppError({
      message: 'errors.validation.otp.providerUnavailable',
      code: 'OTP_PROVIDER_UNAVAILABLE',
      status: HttpStatus.SERVICE_UNAVAILABLE,
      args: undefined,
      details,
      isOperational: true,
    })
  }

  private providerRejected(details?: unknown): AppError {
    return new AppError({
      message: 'errors.validation.otp.providerRejected',
      code: 'OTP_PROVIDER_REJECTED',
      status: HttpStatus.BAD_GATEWAY,
      args: undefined,
      details,
      isOperational: true,
    })
  }
}
