import { Inject, Injectable } from '@nestjs/common'
import { CIRCUIT_BREAKER_FACTORY } from '@common/di'
import { ICircuitBreakerFactory } from '@common/resilience'

import { IHealthProbe, ProbeOutcome } from '../../application/ports'

@Injectable()
export class CircuitBreakersProbe implements IHealthProbe {
  readonly name = 'circuit-breakers'
  readonly group = 'application'
  readonly critical = false
  readonly timeoutMs = 1000
  readonly cacheSeconds = 5

  constructor(@Inject(CIRCUIT_BREAKER_FACTORY) private readonly breakers: ICircuitBreakerFactory) {}

  async check(): Promise<ProbeOutcome> {
    const all = this.breakers.snapshot()
    const open = all.filter((b) => b.state !== 'closed')

    return {
      status: open.length > 0 ? 'degraded' : 'up',
      message: open.length > 0 ? open.map((b) => `${b.name} is ${b.state}`).join('; ') : undefined,
      details: { breakers: all },
    }
  }
}
