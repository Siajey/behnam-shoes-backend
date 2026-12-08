import {IAuditRepository, ISyncRepository} from '@api/accounting/domain'
import {ILogger} from '@common/logger'

const DAY_MS = 24 * 60 * 60 * 1000

export default class PurgeAccountingDataUseCase {
    constructor(
        private readonly audit: IAuditRepository,
        private readonly syncs: ISyncRepository,
        private readonly logger: ILogger,
    ) {
    }

    async execute(): Promise<void> {
        const now = Date.now()
        const auditRows = await this.audit.purgeBefore(new Date(now - 30 * DAY_MS)) // history: 30 days
        const changeRows = await this.syncs.purgeChangesBefore(new Date(now - 60 * DAY_MS)) // sync details: 60 days
        void this.logger.info('Old accounting history removed', {
            module: 'PurgeAccountingDataUseCase',
            operation: 'execute',
            event: 'accounting.purge',
            data: {auditRows, changeRows},
        })
    }
}
