import { ProbeResult, ProbeStatus } from '@api/health/domain'
import { ILogger } from '@common/logger'

import { describeError, withTimeout } from '../helpers'
import { IHealthProbe, ProbeOutcome } from '../ports'

export class HealthChecker {
  private readonly last = new Map<string, ProbeResult>()
  private readonly running = new Map<string, Promise<ProbeResult>>()

  constructor(
    private readonly probes: readonly IHealthProbe[],
    private readonly logger: ILogger,
  ) {}

  run(options: { criticalOnly?: boolean; force?: boolean } = {}): Promise<ProbeResult[]> {
    const selected = options.criticalOnly ? this.probes.filter((p) => p.critical) : this.probes
    return Promise.all(selected.map((probe) => this.runOne(probe, options.force ?? false)))
  }

  private runOne(probe: IHealthProbe, force: boolean): Promise<ProbeResult> {
    const cached = this.last.get(probe.name)
    if (!force && cached && Date.now() - cached.checkedAt.getTime() < probe.cacheSeconds * 1000) {
      return Promise.resolve(cached)
    }

    const running = this.running.get(probe.name)
    if (running) return running

    const started = this.execute(probe).finally(() => this.running.delete(probe.name))
    this.running.set(probe.name, started)
    return started
  }

  private async execute(probe: IHealthProbe): Promise<ProbeResult> {
    const startedAt = Date.now()
    let outcome: ProbeOutcome

    try {
      outcome = await withTimeout(probe.check(), probe.timeoutMs)
    } catch (error) {
      outcome = { status: 'down', message: describeError(error) }
    }

    const latencyMs = Date.now() - startedAt
    if (outcome.status === 'up' && probe.slowMs !== undefined && latencyMs > probe.slowMs) {
      outcome = { ...outcome, status: 'degraded', message: `slow: ${latencyMs} ms` }
    }

    const previous = this.last.get(probe.name)
    const now = new Date()
    const result: ProbeResult = {
      name: probe.name,
      group: probe.group,
      critical: probe.critical,
      status: outcome.status,
      latencyMs,
      message: outcome.message ?? null,
      details: outcome.details ?? null,
      checkedAt: now,
      statusSince: previous && previous.status === outcome.status ? previous.statusSince : now,
    }

    this.last.set(probe.name, result)
    this.logChange(previous, result)
    return result
  }

  private logChange(previous: ProbeResult | undefined, current: ProbeResult): void {
    const before: ProbeStatus = previous?.status ?? 'up'
    if (before === current.status) return

    const bad = current.status === 'down' || current.status === 'degraded'
    const recovered = (before === 'down' || before === 'degraded') && current.status === 'up'
    if (!bad && !recovered) return

    const meta = {
      module: 'HealthChecker',
      operation: 'run',
      event: 'health.status.changed',
      data: {
        probe: current.name,
        from: before,
        to: current.status,
        message: current.message,
        critical: current.critical,
      },
    }
    if (current.status === 'down' && current.critical)
      void this.logger.error(`Health: ${current.name} is down`, meta)
    else if (bad) void this.logger.warn(`Health: ${current.name} is ${current.status}`, meta)
    else void this.logger.info(`Health: ${current.name} is back`, meta)
  }
}
