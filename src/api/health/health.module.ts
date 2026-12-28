import { Module } from '@nestjs/common'

import { AccountingModule } from '@api/accounting/accounting.module'
import { AuthModule } from '@api/auth'
import { FilesModule } from '@common/files'
import { SessionModule } from '@api/session'
import { ShippingModule } from '@api/shipping/shipping.module'
import { ConfigProvider } from '@common/configuration'
import { DatabaseModule } from '@common/db'
import { CONFIG_PROVIDER, HEALTH_PROBES } from '@common/di'
import CustomCacheModule from '@common/cache/custom-cache.module'

import {
  AccountingAgentProbe,
  CacheProbe,
  CarrierConnectionsProbe,
  CircuitBreakersProbe,
  DatabaseProbe,
  HealthMonitorJob,
  HealthUseCaseProviders,
  HttpReachabilityProbe,
  ObjectStorageProbe,
  ProcessProbe,
} from './infrastructure'
import { AdminHealthController, HealthController } from './presentation'
import { IHealthProbe } from './application'

@Module({
  imports: [
    DatabaseModule,
    CustomCacheModule,
    FilesModule,
    ShippingModule,
    AccountingModule,
    SessionModule,
    AuthModule,
  ],
  controllers: [HealthController, AdminHealthController],
  providers: [
    DatabaseProbe,
    CacheProbe,
    ObjectStorageProbe,
    ProcessProbe,
    CircuitBreakersProbe,
    CarrierConnectionsProbe,
    AccountingAgentProbe,
    {
      provide: HEALTH_PROBES,
      inject: [
        DatabaseProbe,
        CacheProbe,
        ObjectStorageProbe,
        ProcessProbe,
        CarrierConnectionsProbe,
        CircuitBreakersProbe,
        AccountingAgentProbe,
        CONFIG_PROVIDER,
      ],
      useFactory: (
        database: IHealthProbe,
        cache: IHealthProbe,
        storage: IHealthProbe,
        processProbe: IHealthProbe,
        carriers: IHealthProbe,
        breakers: IHealthProbe,
        accounting: IHealthProbe,
        config: ConfigProvider,
      ): IHealthProbe[] => [
        database,
        cache,
        storage,
        processProbe,
        carriers,
        new HttpReachabilityProbe(
          'zibal',
          config.getOptional('ZIBAL_MERCHANT')
            ? (config.getOptional('ZIBAL_BASE_URL') ?? 'https://gateway.zibal.ir')
            : null,
        ),
        breakers,
        accounting,
      ],
    },
    ...HealthUseCaseProviders,
    HealthMonitorJob,
  ],
})
export class HealthModule {}
