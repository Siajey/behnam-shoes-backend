import {AccountingAgent, IJobRepository, JobNotFoundError} from '@api/accounting/domain'

import {IFailJob} from '../../interfaces'
import {AuditWriter} from '../../services'

export default class FailJobUseCase implements IFailJob {
    constructor(
        private readonly jobs: IJobRepository,
        private readonly audit: AuditWriter,
    ) {
    }

    async execute(
        agent: AccountingAgent,
        jobId: string,
        error: { code: string; message: string; retryable: boolean },
    ): Promise<void> {
        const job = await this.jobs.findById(jobId)
        if (!job || job.claimedBy !== agent.id) throw new JobNotFoundError({jobId})
        if (job.status === 'completed') return

        job.fail(error, error.retryable, new Date())
        await this.jobs.save(job)
        await this.audit.write({
            event: job.status === 'needs_attention' ? 'job.needs_attention' : 'job.failed',
            level: job.status === 'needs_attention' ? 'error' : 'warn',
            summary: `Job ${job.type} failed: ${error.message}`,
            agentId: agent.id, data: {jobId, code: error.code, retryable: error.retryable},
        })
    }
}
