import {
    AccountingAgent, AuditLevel, ICustomerLinkRepository, IJobRepository, JobNotFoundError,
} from '@api/accounting/domain'

import { INVOICE_JOB, InvoiceJobPayload, InvoiceJobResult } from '../../helpers'
import { ICompleteJob } from '../../interfaces'
import { IAccountingSettings } from '../../ports'
import { AuditWriter } from '../../services'

export default class CompleteJobUseCase implements ICompleteJob {
    constructor(
        private readonly jobs: IJobRepository,
        private readonly customers: ICustomerLinkRepository,
        private readonly settings: IAccountingSettings,
        private readonly audit: AuditWriter,
    ) {}

    async execute(agent: AccountingAgent, jobId: string, result: unknown): Promise<void> {
        const job = await this.jobs.findById(jobId)
        if (!job || job.claimedBy !== agent.id) throw new JobNotFoundError({ jobId })
        if (job.status === 'completed') return

        job.complete(result, new Date())
        await this.jobs.save(job)

        let summary = `Job ${job.type} completed`
        let level: AuditLevel = 'info'

        if (job.type === INVOICE_JOB && result) {
            const r = result as InvoiceJobResult
            const payload = job.payload as InvoiceJobPayload
            summary = `Invoice #${r.invoiceNumber} for order #${payload.orderNumber}${r.recovered ? ' (it already existed)' : ''}`
            if (!r.netPriceMatches) {
                level = 'warn'
                summary += ': its total differs from the order, check it in the accounting system'
            }
            if (r.createdCustomer) {
                await this.customers.save({
                    userId: payload.customer.guid,
                    provider: this.settings.get().provider,
                    externalCustomerId: String(r.customerId),
                    addressRef: r.addressId !== null ? String(r.addressId) : null,
                    addressFingerprint: payload.customer.addressFingerprint,
                })
            }
        }
        await this.audit.write({ event: 'job.completed', level, summary, agentId: agent.id, data: { jobId } })
    }
}