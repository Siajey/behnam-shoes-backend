import { randomInt } from 'node:crypto'

import { User } from '@api/users/domain'
import { SMSService } from '@common/sender'

export const sendOTPSMS = (user: User, otp: string, smsService: SMSService): Promise<void> => {
  return smsService.send('OTP', [user], otp, {})
}

export const generateOtpCode = (): string => {
  return randomInt(100000, 1_000_000).toString()
}
