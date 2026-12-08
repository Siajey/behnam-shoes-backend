import {ChangeKind, ISyncRepository, PageQuery, SyncNotFoundError} from '@api/accounting/domain'

import {IGetSync} from '../../interfaces'

export default class GetSyncUseCase implements IGetSync {
    constructor(private readonly syncs: ISyncRepository) {
    }

    async execute(syncId: string, kind: ChangeKind | undefined, query: PageQuery) {
        const run = await this.syncs.findById(syncId)
        if (!run) throw new SyncNotFoundError({syncId})
        return {run, changes: await this.syncs.listChanges(syncId, kind, query)}
    }
}
