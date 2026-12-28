import { Controller, Get, Inject, Query } from '@nestjs/common'

import { IGetHealthReport } from '@api/health/application'
import { SuccessResponse } from '@common/api'
import { AdminOnly } from '@common/decorator'
import { GET_HEALTH_REPORT } from '@common/di'
import { ZodValidationPipe } from '@common/validations'

import { HealthQuery, HealthQuerySchema } from '../dto'
import { HealthPresenter } from '../presenters'

@Controller('admin/health')
export default class AdminHealthController {
  constructor(@Inject(GET_HEALTH_REPORT) private readonly getReport: IGetHealthReport) {}

  @Get()
  @AdminOnly()
  async reportController(@Query(new ZodValidationPipe(HealthQuerySchema)) query: HealthQuery) {
    const report = await this.getReport.execute({ refresh: query.refresh })
    return new SuccessResponse({
      messageObj: { message: 'common.health.report' },
      code: 'HEALTH_REPORT',
      path: '/admin/health',
      data: HealthPresenter.report(report),
    })
  }
}
