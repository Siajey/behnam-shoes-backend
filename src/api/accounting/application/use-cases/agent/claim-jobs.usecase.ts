import { AccountingAgent, AccountingJob, IJobRepository } from '@api/accounting/domain'

import { INVOICE_JOB, JOB_LEASE_MS } from '../../helpers'
import { IClaimJobs } from '../../interfaces'
import { IInvoiceOrders } from '../../ports'
import { AuditWriter } from '../../services'

export default class ClaimJobsUseCase implements IClaimJobs {
    constructor(
        private readonly jobs: IJobRepository,
        private readonly orders: IInvoiceOrders,
        private readonly audit: AuditWriter,
    ) {}

    async execute(agent: AccountingAgent, command: { max: number; types: string[] }): Promise<AccountingJob[]> {
        const now = new Date()
        const limit = Math.min(Math.max(command.max, 1), 10)
        const claimed = await this.jobs.claimDue({
            agentId: agent.id,
            now,
            leaseMs: JOB_LEASE_MS,
            types: command.types,
            limit,
        })

        const ready: AccountingJob[] = []
        for (const job of claimed) {
            if (job.type === INVOICE_JOB && job.orderId && !(await this.orders.snapshot(job.orderId))) {
                job.giveUp('the order was cancelled or can no longer be billed', now)
                await this.jobs.save(job)
                await this.audit.write({
                    event: 'job.needs_attention',
                    level: 'warn',
                    agentId: agent.id,
                    summary: 'An invoice was not sent: its order can no longer be billed',
                    data: { jobId: job.id },
                })
                continue
            }
            ready.push(job)
        }
        return ready
    }
}