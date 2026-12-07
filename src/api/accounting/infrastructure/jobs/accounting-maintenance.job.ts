import {Inject, Injectable} from '@nestjs/common'
import {Cron, CronExpression} from '@nestjs/schedule'

import {ENQUEUE_INVOICE_JOBS, PURGE_ACCOUNTING_DATA, WATCH_AGENTS} from '@common/di'

@Injectable()
export class AccountingMaintenanceJob {
    constructor(
        @Inject(WATCH_AGENTS) private readonly watch: { execute(): Promise<void> },
        @Inject(PURGE_ACCOUNTING_DATA) private readonly purge: { execute(): Promise<void> },
        @Inject(ENQUEUE_INVOICE_JOBS) private readonly enqueueInvoices: { execute(): Promise<unknown> },
    ) {
    }

    @Cron(CronExpression.EVERY_MINUTE)
    async watchAgents(): Promise<void> {
        try {
            await this.watch.execute()
        } catch {
        }
    }

    @Cron('0 0 3 * * *')
    async purgeOldData(): Promise<void> {
        try {
            await this.purge.execute()
        } catch {
        }
    }

    @Cron(CronExpression.EVERY_MINUTE)
    async queueInvoices(): Promise<void> {
        try {
            await this.enqueueInvoices.execute()
        } catch {
        }
    }
}
