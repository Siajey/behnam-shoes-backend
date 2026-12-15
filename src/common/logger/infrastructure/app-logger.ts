import { Inject, Injectable } from '@nestjs/common'
import { Params, PinoLogger } from 'nestjs-pino'

import { CONFIG_PROVIDER } from '@common/di'
import { ConfigProvider } from '@common/configuration'

import { ILogger, LogMeta } from '../domain'

@Injectable()
export class AppLoggerService implements ILogger {
  private readonly logger: PinoLogger

  constructor(
    @Inject(CONFIG_PROVIDER)
    config: ConfigProvider,
  ) {
    const environment = config.get('NODE_ENV')

    const isProduction = environment === 'production'
    const isTest = environment === 'test'

    const params: Params = {
      pinoHttp: {
        level: isTest ? 'error' : isProduction ? 'info' : 'debug',

        autoLogging: !isTest,

        transport:
          !isProduction && !isTest
            ? {
                target: 'pino-pretty',
                options: {
                  colorize: true,
                  translateTime: 'SYS:standard',
                  ignore: 'pid,hostname',
                },
              }
            : undefined,

        redact: {
          paths: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.token'],
          censor: '[REDACTED]',
        },

        serializers: {
          req(req) {
            return {
              method: req.method,
              url: req.url,
              id: req.id,
            }
          },
          res(res) {
            return {
              statusCode: res.statusCode,
            }
          },
        },

        base: {
          env: environment,
          app: config.get('APP_NAME') ?? 'app',
        },

        formatters: {
          level(label) {
            return { level: label }
          },
        },

        messageKey: 'message',

        timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
      },
    }

    this.logger = new PinoLogger(params)
    this.logger.setContext(AppLoggerService.name)
  }

  async info(message: string, meta?: LogMeta): Promise<void> {
    this.logger.info(meta ?? {}, message)
  }

  async warn(message: string, meta?: LogMeta): Promise<void> {
    this.logger.warn(meta ?? {}, message)
  }

  async debug(message: string, meta?: LogMeta): Promise<void> {
    this.logger.debug(meta ?? {}, message)
  }

  async error(message: string, meta?: LogMeta): Promise<void> {
    this.logger.error(meta ?? {}, message)
  }
}
