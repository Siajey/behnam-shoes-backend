import { Inject, Injectable } from '@nestjs/common'

import { ICheckCarrierConnections } from '@api/shipping/application'
import { CHECK_CARRIER_CONNECTIONS } from '@common/di'

import { IHealthProbe, ProbeOutcome } from '../../application/ports'

@Injectable()
export class CarrierConnectionsProbe implements IHealthProbe {
  readonly name = 'shipping-carriers'
  readonly group = 'external'
  readonly critical = false
  readonly timeoutMs = 10_000
  readonly cacheSeconds = 300
  readonly slowMs = 6000

  constructor(
    @Inject(CHECK_CARRIER_CONNECTIONS) private readonly checkCarriers: ICheckCarrierConnections,
  ) {}

  async check(): Promise<ProbeOutcome> {
    const carriers = await this.checkCarriers.execute()
    const details = Object.fromEntries(
      carriers.map((c) => [
        c.carrier,
        { status: c.status, latencyMs: c.latencyMs, error: c.error },
      ]),
    )

    const checked = carriers.filter((c) => c.status !== 'skipped')
    if (checked.length === 0)
      return { status: 'skipped', message: 'no carrier has an API configured', details }

    const failing = checked.filter((c) => c.status === 'down')
    if (failing.length > 0) {
      return {
        status: 'down',
        message: failing.map((c) => `${c.carrier}: ${c.error ?? 'no answer'}`).join('; '),
        details,
      }
    }
    return { status: 'up', details }
  }
}
