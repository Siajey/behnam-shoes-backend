import CircuitBreaker from 'opossum'
import { ILogger } from '@common/logger'

import {
    CircuitBreakerOptions, CircuitState, ICircuitBreaker, ICircuitBreakerFactory,
} from './circuit-breaker.interface'
import { CircuitOpenError, CircuitTimeoutError } from './circuit-breaker.errors'

class OpossumCircuitBreaker implements ICircuitBreaker {
    private readonly breaker: CircuitBreaker<[() => Promise<unknown>], unknown>

    constructor(
        readonly name: string,
        options: CircuitBreakerOptions,
        logger: ILogger,
    ) {
        const isFailure = options.isFailure ?? (() => true)


        this.breaker = new CircuitBreaker<[() => Promise<unknown>], unknown>((operation) => operation(), {
            name,
            timeout: options.timeoutMs ?? false,
            errorThresholdPercentage: options.errorThresholdPercentage ?? 50,
            volumeThreshold: options.volumeThreshold ?? 5,
            rollingCountTimeout: options.rollingWindowMs ?? 10_000,
            resetTimeout: options.resetTimeoutMs ?? 30_000,
            errorFilter: (error: unknown) => !isFailure(error),
        })

        this.breaker.on('open', () =>
            void logger.warn('Circuit opened, calls fail fast for a while', {
                module: 'CircuitBreaker',
                operation: 'open',
                event: 'resilience.circuit.opened',
                data: { circuit: name },
            }),
        )
        this.breaker.on('halfOpen', () =>
            void logger.info('Circuit half open, one trial call is allowed', {
                module: 'CircuitBreaker',
                operation: 'halfOpen',
                event: 'resilience.circuit.half_open',
                data: { circuit: name },
            }),
        )
        this.breaker.on('close', () =>
            void logger.info('Circuit closed, the service is back', {
                module: 'CircuitBreaker',
                operation: 'close',
                event: 'resilience.circuit.closed',
                data: { circuit: name },
            }),
        )
    }

    state(): CircuitState {
        if (this.breaker.halfOpen) return 'half_open'
        return this.breaker.opened ? 'open' : 'closed'
    }

    async execute<T>(operation: () => Promise<T>): Promise<T> {
        let failed = false
        let failure: unknown

        try {
            return (await this.breaker.fire(async () => {
                try {
                    return await operation()
                } catch (error) {
                    failed = true
                    failure = error
                    throw error
                }
            })) as T
        } catch (error) {
            if (failed && error === failure) throw error // the operation's own error, untouched

            const code = (error as { code?: string } | null)?.code
            if (code === 'EOPENBREAKER') throw new CircuitOpenError(this.name)
            if (code === 'ETIMEDOUT') throw new CircuitTimeoutError(this.name)
            throw error
        }
    }

    shutdown(): void {
        this.breaker.shutdown()
    }
}

export class OpossumCircuitBreakerFactory implements ICircuitBreakerFactory {
    private readonly breakers = new Map<string, OpossumCircuitBreaker>()

    constructor(private readonly logger: ILogger) {}

    create(options: CircuitBreakerOptions): ICircuitBreaker {
        const existing = this.breakers.get(options.name)
        if (existing) return existing

        const breaker = new OpossumCircuitBreaker(options.name, options, this.logger)
        this.breakers.set(options.name, breaker)
        return breaker
    }

    onModuleDestroy(): void {
        for (const breaker of this.breakers.values()) breaker.shutdown()
    }
}