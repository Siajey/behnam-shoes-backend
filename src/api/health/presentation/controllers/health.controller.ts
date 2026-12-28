import { Controller, Get, Header, HttpStatus, Inject } from '@nestjs/common'
import { SkipThrottle } from '@nestjs/throttler'

import { ICheckReadiness } from '@api/health/application'
import { SuccessResponse } from '@common/api'
import { CHECK_READINESS } from '@common/di'

@Controller('health')
@SkipThrottle()
export default class HealthController {
  constructor(@Inject(CHECK_READINESS) private readonly checkReadiness: ICheckReadiness) {}

  @Get('live')
  @Header('Cache-Control', 'no-store')
  liveController() {
    return new SuccessResponse({
      messageObj: { message: 'common.health.live' },
      code: 'HEALTH_LIVE',
      path: '/health/live',
      data: { status: 'ok', uptimeSeconds: Math.round(process.uptime()) },
    })
  }

  @Get('ready')
  @Header('Cache-Control', 'no-store')
  async readyController() {
    const { status } = await this.checkReadiness.execute()
    const down = status === 'down'

    return new SuccessResponse({
      messageObj: { message: down ? 'common.health.notReady' : 'common.health.ready' },
      code: down ? 'HEALTH_NOT_READY' : 'HEALTH_READY',
      path: '/health/ready',
      status: down ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.OK,
      data: { status },
    })
  }
}
