import {Inject, Injectable} from '@nestjs/common'
import {and, asc, count, desc, eq, lt, sql} from 'drizzle-orm'

import {
    ChangeKind,
    ISyncRepository,
    Paged,
    PageQuery,
    SyncChange,
    SyncInProgressError,
    SyncRun,
    VariantSnapshot,
} from '@api/accounting/domain'
import {Database} from '@common/db'
import {DATABASE} from '@common/di'
import {isUniqueViolation, offsetOf} from './paging'

import * as schema from '../models'

const s = schema.accountingSyncs
const c = schema.accountingSyncChanges

@Injectable()
export class SyncRepository implements ISyncRepository {
    constructor(@Inject(DATABASE) private readonly db: Database<typeof schema>) {
    }

    findById(id: string) {
        return this.one(eq(s.id, id))
    }

    findRunning() {
        return this.one(eq(s.status, 'running'))
    }

    async findLast() {
        const [row] = await this.db
            .select()
            .from(s)
            .orderBy(desc(s.startedAt), desc(s.id))
            .limit(1)

        return row ? SyncRun.restore(row) : null
    }

    findLastCompleted() {
        return this.one(eq(s.status, 'completed'))
    }

    async findStaleRunning(before: Date): Promise<SyncRun[]> {
        const rows = await this.db
            .select()
            .from(s)
            .where(and(eq(s.status, 'running'), lt(sql`coalesce(
            ${s.lastBatchAt},
            ${s.startedAt}
            )`, before)))
        return rows.map((r) => SyncRun.restore(r))
    }

    async save(run: SyncRun): Promise<void> {
        const {id, ...rest} = run.toProps()
        try {
            await this.db.insert(s).values(run.toProps()).onConflictDoUpdate({target: s.id, set: rest})
            void id
        } catch (error) {
            if (isUniqueViolation(error)) throw new SyncInProgressError()
            throw error
        }
    }

    async list(query: PageQuery): Promise<Paged<SyncRun>> {
        const [rows, [total]] = await Promise.all([
            this.db.select()
                .from(s)
                .orderBy(desc(s.startedAt), desc(s.id))
                .limit(query.pageSize)
                .offset(offsetOf(query)),
            this.db.select({n: count()}).from(s),
        ])
        return {items: rows.map((r) => SyncRun.restore(r)), total: total?.n ?? 0}
    }

    async addChanges(syncId: string, changes: SyncChange[]): Promise<void> {
        if (changes.length === 0) return
        await this.db.insert(c).values(changes.map((x) => ({syncId, ...x})))
    }

    async listChanges(syncId: string, kind: ChangeKind | undefined, query: PageQuery): Promise<Paged<SyncChange>> {
        const where = and(eq(c.syncId, syncId), kind ? eq(c.kind, kind) : undefined)
        const [rows, [total]] = await Promise.all([
            this.db.select().from(c).where(where).orderBy(asc(c.at), asc(c.id)).limit(query.pageSize).offset(offsetOf(query)),
            this.db.select({n: count()}).from(c).where(where),
        ])
        return {
            items: rows.map((r) => ({
                externalId: r.externalId, sku: r.sku, kind: r.kind,
                before: r.before as VariantSnapshot | null, after: r.after as VariantSnapshot | null,
            })),
            total: total?.n ?? 0,
        }
    }

    async purgeChangesBefore(date: Date): Promise<number> {
        const removed = await this.db.delete(c).where(lt(c.at, date)).returning({id: c.id})
        return removed.length
    }

    private async one(
        condition: ReturnType<typeof eq>,
        order = [desc(s.startedAt), desc(s.id)],
    ): Promise<SyncRun | null> {
        const [row] = await this.db
            .select()
            .from(s)
            .where(condition)
            .orderBy(...order)
            .limit(1)

        return row ? SyncRun.restore(row) : null
    }
}
