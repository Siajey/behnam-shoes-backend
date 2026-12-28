import { OverallStatus, summarize } from '@api/health/domain'

import { ICheckReadiness } from '../interfaces'
import { HealthChecker } from '../services'

export default class CheckReadinessUseCase implements ICheckReadiness {
  constructor(private readonly checker: HealthChecker) {}

  async execute(): Promise<{ status: OverallStatus }> {
    return { status: summarize(await this.checker.run({ criticalOnly: true })) }
  }
}
