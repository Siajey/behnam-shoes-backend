import { Inject, Injectable } from '@nestjs/common'
import { Cron, CronExpression } from '@nestjs/schedule'

import { IGetHealthReport } from '@api/health/application'
import { ConfigProvider } from '@common/configuration'
import { CONFIG_PROVIDER, GET_HEALTH_REPORT } from '@common/di'

@Injectable()
export class HealthMonitorJob {
  constructor(
    @Inject(GET_HEALTH_REPORT) private readonly report: IGetHealthReport,
    @Inject(CONFIG_PROVIDER) private readonly config: ConfigProvider,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async run(): Promise<void> {
    if (this.config.getOptional('HEALTH_MONITOR_ENABLED') === 'false') return

    try {
      await this.report.execute()
    } catch {
      // a broken probe must never break the scheduler
    }
  }
}
