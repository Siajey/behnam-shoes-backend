import { z } from 'zod'

import { AUDIT_LEVELS, CHANGE_KINDS, JOB_STATUSES } from '@api/accounting/domain'
import { requiredText, uuidSchema } from '@common/validations'

const invalid = { error: 'errors.validation.invalidFieldValue' }

const paging = {
  page: z.coerce.number(invalid).int(invalid).min(1, invalid).default(1),
  pageSize: z.coerce.number(invalid).int(invalid).min(1, invalid).max(100, invalid).default(20),
}

export const CreateAgentSchema = z.object({
  name: requiredText(60),
  provider: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]{1,29}$/, invalid)
    .default('dasht'),
})
export type CreateAgentBody = z.infer<typeof CreateAgentSchema>

export const PagingQuerySchema = z.object(paging)
export type PagingQuery = z.infer<typeof PagingQuerySchema>

export const SyncDetailQuerySchema = z.object({
  ...paging,
  kind: z.enum(CHANGE_KINDS, invalid).optional(),
})
export type SyncDetailQuery = z.infer<typeof SyncDetailQuerySchema>

export const AuditQuerySchema = z.object({
  ...paging,
  event: z.string().trim().min(1, invalid).max(40, invalid).optional(),
  level: z.enum(AUDIT_LEVELS, invalid).optional(),
})
export type AuditQuery = z.infer<typeof AuditQuerySchema>

export const JobsQuerySchema = z.object({
  ...paging,
  status: z.enum(JOB_STATUSES, invalid).optional(),
  type: z.string().trim().min(1, invalid).max(40, invalid).optional(),
  orderId: uuidSchema.optional(),
})
export type JobsQuery = z.infer<typeof JobsQuerySchema>
export const ResolveJobSchema = z.object({ note: requiredText(300) })
export type ResolveJobBody = z.infer<typeof ResolveJobSchema>
