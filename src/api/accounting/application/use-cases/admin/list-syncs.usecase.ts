import {ISyncRepository, Paged, PageQuery, SyncRun} from '@api/accounting/domain'

import {IListSyncs} from '../../interfaces'

export default class ListSyncsUseCase implements IListSyncs {
    constructor(private readonly syncs: ISyncRepository) {
    }

    execute(query: PageQuery): Promise<Paged<SyncRun>> {
        return this.syncs.list(query)
    }
}
