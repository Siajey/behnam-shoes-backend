import { OverallStatus, ProbeResult } from '@api/health/domain'

export interface HealthReport {
  status: OverallStatus
  checkedAt: Date
  results: ProbeResult[]
}

export interface ICheckReadiness {
  execute(): Promise<{ status: OverallStatus }>
}

export interface IGetHealthReport {
  execute(options?: { refresh?: boolean }): Promise<HealthReport>
}
