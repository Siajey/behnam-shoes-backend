import { Inject, Injectable } from '@nestjs/common'
import { and, count, desc, eq, lt } from 'drizzle-orm'

import { AuditEntry, AuditLevel, IAuditRepository, Paged, PageQuery } from '@api/accounting/domain'
import { Database } from '@common/db'
import { DATABASE } from '@common/di'

import * as schema from '../models'

import { offsetOf } from './paging'

const t = schema.accountingAudit

@Injectable()
export class AuditRepository implements IAuditRepository {
  constructor(@Inject(DATABASE) private readonly db: Database<typeof schema>) {}

  async add(entry: Omit<AuditEntry, 'id' | 'at'>): Promise<void> {
    await this.db.insert(t).values(entry)
  }

  async list(
    filter: { event?: string; level?: string },
    query: PageQuery,
  ): Promise<Paged<AuditEntry>> {
    const where = and(
      filter.event ? eq(t.event, filter.event) : undefined,
      filter.level ? eq(t.level, filter.level as AuditLevel) : undefined,
    )
    const [rows, [total]] = await Promise.all([
      this.db
        .select()
        .from(t)
        .where(where)
        .orderBy(desc(t.at), desc(t.id))
        .limit(query.pageSize)
        .offset(offsetOf(query)),
      this.db.select({ n: count() }).from(t).where(where),
    ])
    return { items: rows, total: total?.n ?? 0 }
  }

  async purgeBefore(date: Date): Promise<number> {
    return (await this.db.delete(t).where(lt(t.at, date)).returning({ id: t.id })).length
  }
}
