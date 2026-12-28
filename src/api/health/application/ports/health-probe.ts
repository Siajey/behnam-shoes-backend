import { ProbeGroup, ProbeStatus } from '@api/health/domain'

export interface ProbeOutcome {
  status: ProbeStatus
  message?: string
  details?: Record<string, unknown>
}

export interface IHealthProbe {
  readonly name: string
  readonly group: ProbeGroup
  readonly critical: boolean
  readonly timeoutMs: number
  readonly cacheSeconds: number
  readonly slowMs?: number
  check(): Promise<ProbeOutcome>
}
