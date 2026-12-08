import {
    AccountingAgent,
    AccountingJob,
    AgentStatus,
    AuditEntry,
    ChangeKind,
    JobStatus,
    Paged,
    PageQuery,
    SyncChange,
    SyncRun,
    SyncTrigger,
} from '@api/accounting/domain'

import {AgentItem} from '../helpers'


export interface HeartbeatCommand {
    version: string
    providerReachable: boolean
    providerError?: string | null
}

export interface HeartbeatResult {
    serverTime: Date
    syncRequested: boolean
    syncIntervalSeconds: number
    pollIntervalSeconds: number
    pendingJobs: number
}

export interface IAuthenticateAgent {
    execute(token: string): Promise<AccountingAgent>
}

export interface IHeartbeat {
    execute(agent: AccountingAgent, command: HeartbeatCommand, ip: string | null): Promise<HeartbeatResult>
}

export interface IStartSync {
    execute(agent: AccountingAgent, trigger: SyncTrigger): Promise<{ syncId: string }>
}

export interface IReceiveSyncBatch {
    execute(agent: AccountingAgent, syncId: string, items: AgentItem[]): Promise<{ received: number }>
}

export interface ICompleteSync {
    execute(agent: AccountingAgent, syncId: string, command: {
        expectedCount: number;
        presentExternalIds: string[]
    }): Promise<SyncRun>
}

export interface IFailSync {
    execute(agent: AccountingAgent, syncId: string, error: string): Promise<void>
}

export interface IClaimJobs {
    execute(agent: AccountingAgent, command: { max: number; types: string[] }): Promise<AccountingJob[]>
}

export interface ICompleteJob {
    execute(agent: AccountingAgent, jobId: string, result: unknown): Promise<void>
}

export interface IFailJob {
    execute(agent: AccountingAgent, jobId: string, error: {
        code: string;
        message: string;
        retryable: boolean
    }): Promise<void>
}

export interface AgentView {
    agent: AccountingAgent;
    status: AgentStatus
}

export interface AccountingStatus {
    now: Date
    agents: AgentView[]
    lastSync: SyncRun | null
    lastCompletedSync: SyncRun | null
    jobCounts: Record<JobStatus, number>
}

export interface IGetAccountingStatus {
    execute(): Promise<AccountingStatus>
}

export interface ICreateAgent {
    execute(command: { name: string; provider: string }, actorId: string): Promise<{
        agent: AccountingAgent;
        token: string
    }>
}

export interface IRevokeAgent {
    execute(agentId: string, actorId: string): Promise<AccountingAgent>
}

export interface IRequestSync {
    execute(actorId: string): Promise<{ agents: number }>
}

export interface IListSyncs {
    execute(query: PageQuery): Promise<Paged<SyncRun>>
}

export interface IGetSync {
    execute(syncId: string, kind: ChangeKind | undefined, query: PageQuery): Promise<{
        run: SyncRun;
        changes: Paged<SyncChange>
    }>
}

export interface IListAudit {
    execute(filter: { event?: string; level?: string }, query: PageQuery): Promise<Paged<AuditEntry>>
}

export interface IListJobs {
    execute(filter: { status?: JobStatus; type?: string }, query: PageQuery): Promise<Paged<AccountingJob>>
}

export interface IRetryJob {
    execute(jobId: string, actorId: string): Promise<AccountingJob>
}

export interface IEnqueueDiagnosticJob {
    execute(type: 'ping' | 'reference-data', actorId: string): Promise<AccountingJob>
}

export interface IResolveJob {
    execute(jobId: string, note: string, actorId: string): Promise<AccountingJob>
}

export interface IListJobs {
    execute(filter: {
        status?: JobStatus;
        type?: string;
        orderId?: string
    }, query: PageQuery): Promise<Paged<AccountingJob>>
}

export interface IWatchAgents {
    execute(): Promise<void>
}