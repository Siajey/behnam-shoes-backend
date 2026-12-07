import {sql} from 'drizzle-orm'
import {boolean, index, integer, jsonb, pgEnum, pgTable, uniqueIndex, uuid, varchar,} from 'drizzle-orm/pg-core'

import {AUDIT_LEVELS, CHANGE_KINDS, JOB_STATUSES, SYNC_STATUSES, SYNC_TRIGGERS} from '@api/accounting/domain'
import {commonTimestamps, timestamptz} from '@common/db'

export const syncStatusEnum = pgEnum('accounting_sync_status', SYNC_STATUSES)
export const syncTriggerEnum = pgEnum('accounting_sync_trigger', SYNC_TRIGGERS)
export const changeKindEnum = pgEnum('accounting_change_kind', CHANGE_KINDS)
export const jobStatusEnum = pgEnum('accounting_job_status', JOB_STATUSES)
export const auditLevelEnum = pgEnum('accounting_audit_level', AUDIT_LEVELS)

export const accountingAgents = pgTable(
    'accounting_agents',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        name: varchar('name', {length: 60}).notNull(),
        provider: varchar('provider', {length: 30}).notNull(),
        keyId: varchar('key_id', {length: 16}).notNull(),
        keyHash: varchar('key_hash', {length: 64}).notNull(),
        isActive: boolean('is_active').notNull().default(true),
        lastSeenAt: timestamptz('last_seen_at'),
        lastIp: varchar('last_ip', {length: 45}),
        agentVersion: varchar('agent_version', {length: 30}),
        providerReachable: boolean('provider_reachable'),
        providerError: varchar('provider_error', {length: 300}),
        offlineSince: timestamptz('offline_since'),
        syncRequestedAt: timestamptz('sync_requested_at'),
        createdBy: uuid('created_by').notNull(),
        ...commonTimestamps,
    },
    (t) => [uniqueIndex('accounting_agents_key_id_uq').on(t.keyId)],
)

export const accountingSyncs = pgTable(
    'accounting_syncs',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        agentId: uuid('agent_id').notNull(),
        provider: varchar('provider', {length: 30}).notNull(),
        trigger: syncTriggerEnum('trigger').notNull(),
        status: syncStatusEnum('status').notNull(),
        startedAt: timestamptz('started_at').notNull(),
        lastBatchAt: timestamptz('last_batch_at'),
        finishedAt: timestamptz('finished_at'),
        itemsReceived: integer('items_received').notNull().default(0),
        created: integer('created').notNull().default(0),
        updated: integer('updated').notNull().default(0),
        unchanged: integer('unchanged').notNull().default(0),
        overridden: integer('overridden').notNull().default(0),
        rejected: integer('rejected').notNull().default(0),
        deactivated: integer('deactivated').notNull().default(0),
        changesStored: integer('changes_stored').notNull().default(0),
        changesTruncated: boolean('changes_truncated').notNull().default(false),
        error: varchar('error', {length: 500}),
    },
    (t) => [
        index('accounting_syncs_started_idx').on(t.startedAt),
        uniqueIndex('accounting_syncs_one_running').on(t.status).where(sql`${t.status} = 'running'`),
    ],
)

export const accountingSyncChanges = pgTable(
    'accounting_sync_changes',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        syncId: uuid('sync_id').notNull().references(() => accountingSyncs.id, {onDelete: 'cascade'}),
        externalId: varchar('external_id', {length: 100}).notNull(),
        sku: varchar('sku', {length: 100}).notNull(),
        kind: changeKindEnum('kind').notNull(),
        before: jsonb('before'),
        after: jsonb('after'),
        at: timestamptz('at').notNull().defaultNow(),
    },
    (t) => [index('accounting_sync_changes_sync_idx').on(t.syncId, t.at), index('accounting_sync_changes_at_idx').on(t.at)],
)

export const accountingJobs = pgTable(
    'accounting_jobs',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        type: varchar('type', {length: 40}).notNull(),
        dedupeKey: varchar('dedupe_key', {length: 100}),
        status: jobStatusEnum('status').notNull().default('pending'),
        payload: jsonb('payload').notNull(),
        orderId: uuid('order_id'),
        attempts: integer('attempts').notNull().default(0),
        maxAttempts: integer('max_attempts').notNull().default(8),
        nextAttemptAt: timestamptz('next_attempt_at').notNull(),
        claimedBy: uuid('claimed_by'),
        claimedUntil: timestamptz('claimed_until'),
        lastError: varchar('last_error', {length: 500}),
        result: jsonb('result'),
        completedAt: timestamptz('completed_at'),
        ...commonTimestamps,
    },
    (t) => [
        uniqueIndex('accounting_jobs_dedupe_uq').on(t.dedupeKey),
        index('accounting_jobs_due_idx').on(t.status, t.nextAttemptAt),
        index('accounting_jobs_created_idx').on(t.createdAt),
        index('accounting_jobs_order_idx').on(t.orderId),
    ],
)

export const accountingAudit = pgTable(
    'accounting_audit',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        at: timestamptz('at').notNull().defaultNow(),
        agentId: uuid('agent_id'),
        event: varchar('event', {length: 40}).notNull(),
        level: auditLevelEnum('level').notNull().default('info'),
        summary: varchar('summary', {length: 300}).notNull(),
        data: jsonb('data'),
        ip: varchar('ip', {length: 45}),
    },
    (t) => [index('accounting_audit_at_idx').on(t.at.desc()), index('accounting_audit_event_idx').on(t.event, t.at.desc())],
)

export const accountingCustomers = pgTable(
    'accounting_customers',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        userId: uuid('user_id').notNull(),
        provider: varchar('provider', { length: 30 }).notNull(),
        externalCustomerId: varchar('external_customer_id', { length: 30 }).notNull(),
        addressRef: varchar('address_ref', { length: 30 }),
        addressFingerprint: varchar('address_fingerprint', { length: 64 }),
        ...commonTimestamps,
    },
    (t) => [uniqueIndex('accounting_customers_user_provider_uq').on(t.userId, t.provider)],
)