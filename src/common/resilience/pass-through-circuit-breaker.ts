import { CircuitBreakerOptions, ICircuitBreaker, ICircuitBreakerFactory } from './circuit-breaker.interface'

export class PassThroughCircuitBreakerFactory implements ICircuitBreakerFactory {
    create(options: CircuitBreakerOptions): ICircuitBreaker {
        return { name: options.name, state: () => 'closed', execute: (operation) => operation() }
    }
}