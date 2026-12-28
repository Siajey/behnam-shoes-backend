export const PROBE_STATUSES = ['up', 'degraded', 'down', 'skipped'] as const
export type ProbeStatus = (typeof PROBE_STATUSES)[number]

export type OverallStatus = 'ok' | 'degraded' | 'down'
export type ProbeGroup = 'infrastructure' | 'external' | 'application'

export interface ProbeResult {
  name: string
  group: ProbeGroup
  critical: boolean
  status: ProbeStatus
  latencyMs: number
  message: string | null
  details: Record<string, unknown> | null
  checkedAt: Date
  statusSince: Date
}

export function summarize(results: readonly ProbeResult[]): OverallStatus {
  if (results.some((r) => r.critical && r.status === 'down')) return 'down'
  if (results.some((r) => r.status === 'down' || r.status === 'degraded')) return 'degraded'
  return 'ok'
}

export function countByStatus(results: readonly ProbeResult[]): Record<ProbeStatus, number> {
  const counts: Record<ProbeStatus, number> = { up: 0, degraded: 0, down: 0, skipped: 0 }
  for (const r of results) counts[r.status] += 1
  return counts
}
