import { AccountingJob, IJobRepository } from '@api/accounting/domain'

import { IEnqueueDiagnosticJob } from '../../interfaces'
import { AuditWriter } from '../../services'

export default class EnqueueDiagnosticJobUseCase implements IEnqueueDiagnosticJob {
    constructor(
        private readonly jobs: IJobRepository,
        private readonly audit: AuditWriter,
    ) {}

    async execute(type: 'ping' | 'reference-data', actorId: string): Promise<AccountingJob> {
        const job = AccountingJob.enqueue({ type, payload: {}, maxAttempts: 3 })
        await this.jobs.enqueue(job)
        await this.audit.write({ event: 'job.enqueued', summary: `A ${type} job was queued`, data: { jobId: job.id, by: actorId } })
        return job
    }
}