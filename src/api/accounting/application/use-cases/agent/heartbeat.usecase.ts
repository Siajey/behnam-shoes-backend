import {AccountingAgent, IAgentRepository, IJobRepository} from '@api/accounting/domain'

import {HeartbeatCommand, HeartbeatResult, IHeartbeat} from '../../interfaces'
import {IAccountingSettings} from '../../ports'
import {AuditWriter} from '../../services'

export default class HeartbeatUseCase implements IHeartbeat {
    constructor(
        private readonly agents: IAgentRepository,
        private readonly jobs: IJobRepository,
        private readonly settings: IAccountingSettings,
        private readonly audit: AuditWriter,
    ) {
    }

    async execute(agent: AccountingAgent, command: HeartbeatCommand, ip: string | null): Promise<HeartbeatResult> {
        const now = new Date()
        const effects = agent.recordHeartbeat(
            {
                ip,
                version: command.version,
                providerReachable: command.providerReachable,
                providerError: command.providerError ?? null
            },
            now,
        )
        await this.agents.save(agent)

        if (effects.wasOfflineMs !== null) {
            await this.audit.write({
                event: 'agent.online',
                summary: `${agent.name} is back after ${Math.round(effects.wasOfflineMs / 60_000)} min offline`,
                agentId: agent.id, ip, data: {offlineMs: effects.wasOfflineMs},
            })
        }
        if (effects.providerChanged) {
            const down = effects.providerChanged === 'down'
            await this.audit.write({
                event: down ? 'provider.down' : 'provider.up',
                level: down ? 'warn' : 'info',
                summary: down ? `${agent.provider} stopped answering on ${agent.name}` : `${agent.provider} answers again on ${agent.name}`,
                agentId: agent.id, ip, data: {error: agent.providerError},
            })
        }

        const s = this.settings.get()
        return {
            serverTime: now,
            syncRequested: agent.syncRequestedAt !== null,
            syncIntervalSeconds: s.syncIntervalSeconds,
            pollIntervalSeconds: s.pollIntervalSeconds,
            pendingJobs: await this.jobs.countPending(now),
        }
    }
}
