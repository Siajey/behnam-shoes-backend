import {AccountingJob, IJobRepository, JobNotFoundError, JobNotRetryableError} from '@api/accounting/domain'

import {IRetryJob} from '../../interfaces'
import {AuditWriter} from '../../services'

export default class RetryJobUseCase implements IRetryJob {
    constructor(
        private readonly jobs: IJobRepository,
        private readonly audit: AuditWriter,
    ) {
    }

    async execute(jobId: string, actorId: string): Promise<AccountingJob> {
        const job = await this.jobs.findById(jobId)
        if (!job) throw new JobNotFoundError({jobId})
        if (job.status !== 'needs_attention') throw new JobNotRetryableError()

        job.retry(new Date())
        await this.jobs.save(job)
        await this.audit.write({
            event: 'job.retried',
            summary: `Job ${job.type} sent back to the queue`,
            data: {jobId, by: actorId}
        })
        return job
    }
}
