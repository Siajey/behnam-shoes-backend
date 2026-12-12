import { AccountingJob, IJobRepository, JobStatus, Paged, PageQuery } from '@api/accounting/domain'

import { IListJobs } from '../../interfaces'

export default class ListJobsUseCase implements IListJobs {
  constructor(private readonly jobs: IJobRepository) {}

  execute(
    filter: { status?: JobStatus; type?: string; orderId?: string },
    query: PageQuery,
  ): Promise<Paged<AccountingJob>> {
    return this.jobs.list(filter, query)
  }
}
