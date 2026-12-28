import { IHealthProbe, ProbeOutcome } from '../../application/ports'

export class HttpReachabilityProbe implements IHealthProbe {
  readonly group = 'external'
  readonly critical = false
  readonly timeoutMs = 6000
  readonly cacheSeconds = 60
  readonly slowMs = 3000

  constructor(
    readonly name: string,
    private readonly url: string | null,
  ) {}

  async check(): Promise<ProbeOutcome> {
    if (!this.url) return { status: 'skipped', message: 'not configured' }

    const response = await fetch(this.url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    })
    return response.status >= 500
      ? {
          status: 'degraded',
          message: `answers with HTTP ${response.status}`,
          details: { httpStatus: response.status },
        }
      : { status: 'up', details: { httpStatus: response.status } }
  }
}
