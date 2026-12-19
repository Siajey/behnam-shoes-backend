import { z } from 'zod'

import { JOB_TYPES, SYNC_TRIGGERS } from '@api/accounting/domain'
import { uuidSchema } from '@common/validations'

const invalid = { error: 'errors.validation.invalidFieldValue' }

export const IdParamSchema = uuidSchema

export const HeartbeatSchema = z.object({
  version: z.string().trim().min(1, invalid).max(30, invalid),
  providerReachable: z.boolean(invalid),
  providerError: z.string().max(300, invalid).nullish(),
})
export type HeartbeatBody = z.infer<typeof HeartbeatSchema>

export const StartSyncSchema = z.object({ trigger: z.enum(SYNC_TRIGGERS, invalid) })
export type StartSyncBody = z.infer<typeof StartSyncSchema>

const AgentItemSchema = z.object({
  externalId: z.string().trim().min(1, invalid).max(100, invalid),
  code: z.string().max(255, invalid).nullable(),
  title: z.string().max(255, invalid).nullable(),
  isActive: z.boolean(invalid),
  properties: z
    .array(
      z.object({
        title: z.string().max(100, invalid),
        value: z.string().max(200, invalid),
      }),
    )
    .max(50, invalid),
  prices: z.record(z.string().max(30), z.number(invalid).finite().min(0, invalid)),
  stocks: z
    .array(
      z.object({
        stockId: z.number(invalid).int(invalid),
        quantity: z.number(invalid).finite(),
      }),
    )
    .max(100, invalid),
})
export const SyncBatchSchema = z.object({
  items: z.array(AgentItemSchema).min(1, invalid).max(500, invalid),
})
export type SyncBatchBody = z.infer<typeof SyncBatchSchema>

export const CompleteSyncSchema = z.object({
  expectedCount: z.number(invalid).int(invalid).min(0, invalid),
  presentExternalIds: z.array(z.string().max(100, invalid)).max(50_000, invalid),
})
export type CompleteSyncBody = z.infer<typeof CompleteSyncSchema>

export const FailSyncSchema = z.object({
  error: z.string().trim().min(1, invalid).max(500, invalid),
})
export type FailSyncBody = z.infer<typeof FailSyncSchema>

export const ClaimJobsSchema = z.object({
  max: z.number(invalid).int(invalid).min(1, invalid).max(10, invalid).default(5),
  types: z.array(z.enum(JOB_TYPES, invalid)).min(1, invalid),
})
export type ClaimJobsBody = z.infer<typeof ClaimJobsSchema>

export const CompleteJobSchema = z.object({ result: z.unknown().optional() })
export type CompleteJobBody = z.infer<typeof CompleteJobSchema>

export const FailJobSchema = z.object({
  code: z.string().trim().min(1, invalid).max(60, invalid),
  message: z.string().trim().min(1, invalid).max(500, invalid),
  retryable: z.boolean(invalid),
})
export type FailJobBody = z.infer<typeof FailJobSchema>
