import {AccountingAgent, AccountingJob, SyncRun} from '../entities'
import {AuditEntry, ChangeKind, JobStatus, Paged, PageQuery, SyncChange,} from '../value-objects'

export interface ExternalCustomerLink {
    userId: string
    provider: string
    externalCustomerId: string
    addressRef: string | null
    addressFingerprint: string | null
}

export interface ICustomerLinkRepository {
    find(userId: string, provider: string): Promise<ExternalCustomerLink | null>
    save(link: ExternalCustomerLink): Promise<void>
}

export interface IAgentRepository {
    findById(id: string): Promise<AccountingAgent | null>

    findByKeyId(keyId: string): Promise<AccountingAgent | null>

    findAll(): Promise<AccountingAgent[]>

    findActive(): Promise<AccountingAgent[]>

    findStale(before: Date): Promise<AccountingAgent[]>

    save(agent: AccountingAgent): Promise<void>
}

export interface ISyncRepository {
    findById(id: string): Promise<SyncRun | null>

    findRunning(): Promise<SyncRun | null>

    findLast(): Promise<SyncRun | null>

    findLastCompleted(): Promise<SyncRun | null>

    findStaleRunning(before: Date): Promise<SyncRun[]>

    save(run: SyncRun): Promise<void>

    list(query: PageQuery): Promise<Paged<SyncRun>>

    addChanges(syncId: string, changes: SyncChange[]): Promise<void>

    listChanges(syncId: string, kind: ChangeKind | undefined, query: PageQuery): Promise<Paged<SyncChange>>

    purgeChangesBefore(date: Date): Promise<number>
}

export interface IJobRepository {
    findById(id: string): Promise<AccountingJob | null>

    save(job: AccountingJob): Promise<void>

    enqueue(job: AccountingJob): Promise<boolean>

    claimDue(input: {
        agentId: string;
        now: Date;
        leaseMs: number;
        types: string[];
        limit: number
    }): Promise<AccountingJob[]>

    existingDedupeKeys(keys: string[]): Promise<Set<string>>

    list(filter: { status?: JobStatus; type?: string; orderId?: string }, query: PageQuery): Promise<Paged<AccountingJob>>

    countByStatus(): Promise<Record<JobStatus, number>>

    countPending(now: Date): Promise<number>
}

export interface IAuditRepository {
    add(entry: Omit<AuditEntry, 'id' | 'at'>): Promise<void>

    list(filter: { event?: string; level?: string }, query: PageQuery): Promise<Paged<AuditEntry>>

    purgeBefore(date: Date): Promise<number>
}
