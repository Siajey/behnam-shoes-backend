import { z } from 'zod'

export const HealthQuerySchema = z.object({
  refresh: z
    .enum(['true', 'false'], { error: 'errors.validation.invalidFieldValue' })
    .transform((v) => v === 'true')
    .optional(),
})
export type HealthQuery = z.infer<typeof HealthQuerySchema>
