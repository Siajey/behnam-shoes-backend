import {
    AccountingAgent,
    AccountingJob,
    AgentStatus,
    AuditEntry,
    Paged,
    SyncChange,
    SyncRun,
} from '@api/accounting/domain'

const iso = (d: Date | null): string | null => d?.toISOString() ?? null

const paged = <T, R>(page: Paged<T>, query: { page: number; pageSize: number }, map: (x: T) => R) => ({
    items: page.items.map(map),
    total: page.total,
    page: query.page,
    pageSize: query.pageSize,
})

export class AccountingPresenter {
    static paged = paged

    static agent(agent: AccountingAgent, status: AgentStatus) {
        const p = agent.toProps()
        return {
            id: p.id,
            name: p.name,
            provider: p.provider,
            status,
            isActive: p.isActive,
            lastSeenAt: iso(p.lastSeenAt),
            lastIp: p.lastIp,
            version: p.agentVersion,
            providerReachable: p.providerReachable,
            providerError: p.providerError,
            offlineSince: iso(p.offlineSince),
            syncRequestedAt: iso(p.syncRequestedAt),
            createdAt: p.createdAt.toISOString(),
        }
    }

    static sync(run: SyncRun) {
        const {agentId, ...p} = run.toProps()
        return {
            ...p,
            agentId,
            startedAt: p.startedAt.toISOString(),
            lastBatchAt: iso(p.lastBatchAt),
            finishedAt: iso(p.finishedAt),
        }
    }

    static change(c: SyncChange) {
        return {externalId: c.externalId, sku: c.sku, kind: c.kind, before: c.before, after: c.after}
    }

    static job(job: AccountingJob) {
        const p = job.toProps()
        return {
            id: p.id,
            type: p.type,
            status: p.status,
            orderId: p.orderId,
            attempts: p.attempts,
            maxAttempts: p.maxAttempts,
            nextAttemptAt: iso(p.nextAttemptAt),
            claimedBy: p.claimedBy,
            claimedUntil: iso(p.claimedUntil),
            lastError: p.lastError,
            payload: p.payload,
            result: p.result,
            createdAt: p.createdAt.toISOString(),
            completedAt: iso(p.completedAt),
        }
    }

    static agentJob(job: AccountingJob) {
        return {id: job.id, type: job.type, payload: job.payload, attempts: job.attempts}
    }

    static audit(e: AuditEntry) {
        return {
            id: e.id,
            at: e.at.toISOString(),
            event: e.event,
            level: e.level,
            summary: e.summary,
            agentId: e.agentId,
            ip: e.ip,
            data: e.data
        }
    }
}
