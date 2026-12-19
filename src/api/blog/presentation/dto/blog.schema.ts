import { BLOG_IMAGE_UPLOAD_POLICY } from '@api/blog/application'
import { isValidSlug, MAX_CONTENT_LENGTH } from '@api/blog/domain'
import { isNonEmptyBody, requiredText, uuidSchema } from '@common/validations'
import { z } from 'zod'

const invalid = { error: 'errors.validation.invalidFieldValue' }

const instant = z.iso
  .datetime({ offset: true, error: 'errors.validation.invalidFieldValue' })
  .transform((v) => new Date(v))

const slug = z.string().trim().toLowerCase().refine(isValidSlug, invalid)
const content = z.string(invalid).max(MAX_CONTENT_LENGTH, invalid)
const coverKey = z.string().trim().min(1, invalid).max(255, invalid)
const tags = z.array(requiredText(30)).max(10, invalid)
const keywords = z.array(requiredText(40)).max(15, invalid)

const pagination = {
  pageSize: z.coerce.number(invalid).int(invalid).min(1, invalid).max(50, invalid).default(12),
  nextCursor: z.string().trim().min(1, invalid).max(200, invalid).optional(),
  tag: z.string().trim().min(1, invalid).max(30, invalid).optional(),
  q: z.string().trim().min(1, invalid).max(100, invalid).optional(),
}

export const PostIdParamSchema = uuidSchema
export const PostSlugParamSchema = z.string().trim().min(1, invalid).max(120, invalid)

export const ListPostsQuerySchema = z.object(pagination)
export type ListPostsQuery = z.infer<typeof ListPostsQuerySchema>

export const AdminListPostsQuerySchema = z.object({
  ...pagination,
  status: z.enum(['draft', 'published'], invalid).optional(),
})
export type AdminListPostsQuery = z.infer<typeof AdminListPostsQuerySchema>

export const CreateBlogImageUploadSchema = z.object({
  contentType: z.enum(BLOG_IMAGE_UPLOAD_POLICY.allowedContentTypes as [string, ...string[]], {
    error: 'errors.file.fileTypeNotAllowed',
  }),
  sizeBytes: z
    .number(invalid)
    .int(invalid)
    .min(1, { error: 'errors.validation.mustBePositive' })
    .max(BLOG_IMAGE_UPLOAD_POLICY.maxSizeBytes, { error: 'errors.file.fileTooLarge' }),
})
export type CreateBlogImageUploadBody = z.infer<typeof CreateBlogImageUploadSchema>

export const CreateBlogPostSchema = z.object({
  title: requiredText(200),
  slug: slug.optional(),
  contentMarkdown: content.optional(),
  coverImageKey: coverKey.nullish(),
  tags: tags.optional(),
  keywords: keywords.optional(),
  metaTitle: requiredText(70).nullish(),
  metaDescription: requiredText(300).nullish(),
})
export type CreateBlogPostBody = z.infer<typeof CreateBlogPostSchema>

export const EditBlogPostSchema = z
  .object({
    title: requiredText(200).optional(),
    slug: slug.optional(),
    contentMarkdown: content.optional(),
    coverImageKey: coverKey.nullable().optional(),
    tags: tags.optional(),
    keywords: keywords.optional(),
    metaTitle: requiredText(70).nullable().optional(),
    metaDescription: requiredText(300).nullable().optional(),
  })
  .refine(isNonEmptyBody, { error: 'errors.validation.requiredRequestBody' })
export type EditBlogPostBody = z.infer<typeof EditBlogPostSchema>

export const PublishBlogPostSchema = z.object({ publishedAt: instant.optional() }) // a future date schedules it
export type PublishBlogPostBody = z.infer<typeof PublishBlogPostSchema>

export const PreviewBlogContentSchema = z.object({ contentMarkdown: content })
export type PreviewBlogContentBody = z.infer<typeof PreviewBlogContentSchema>
