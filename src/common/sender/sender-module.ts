import { Module } from '@nestjs/common'

import { SMS_SERVICE } from '@common/di'

import { MelipayamakService, SMSService } from './sms'

@Module({
  providers: [
    MelipayamakService,
    {
      provide: SMS_SERVICE,
      useClass: SMSService,
    },
  ],
  exports: [SMS_SERVICE],
})
export default class SenderModule {}
