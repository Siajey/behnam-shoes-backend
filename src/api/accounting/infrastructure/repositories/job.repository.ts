import {Inject, Injectable} from '@nestjs/common'
import {and, asc, count, desc, eq, inArray, lt, lte, or, sql} from 'drizzle-orm'

import {Database} from '@common/db'
import {DATABASE} from '@common/di'
import {AccountingJob, IJobRepository, JOB_STATUSES, JobStatus, Paged, PageQuery} from '@api/accounting/domain'

import * as schema from '../models'

import {offsetOf} from './paging'

const j = schema.accountingJobs

@Injectable()
export class JobRepository implements IJobRepository {
    constructor(@Inject(DATABASE) private readonly db: Database<typeof schema>) {
    }

    async findById(id: string): Promise<AccountingJob | null> {
        const [row] = await this.db.select().from(j).where(eq(j.id, id)).limit(1)
        return row ? AccountingJob.restore(row) : null
    }

    async save(job: AccountingJob): Promise<void> {
        const {id, createdAt: _c, ...rest} = job.toProps()
        await this.db.update(j).set(rest).where(eq(j.id, id))
    }

    async enqueue(job: AccountingJob): Promise<boolean> {
        const inserted = await this.db.insert(j).values(job.toProps()).onConflictDoNothing().returning({id: j.id})
        return inserted.length > 0
    }

    async claimDue(input: {
        agentId: string
        now: Date
        leaseMs: number
        types: string[]
        limit: number
    }): Promise<AccountingJob[]> {
        return this.db.transaction(async (tx) => {
            await tx
                .update(j)
                .set({
                    status: 'needs_attention',
                    lastError: 'the agent never finished this job',
                    claimedUntil: null,
                    updatedAt: input.now,
                })
                .where(
                    and(
                        eq(j.status, 'claimed'),
                        lte(j.claimedUntil, input.now),
                        sql`${j.attempts} >= ${j.maxAttempts}`,
                    ),
                )

            const rows = await tx
                .select()
                .from(j)
                .where(
                    and(
                        inArray(j.type, input.types),
                        or(
                            and(
                                eq(j.status, 'pending'),
                                lte(j.nextAttemptAt, input.now),
                            ),
                            and(
                                eq(j.status, 'claimed'),
                                lte(j.claimedUntil, input.now),
                                sql`${j.attempts} < ${j.maxAttempts}`,
                            ),
                        ),
                    ),
                )
                .orderBy(asc(j.createdAt), asc(j.id))
                .limit(input.limit)
                .for('update', {skipLocked: true})

            const claimed: AccountingJob[] = []

            for (const row of rows) {
                const job = AccountingJob.restore(row)

                job.claim(input.agentId, input.now, input.leaseMs)

                claimed.push(job)

                const {id, createdAt: _c, ...rest} = job.toProps()

                await tx
                    .update(j)
                    .set(rest)
                    .where(eq(j.id, id))
            }

            return claimed
        })
    }

    async list(filter: {
        status?: JobStatus;
        type?: string,
        orderId?: string
    }, query: PageQuery): Promise<Paged<AccountingJob>> {
        const where = and(
            filter.status ? eq(j.status, filter.status) : undefined,
            filter.type ? eq(j.type, filter.type) : undefined,
            filter.orderId ? eq(j.orderId, filter.orderId) : undefined,
        )
        const [rows, [total]] = await Promise.all([
            this.db.select().from(j).where(where).orderBy(desc(j.createdAt)).limit(query.pageSize).offset(offsetOf(query)),
            this.db.select({n: count()}).from(j).where(where),
        ])
        return {items: rows.map((r) => AccountingJob.restore(r)), total: total?.n ?? 0}
    }

    async countByStatus(): Promise<Record<JobStatus, number>> {
        const rows = await this.db.select({status: j.status, n: count()}).from(j).groupBy(j.status)
        const result = Object.fromEntries(JOB_STATUSES.map((s) => [s, 0])) as Record<JobStatus, number>
        for (const r of rows) result[r.status] = r.n
        return result
    }

    async countPending(now: Date): Promise<number> {
        const [row] = await this.db.select({n: count()}).from(j).where(and(eq(j.status, 'pending'), lte(j.nextAttemptAt, now)))
        return row?.n ?? 0
    }

    async existingDedupeKeys(keys: string[]): Promise<Set<string>> {
        if (keys.length === 0) return new Set()
        const rows = await this.db.select({key: j.dedupeKey}).from(j).where(inArray(j.dedupeKey, keys))
        return new Set(rows.flatMap((r) => (r.key ? [r.key] : [])))
    }
}
