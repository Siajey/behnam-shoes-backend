import { Inject, Injectable } from '@nestjs/common'
import { and, desc, eq, isNotNull, isNull, lt } from 'drizzle-orm'

import { AccountingAgent, IAgentRepository } from '@api/accounting/domain'
import { Database } from '@common/db'
import { DATABASE } from '@common/di'

import * as schema from '../models'

const a = schema.accountingAgents

@Injectable()
export class AgentRepository implements IAgentRepository {
  constructor(@Inject(DATABASE) private readonly db: Database<typeof schema>) {}

  findById(id: string) {
    return this.one(eq(a.id, id))
  }

  findByKeyId(keyId: string) {
    return this.one(eq(a.keyId, keyId))
  }

  async findAll(): Promise<AccountingAgent[]> {
    return (await this.db.select().from(a).orderBy(desc(a.createdAt))).map((r) =>
      AccountingAgent.restore(r),
    )
  }

  async findActive(): Promise<AccountingAgent[]> {
    return (await this.db.select().from(a).where(eq(a.isActive, true))).map((r) =>
      AccountingAgent.restore(r),
    )
  }

  async findStale(before: Date): Promise<AccountingAgent[]> {
    const rows = await this.db
      .select()
      .from(a)
      .where(
        and(
          eq(a.isActive, true),
          isNull(a.offlineSince),
          isNotNull(a.lastSeenAt),
          lt(a.lastSeenAt, before),
        ),
      )
    return rows.map((r) => AccountingAgent.restore(r))
  }

  async save(agent: AccountingAgent): Promise<void> {
    const { id, createdAt: _c, createdBy: _b, ...rest } = agent.toProps()
    await this.db.insert(a).values(agent.toProps()).onConflictDoUpdate({ target: a.id, set: rest })
    void id
  }

  private async one(condition: ReturnType<typeof eq>): Promise<AccountingAgent | null> {
    const [row] = await this.db.select().from(a).where(condition).limit(1)
    return row ? AccountingAgent.restore(row) : null
  }
}
