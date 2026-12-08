import {
    AccountingAgent,
    IAgentRepository,
    ISyncRepository,
    SyncInProgressError,
    SyncRun,
    SyncTrigger,
} from '@api/accounting/domain'

import {STALE_SYNC_MS} from '../../helpers'
import {IStartSync} from '../../interfaces'
import {AuditWriter} from '../../services'

export default class StartSyncUseCase implements IStartSync {
    constructor(
        private readonly syncs: ISyncRepository,
        private readonly agents: IAgentRepository,
        private readonly audit: AuditWriter,
    ) {
    }

    async execute(agent: AccountingAgent, trigger: SyncTrigger): Promise<{ syncId: string }> {
        const now = new Date()

        const running = await this.syncs.findRunning()
        if (running) {
            if (!running.isStaleAt(now, STALE_SYNC_MS)) throw new SyncInProgressError()
            running.abandon(now)
            await this.syncs.save(running)
            await this.audit.write({
                event: 'sync.abandoned',
                level: 'warn',
                summary: 'A stuck sync was abandoned',
                agentId: running.agentId
            })
        }

        const run = SyncRun.start(agent.id, agent.provider, trigger, now)
        await this.syncs.save(run)

        agent.clearSyncRequest()
        await this.agents.save(agent)

        await this.audit.write({
            event: 'sync.started',
            summary: `Sync started (${trigger})`,
            agentId: agent.id,
            data: {syncId: run.id}
        })
        return {syncId: run.id}
    }
}
