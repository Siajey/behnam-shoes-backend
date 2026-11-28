import { Global, Module } from '@nestjs/common'

import { ConfigProvider, CustomConfigModule } from '@common/configuration'
import { APP_LOGGER_SERVICE, CIRCUIT_BREAKER_FACTORY, CONFIG_PROVIDER } from '@common/di'
import { ILogger } from '@common/logger'

import { ICircuitBreakerFactory } from './circuit-breaker.interface'
import { OpossumCircuitBreakerFactory } from './opossum-circuit-breaker'
import { PassThroughCircuitBreakerFactory } from './pass-through-circuit-breaker'

@Global()
@Module({
    imports: [CustomConfigModule],
    providers: [
        {
            provide: CIRCUIT_BREAKER_FACTORY,
            inject: [CONFIG_PROVIDER, APP_LOGGER_SERVICE],
            useFactory: (config: ConfigProvider, logger: ILogger): ICircuitBreakerFactory =>
                config.getOptional('CIRCUIT_BREAKER_ENABLED') === 'false'
                    ? new PassThroughCircuitBreakerFactory()
                    : new OpossumCircuitBreakerFactory(logger),
        },
    ],
    exports: [CIRCUIT_BREAKER_FACTORY],
})
export default class ResilienceModule {}