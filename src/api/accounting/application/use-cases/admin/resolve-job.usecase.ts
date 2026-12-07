import { AccountingJob, IJobRepository, JobNotFoundError, JobNotRetryableError } from '@api/accounting/domain'

import { IResolveJob } from '../../interfaces'
import { AuditWriter } from '../../services'

export default class ResolveJobUseCase implements IResolveJob {
    constructor(
        private readonly jobs: IJobRepository,
        private readonly audit: AuditWriter,
    ) {}

    async execute(jobId: string, note: string, actorId: string): Promise<AccountingJob> {
        const job = await this.jobs.findById(jobId)
        if (!job) throw new JobNotFoundError({ jobId })
        if (job.status !== 'needs_attention') throw new JobNotRetryableError()

        job.resolveManually(note, new Date())
        await this.jobs.save(job)
        await this.audit.write({ event: 'job.resolved', summary: `Job ${job.type} settled by hand: ${note}`.slice(0, 300), data: { jobId, by: actorId } })
        return job
    }
}