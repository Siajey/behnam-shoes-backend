import { HttpStatus, Inject, Injectable } from '@nestjs/common'

import { AppError } from '@common/errors'
import { ConfigProvider } from '@common/configuration'
import { APP_LOGGER_SERVICE, CONFIG_PROVIDER } from '@common/di'
import { User } from '@api/users/domain'
import { ILogger } from '@common/logger'

import IMessageSender from '../i-message-sender'
import MelipayamakService from './melipayamak.service'

const SMS_MESSAGES = {
  OTP: 'کد تأیید شما: {otp}',
} as const

type SmsSubject = keyof typeof SMS_MESSAGES

@Injectable()
export default class SMSService implements IMessageSender {
  constructor(
    private readonly melipayamak: MelipayamakService,

    @Inject(CONFIG_PROVIDER)
    private readonly configService: ConfigProvider,

    @Inject(APP_LOGGER_SERVICE)
    private readonly logger: ILogger,
  ) {}

  async send(
    subject: SmsSubject,
    recipients: User[],
    message: string,
    replacement: Record<string, string>,
  ): Promise<void> {
    if (process.env.NODE_ENV !== 'production' || recipients.length === 0) {
      return
    }

    switch (subject) {
      case 'OTP': {
        const smsMessage = this.buildOtpMessage(message, replacement)

        await Promise.all(recipients.map((user) => this.sendMessage(user, smsMessage)))

        return
      }
    }
  }

  private async sendMessage(user: User, message: string): Promise<void> {
    const context = {
      module: 'SMSService',
      operation: 'sendMessage',
      event: 'sms.send',
      userId: user.id,
    }

    try {
      const result = await this.melipayamak.send(user.phoneNumber, message)

      await this.logger.info('SMS submitted successfully', {
        ...context,
        data: {
          providerStatus: result.RetStatus,
        },
      })
    } catch (error) {
      await this.logger.error('MelliPayamak SMS request failed', {
        ...context,
        err: error,
        data: {
          errorCode: error instanceof AppError ? error.code : 'UNKNOWN_ERROR',
        },
      })

      if (error instanceof AppError) {
        throw error
      }

      throw this.providerUnavailable({
        reason: 'UNKNOWN_PROVIDER_ERROR',
      })
    }
  }

  private buildOtpMessage(otp: string, replacement: Record<string, string>): string {
    const template = SMS_MESSAGES.OTP.replace('{otp}', otp)

    const replacedMessage = template.replace(
      /\{([^{}]+)\}/g,
      (placeholder, key: string) => replacement[key] ?? placeholder,
    )

    const companyName = this.configService.get('COMPANY_NAME_FA')

    return `${replacedMessage.trimEnd()}\n${companyName}`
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
}
