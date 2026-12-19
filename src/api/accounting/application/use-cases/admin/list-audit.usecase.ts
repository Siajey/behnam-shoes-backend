import { AuditEntry, IAuditRepository, Paged, PageQuery } from '@api/accounting/domain'

import { IListAudit } from '../../interfaces'

export default class ListAuditUseCase implements IListAudit {
  constructor(private readonly audit: IAuditRepository) {}

  execute(
    filter: { event?: string; level?: string },
    query: PageQuery,
  ): Promise<Paged<AuditEntry>> {
    return this.audit.list(filter, query)
  }
}
