import { countByStatus } from '@api/health/domain'

import { HealthReport } from '../../application'

export class HealthPresenter {
  static report(report: HealthReport) {
    return {
      status: report.status,
      checkedAt: report.checkedAt.toISOString(),
      summary: countByStatus(report.results),
      checks: report.results.map((r) => ({
        name: r.name,
        group: r.group,
        critical: r.critical,
        status: r.status,
        statusSince: r.statusSince.toISOString(),
        latencyMs: r.latencyMs,
        message: r.message,
        details: r.details,
        checkedAt: r.checkedAt.toISOString(),
      })),
    }
  }
}
