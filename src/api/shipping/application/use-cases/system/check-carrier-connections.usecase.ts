import { ShippingCarrierError } from '@api/shipping/domain'

import { CarrierConnectionStatus, ICheckCarrierConnections } from '../../interfaces'
import { IShippingCarrierRegistry } from '../../ports'

export default class CheckCarrierConnectionsUseCase implements ICheckCarrierConnections {
  constructor(private readonly registry: IShippingCarrierRegistry) {}

  async execute(): Promise<CarrierConnectionStatus[]> {
    const results: CarrierConnectionStatus[] = []

    for (const name of this.registry.names()) {
      const carrier = this.registry.get(name)
      if (!carrier.checkConnection) continue

      const startedAt = Date.now()
      try {
        await carrier.checkConnection()
        results.push({
          carrier: name,
          status: 'up',
          latencyMs: Date.now() - startedAt,
          error: null,
        })
      } catch (error) {
        const code =
          error instanceof ShippingCarrierError
            ? (error.details as { code?: string }).code
            : undefined
        results.push({
          carrier: name,
          status: code === 'not_configured' ? 'skipped' : 'down',
          latencyMs: Date.now() - startedAt,
          error: code ?? (error instanceof Error ? error.name : 'unknown'),
        })
      }
    }
    return results
  }
}
