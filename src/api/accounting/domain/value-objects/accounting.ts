export const AGENT_STATUSES = ['online', 'offline', 'revoked', 'never_connected'] as const
export type AgentStatus = (typeof AGENT_STATUSES)[number]

export const SYNC_STATUSES = ['running', 'completed', 'failed', 'abandoned'] as const
export type SyncStatus = (typeof SYNC_STATUSES)[number]

export const SYNC_TRIGGERS = ['scheduled', 'manual'] as const
export type SyncTrigger = (typeof SYNC_TRIGGERS)[number]

export const CHANGE_KINDS = ['created', 'updated', 'deactivated', 'rejected'] as const
export type ChangeKind = (typeof CHANGE_KINDS)[number]

export const JOB_STATUSES = ['pending', 'claimed', 'completed', 'needs_attention'] as const
export type JobStatus = (typeof JOB_STATUSES)[number]

export const JOB_TYPES = ['ping', 'reference-data', 'invoice.create'] as const
export type JobType = (typeof JOB_TYPES)[number]

export const AUDIT_LEVELS = ['info', 'warn', 'error'] as const
export type AuditLevel = (typeof AUDIT_LEVELS)[number]

export interface VariantSnapshot {
    price: number
    stock: number
    isActive: boolean
    title: string
}

export interface SyncChange {
    externalId: string
    sku: string
    kind: ChangeKind
    before: VariantSnapshot | null
    after: VariantSnapshot | null
}

export interface AuditEntry {
    id: string
    at: Date
    agentId: string | null
    event: string
    level: AuditLevel
    summary: string
    data: unknown
    ip: string | null
}

export interface PageQuery {
    page: number
    pageSize: number
}

export interface Paged<T> {
    items: T[]
    total: number
}
