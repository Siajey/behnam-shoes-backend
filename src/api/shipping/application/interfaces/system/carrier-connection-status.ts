export interface CarrierConnectionStatus {
  carrier: string
  status: 'up' | 'down' | 'skipped'
  latencyMs: number
  error: string | null
}

export interface ICheckCarrierConnections {
  execute(): Promise<CarrierConnectionStatus[]>
}
