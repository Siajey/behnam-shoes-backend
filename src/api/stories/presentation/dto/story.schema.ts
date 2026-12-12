import { z } from 'zod'

import { STORY_IMAGE_UPLOAD_POLICY } from '@api/stories/application'
import { isNonEmptyBody, requiredText, uuidSchema } from '@common/validations'

const invalid = { error: 'errors.validation.invalidFieldValue' }
const instant = z.iso
  .datetime({ offset: true, error: 'errors.validation.invalidFieldValue' })
  .transform((v) => new Date(v))
const href = z.string().trim().min(1, invalid).max(500, invalid)
const position = z.number(invalid).int(invalid).min(0, invalid).max(9999, invalid)
const pagination = {
  pageSize: z.coerce.number(invalid).int(invalid).min(1, invalid).max(100, invalid).default(30),
  nextCursor: z.string().trim().min(1, invalid).max(200, invalid).optional(),
}
export const StoryIdParamSchema = uuidSchema
export const CreateStoryImageUploadSchema = z.object({
  contentType: z.enum(STORY_IMAGE_UPLOAD_POLICY.allowedContentTypes as [string, ...string[]], {
    error: 'errors.file.fileTypeNotAllowed',
  }),
  sizeBytes: z
    .number(invalid)
    .int(invalid)
    .min(1, { error: 'errors.validation.mustBePositive' })
    .max(STORY_IMAGE_UPLOAD_POLICY.maxSizeBytes, { error: 'errors.file.fileTooLarge' }),
})
export type CreateStoryImageUploadBody = z.infer<typeof CreateStoryImageUploadSchema>
export const CreateStorySchema = z.object({
  imageKey: z.string().trim().min(1, invalid).max(255, invalid),
  title: requiredText(40).nullish(),
  caption: requiredText(200).nullish(),
  ctaLabel: requiredText(40).nullish(),
  ctaHref: href.nullish(),
  startsAt: instant.optional(),
  expiresAt: instant.optional(),
  isActive: z.boolean(invalid).optional(),
  position: position.optional(),
})
export type CreateStoryBody = z.infer<typeof CreateStorySchema>
export const EditStorySchema = z
  .object({
    title: requiredText(40).nullable().optional(),
    caption: requiredText(200).nullable().optional(),
    ctaLabel: requiredText(40).nullable().optional(),
    ctaHref: href.nullable().optional(),
    startsAt: instant.optional(),
    expiresAt: instant.optional(),
    isActive: z.boolean(invalid).optional(),
    position: position.optional(),
  })
  .refine(isNonEmptyBody, { error: 'errors.validation.requiredRequestBody' })
export type EditStoryBody = z.infer<typeof EditStorySchema>
export const AdminListStoriesQuerySchema = z.object({
  ...pagination,
  status: z.enum(['active', 'scheduled', 'expired', 'hidden'], invalid).optional(),
})
export type AdminListStoriesQuery = z.infer<typeof AdminListStoriesQuerySchema>
export const ListStoryViewersQuerySchema = z.object(pagination)
export type ListStoryViewersQuery = z.infer<typeof ListStoryViewersQuerySchema>
