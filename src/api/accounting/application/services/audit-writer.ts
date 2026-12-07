import {AuditLevel, IAuditRepository} from '@api/accounting/domain'
import {ILogger} from '@common/logger'

export class AuditWriter {
    constructor(
        private readonly audit: IAuditRepository,
        private readonly logger: ILogger,
    ) {
    }

    async write(entry: {
        event: string
        summary: string
        level?: AuditLevel
        agentId?: string | null
        ip?: string | null
        data?: unknown
    }): Promise<void> {
        try {
            await this.audit.add({
                event: entry.event,
                level: entry.level ?? 'info',
                summary: entry.summary.slice(0, 300),
                agentId: entry.agentId ?? null,
                ip: entry.ip ?? null,
                data: entry.data ?? null,
            })
        } catch (error) {
            void this.logger.warn('An accounting history entry could not be saved', {
                module: 'AuditWriter',
                operation: 'write',
                event: 'accounting.audit.failed',
                data: {event: entry.event},
                err: error,
            })
        }
    }
}
