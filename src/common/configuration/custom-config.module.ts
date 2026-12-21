import { Global, Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'

import { CONFIG_PROVIDER } from '@common/di'
import { NestConfigProvider } from './nest-config.service'

const ROOT_DIR = process.cwd()

if (
  process.env.NODE_ENV === 'production' &&
  process.env.ROTATION_SECRET_PATH_PREFIX === undefined
) {
  console.log('Set ROTATION_SECRET_PATH_PREFIX environment in docker or nodejs ')
}

@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validatePredefined: true,
      envFilePath: [
        ROOT_DIR + `/env/${process.env.NODE_ENV}/.env`,
        process.env.NODE_ENV === 'production'
          ? `/run/app-secrets/${process.env.ROTATION_SECRET_PATH_PREFIX}-secret-state.env`
          : '',
      ],
    }),
  ],
  providers: [
    {
      provide: CONFIG_PROVIDER,
      useClass: NestConfigProvider,
    },
  ],
  exports: [CONFIG_PROVIDER],
})
export class CustomConfigModule {}
