import { AccountingJob, ICustomerLinkRepository, IJobRepository } from '@api/accounting/domain'

import { buildInvoicePayload, INVOICE_JOB } from '../../helpers'
import { IAccountingSettings, IInvoiceOrders } from '../../ports'
import { AuditWriter } from '../../services'

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_NEW_PER_RUN = 50

export default class EnqueueInvoiceJobsUseCase {
    constructor(
        private readonly jobs: IJobRepository,
        private readonly customers: ICustomerLinkRepository,
        private readonly orders: IInvoiceOrders,
        private readonly settings: IAccountingSettings,
        private readonly audit: AuditWriter,
    ) {}

    async execute(): Promise<{ queued: number }> {
        const s = this.settings.get()
        if (!s.invoicing.enabled) return { queued: 0 }

        const refs = await this.orders.listPaidSince(new Date(Date.now() - s.invoicing.lookbackDays * DAY_MS), 1000)
        if (refs.length === 0) return { queued: 0 }

        const existing = await this.jobs.existingDedupeKeys(refs.map((r) => `invoice:${r.orderId}`))
        let queued = 0

        for (const ref of refs) {
            if (queued >= MAX_NEW_PER_RUN) break
            const dedupeKey = `invoice:${ref.orderId}`
            if (existing.has(dedupeKey)) continue

            const order = await this.orders.snapshot(ref.orderId)
            if (!order) continue

            const built = buildInvoicePayload(order, await this.customers.find(order.userId, s.provider), s)
            const job = AccountingJob.enqueue({
                type: INVOICE_JOB,
                payload: built.ok ? built.payload : { orderId: order.orderId, problem: built.reason },
                dedupeKey,
                orderId: order.orderId,
            })
            if (!built.ok) job.giveUp(built.reason, new Date())

            if (await this.jobs.enqueue(job)) {
                queued += 1
                if (!built.ok) {
                    await this.audit.write({
                        event: 'job.needs_attention', level: 'warn',
                        summary: `Order #${order.orderNumber} needs a manual invoice: ${built.reason}`,
                        data: { jobId: job.id, orderId: order.orderId },
                    })
                }
            }
        }
        return { queued }
    }
}