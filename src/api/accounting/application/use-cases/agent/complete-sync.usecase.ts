import {
    AccountingAgent,
    ISyncRepository,
    SyncIncompleteError,
    SyncNotFoundError,
    SyncNotRunningError,
    SyncRun
} from '@api/accounting/domain'

import {storeChanges} from '../../helpers'
import {ICompleteSync} from '../../interfaces'
import {IVariantIngest} from '../../ports'
import {AuditWriter} from '../../services'

export default class CompleteSyncUseCase implements ICompleteSync {
    constructor(
        private readonly syncs: ISyncRepository,
        private readonly ingest: IVariantIngest,
        private readonly audit: AuditWriter,
    ) {
    }

    async execute(
        agent: AccountingAgent,
        syncId: string,
        command: { expectedCount: number; presentExternalIds: string[] },
    ): Promise<SyncRun> {
        const run = await this.syncs.findById(syncId)
        if (!run || run.agentId !== agent.id) throw new SyncNotFoundError({syncId})
        if (run.status !== 'running') throw new SyncNotRunningError()

        const now = new Date()
        if (run.itemsReceived !== command.expectedCount || command.presentExternalIds.length !== command.expectedCount) {
            run.fail('count mismatch: part of the upload was lost', now)
            await this.syncs.save(run)
            await this.audit.write({
                event: 'sync.failed',
                level: 'warn',
                summary: 'Sync failed: counts do not match',
                agentId: agent.id,
                data: {syncId, received: run.itemsReceived, expected: command.expectedCount}
            })
            throw new SyncIncompleteError()
        }

        const {deactivated} = await this.ingest.deactivateMissing(run.provider, command.presentExternalIds)
        await storeChanges(
            this.syncs, run,
            deactivated.map((d) => ({
                externalId: d.externalId,
                sku: d.sku,
                kind: 'deactivated' as const,
                before: null,
                after: null
            })),
        )

        run.complete(deactivated.length, now)
        await this.syncs.save(run)
        const p = run.toProps()
        await this.audit.write({
            event: 'sync.completed',
            summary: `Sync completed: ${p.itemsReceived} items, ${p.created} new, ${p.updated} changed, ${deactivated.length} deactivated`,
            agentId: agent.id, data: {syncId},
        })
        return run
    }
}
