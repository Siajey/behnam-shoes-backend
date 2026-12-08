import {AccountingAgent, ISyncRepository, SyncNotFoundError, SyncNotRunningError} from '@api/accounting/domain'

import {AgentItem, storeChanges, toExternalVariant} from '../../helpers'
import {IReceiveSyncBatch} from '../../interfaces'
import {IAccountingSettings, IVariantIngest} from '../../ports'

export default class ReceiveSyncBatchUseCase implements IReceiveSyncBatch {
    constructor(
        private readonly syncs: ISyncRepository,
        private readonly ingest: IVariantIngest,
        private readonly settings: IAccountingSettings,
    ) {
    }

    async execute(agent: AccountingAgent, syncId: string, items: AgentItem[]): Promise<{ received: number }> {
        const run = await this.syncs.findById(syncId)
        if (!run || run.agentId !== agent.id) throw new SyncNotFoundError({syncId})
        if (run.status !== 'running') throw new SyncNotRunningError()

        const settings = this.settings.get()
        const result = await this.ingest.upsert(run.provider, items.map((item) => toExternalVariant(item, settings)))

        run.addBatch({received: items.length, ...result}, new Date())
        await storeChanges(this.syncs, run, result.changes)
        await this.syncs.save(run)
        return {received: items.length}
    }
}
