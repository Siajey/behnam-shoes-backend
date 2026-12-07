import {AccountingAgent, ISyncRepository, SyncNotFoundError} from '@api/accounting/domain'

import {IFailSync} from '../../interfaces'
import {AuditWriter} from '../../services'

export default class FailSyncUseCase implements IFailSync {
    constructor(
        private readonly syncs: ISyncRepository,
        private readonly audit: AuditWriter,
    ) {
    }

    async execute(agent: AccountingAgent, syncId: string, error: string): Promise<void> {
        const run = await this.syncs.findById(syncId)
        if (!run || run.agentId !== agent.id) throw new SyncNotFoundError({syncId})
        if (run.status !== 'running') return

        run.fail(error, new Date())
        await this.syncs.save(run)
        await this.audit.write({
            event: 'sync.failed',
            level: 'warn',
            summary: `Sync failed: ${error}`,
            agentId: agent.id,
            data: {syncId}
        })
    }
}
