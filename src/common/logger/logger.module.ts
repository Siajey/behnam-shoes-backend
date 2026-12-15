import { Global, Module } from '@nestjs/common'
import { LoggerModule } from 'nestjs-pino'

import { APP_LOGGER_SERVICE } from '@common/di'

import { AppLoggerService } from './infrastructure'

const environment = process.env.NODE_ENV
const isProduction = environment === 'production'
const isTest = environment === 'test'

@Global()
@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: isTest ? 'error' : isProduction ? 'info' : 'debug',

        autoLogging: isTest
          ? false
          : {
              ignore: (req: any) => req.originalUrl.includes('/health'),
            },

        transport:
          !isProduction && !isTest
            ? {
                target: 'pino-pretty',
                options: {
                  colorize: true,
                  translateTime: 'SYS:standard',
                },
              }
            : undefined,

        redact: {
          paths: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.token'],
          censor: '[REDACTED]',
        },

        formatters: {
          level(label) {
            return { level: label }
          },
        },

        messageKey: 'message',

        serializers: {
          req(req) {
            return {
              method: req.method,
              url: req.url,
              id: req.id,
            }
          },
          res(res) {
            return { statusCode: res.statusCode }
          },
        },
      },
    }),
  ],
  providers: [
    {
      provide: APP_LOGGER_SERVICE,
      useClass: AppLoggerService,
    },
  ],
  exports: [APP_LOGGER_SERVICE],
})
export default class AppLoggerModule {}
