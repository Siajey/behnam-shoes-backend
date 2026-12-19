import https from 'node:https'

import { HttpStatus, Inject, Injectable } from '@nestjs/common'

import { AppError, NonOperationalError } from '@common/errors'
import { ConfigProvider } from '@common/configuration'
import { User } from '@api/users/domain'
import { CONFIG_PROVIDER } from '@common/di'

import IMessageSender from '../i-message-sender'

const REQUEST_TIMEOUT = 15_000

type SMS_SUBJECT_TYPE = 'OTP'

@Injectable()
export default class SMSService implements IMessageSender {
  constructor(
    @Inject(CONFIG_PROVIDER)
    private readonly configProvider: ConfigProvider,
  ) {}

  async send(
    subject: SMS_SUBJECT_TYPE,
    to: User[],
    message: string,
    _replacement: Record<string, string>,
  ): Promise<void> {
    const isProd = process.env.NODE_ENV === 'production'
    if (isProd) {
      switch (subject) {
        case 'OTP':
          await Promise.all(to.map((user) => this.sendOtp(user, message)))
          break
        default:
          return
      }
    }
  }

  private async sendOtp(user: User, otp: string): Promise<void> {
    const { hostname, port, apiPath, apiToken } = this.getProviderConfig()

    const payload = JSON.stringify({
      to: user.phoneNumber,
      code: otp,
    })

    const requestPath = `${apiPath.replace(/\/+$/, '')}/${encodeURIComponent(apiToken)}`

    await new Promise<void>((resolve, reject) => {
      const request = https.request(
        {
          hostname,
          port,
          path: requestPath,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload),
          },
        },
        (response) => {
          const statusCode = response.statusCode ?? 0

          response.on('error', () => {
            reject(this.providerUnavailable())
          })

          response.on('end', () => {
            if (statusCode >= 200 && statusCode < 300) {
              resolve()
              return
            }

            if (statusCode === 408 || statusCode === 429 || statusCode >= 500) {
              reject(this.providerUnavailable({ statusCode }))
              return
            }

            reject(this.providerRejected({ statusCode }))
          })

          response.resume()
        },
      )

      request.setTimeout(REQUEST_TIMEOUT, () => {
        request.destroy()

        reject(
          new AppError({
            message: 'errors.validation.otp.sendTimeout',
            code: 'OTP_SEND_TIMEOUT',
            status: HttpStatus.GATEWAY_TIMEOUT,
            args: undefined,
            details: undefined,
            isOperational: true,
          }),
        )
      })

      request.on('error', () => {
        reject(this.providerUnavailable())
      })

      request.write(payload)
      request.end()
    })
  }

  private getProviderConfig(): {
    hostname: string
    port: number
    apiPath: string
    apiToken: string
  } {
    const hostname = this.configProvider.get('SMS_PROVIDER_HOST_NAME')
    const port = Number(this.configProvider.get('SMS_PROVIDER_PORT'))
    const apiPath = this.configProvider.get('SMS_PROVIDER_API_PATH')
    const apiToken = this.configProvider.get('SMS_PROVIDER_API_TOKEN')

    const isValid =
      hostname.trim().length > 0 &&
      Number.isInteger(port) &&
      port > 0 &&
      port <= 65_535 &&
      apiPath.startsWith('/') &&
      apiToken.trim().length > 0

    if (!isValid) {
      throw new NonOperationalError({
        message: 'errors.validation.otp.internalError',
        code: 'OTP_PROVIDER_CONFIGURATION_INVALID',
      })
    }

    return { hostname, port, apiPath, apiToken }
  }

  private providerUnavailable(details?: unknown): AppError {
    return new AppError({
      message: 'errors.validation.otp.providerUnavailable',
      code: 'OTP_PROVIDER_UNAVAILABLE',
      status: HttpStatus.SERVICE_UNAVAILABLE,
      args: undefined,
      details,
      isOperational: true,
    })
  }

  private providerRejected(details?: unknown): AppError {
    return new AppError({
      message: 'errors.validation.otp.providerRejected',
      code: 'OTP_PROVIDER_REJECTED',
      status: HttpStatus.BAD_GATEWAY,
      args: undefined,
      details,
      isOperational: true,
    })
  }
}
