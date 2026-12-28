import { summarize } from '@api/health/domain'

import { HealthReport, IGetHealthReport } from '../interfaces'
import { HealthChecker } from '../services'

export default class GetHealthReportUseCase implements IGetHealthReport {
  constructor(private readonly checker: HealthChecker) {}

  async execute(options: { refresh?: boolean } = {}): Promise<HealthReport> {
    const results = await this.checker.run({ force: options.refresh })
    return { status: summarize(results), checkedAt: new Date(), results }
  }
}
