import { Inject, Injectable } from '@nestjs/common'
import { IGetAccountingStatus } from '@api/accounting/application'
import { ConfigProvider } from '@common/configuration'
import { CONFIG_PROVIDER, GET_ACCOUNTING_STATUS } from '@common/di'

import { IHealthProbe, ProbeOutcome } from '../../application/ports'

@Injectable()
export class AccountingAgentProbe implements IHealthProbe {
  readonly name = 'accounting-agent'
  readonly group = 'external'
  readonly critical = false
  readonly timeoutMs = 4000
  readonly cacheSeconds = 60

  constructor(
    @Inject(GET_ACCOUNTING_STATUS) private readonly getStatus: IGetAccountingStatus,
    @Inject(CONFIG_PROVIDER) private readonly config: ConfigProvider,
  ) {}

  async check(): Promise<ProbeOutcome> {
    const status = await this.getStatus.execute()
    const agents = status.agents.filter((a) => a.status !== 'revoked')
    if (agents.length === 0) return { status: 'skipped', message: 'no accounting agent is set up' }

    const maxAgeHours = Number(
      this.config.getOptional('HEALTH_ACCOUNTING_MAX_DATA_AGE_HOURS') ?? 36,
    )
    const finishedAt = status.lastCompletedSync?.finishedAt ?? null
    const dataAgeHours = finishedAt
      ? (status.now.getTime() - finishedAt.getTime()) / 3_600_000
      : null

    const issues: string[] = []
    const online = agents.filter((a) => a.status === 'online')
    if (online.length === 0) issues.push('no agent is online')
    else if (online.every((a) => a.agent.toProps().providerReachable === false))
      issues.push('the accounting system does not answer')

    if (dataAgeHours === null) issues.push('no sync has completed yet')
    else if (dataAgeHours > maxAgeHours)
      issues.push(`the last completed sync is ${Math.round(dataAgeHours)} hours old`)

    if (status.jobCounts.needs_attention > 0)
      issues.push(`${status.jobCounts.needs_attention} job(s) need attention`)

    return {
      status: issues.length > 0 ? 'degraded' : 'up',
      message: issues.length > 0 ? issues.join('; ') : undefined,
      details: {
        agents: agents.map((a) => {
          const p = a.agent.toProps()
          return {
            name: p.name,
            status: a.status,
            lastSeenAt: p.lastSeenAt?.toISOString() ?? null,
            accountingReachable: p.providerReachable,
          }
        }),
        dataAgeHours: dataAgeHours === null ? null : Math.round(dataAgeHours * 10) / 10,
        jobsPending: status.jobCounts.pending,
        jobsNeedingAttention: status.jobCounts.needs_attention,
      },
    }
  }
}
