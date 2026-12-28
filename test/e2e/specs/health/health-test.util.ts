import { jest } from '@jest/globals'

import { IHealthProbe, ProbeOutcome } from '@api/health/application'
import { ConfigProvider } from '@common/configuration'
import { CONFIG_PROVIDER, HEALTH_PROBES } from '@common/di'

import { TestContext } from '../test-context.e2e'
import { Api } from '../../util/test.util'

export const REPORT_URL = '/admin/health'

/** The probes in the order of the report. */
export const PROBE_NAMES = [
  'database',
  'redis',
  'object-storage',
  'process',
  'shipping-carriers',
  'zibal',
  'circuit-breakers',
  'accounting-agent',
]

export interface Check {
  name: string
  group: string
  critical: boolean
  status: 'up' | 'degraded' | 'down' | 'skipped'
  statusSince: string
  latencyMs: number
  message: string | null
  details: Record<string, any> | null
  checkedAt: string
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** The admin report. `refresh` skips the probe cache and runs every probe again. */
export const fetchReport = async (admin: Api, refresh = true) => {
  const res = await admin.get(`${REPORT_URL}?refresh=${refresh}`)
  const data = res.json().data
  const checks = new Map<string, Check>(data.checks.map((c: Check) => [c.name, c]))
  return { res, data, checks, check: (name: string) => checks.get(name)! }
}

/** Handles to the real probes and to the config, so a test can make one of them answer as it wants. Undone by `jest.restoreAllMocks()`. */
export function healthSystem(app: TestContext['app']) {
  const probes = app.get<IHealthProbe[]>(HEALTH_PROBES, { strict: false })
  const config = app.get<ConfigProvider>(CONFIG_PROVIDER, { strict: false })

  const probe = (name: string) => {
    const found = probes.find((p) => p.name === name)
    if (!found) throw new Error(`no probe called ${name}`)
    return found
  }

  return {
    probes,
    probe,
    stub: (name: string, outcome: ProbeOutcome) =>
      jest.spyOn(probe(name), 'check').mockResolvedValue(outcome),
    stubAll: (outcome: ProbeOutcome) => {
      for (const p of probes) jest.spyOn(p, 'check').mockResolvedValue(outcome)
    },
    /** `undefined` makes the key look unset. Every other key keeps its real value. */
    overrideConfig: (values: Record<string, string | undefined>) => {
      const original = config.getOptional.bind(config)
      jest
        .spyOn(config, 'getOptional')
        .mockImplementation(((key: string) => (key in values ? values[key] : original(key))) as any)
    },
  }
}
