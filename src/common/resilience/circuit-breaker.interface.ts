export type CircuitState = 'closed' | 'open' | 'half_open'

export interface CircuitBreakerOptions {
  name: string
  isFailure?: (error: unknown) => boolean
  errorThresholdPercentage?: number
  volumeThreshold?: number
  rollingWindowMs?: number
  resetTimeoutMs?: number
  timeoutMs?: number
}

export interface ICircuitBreaker {
  readonly name: string
  state(): CircuitState
  execute<T>(operation: () => Promise<T>): Promise<T>
}

export interface ICircuitBreakerFactory {
  create(options: CircuitBreakerOptions): ICircuitBreaker
  snapshot(): { name: string; state: CircuitState }[]
}
