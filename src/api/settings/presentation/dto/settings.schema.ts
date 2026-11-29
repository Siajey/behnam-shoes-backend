import { z } from 'zod'

import { SETTINGS_IMAGE_UPLOAD_POLICY } from '@api/settings/application'
import { requiredText, uuidSchema } from '@common/validations'
import { HERO_MAX_SLIDES, HERO_MIN_SLIDES } from '@api/settings/domain'

const invalid = { error: 'errors.validation.invalidFieldValue' }

const HeroSlideSchema = z.object({
    id: uuidSchema.optional(),
    imageKey: z.string().trim().min(1, invalid).max(255, invalid),
    altText: requiredText(200).nullish(),
    title: requiredText(100),
    subtitle: requiredText(200).nullish(),
    ctaLabel: requiredText(40).nullish(),
    ctaHref: z.string().trim().min(1, invalid).max(500, invalid).nullish(),
})

export const CreateSettingsImageUploadSchema = z.object({
  contentType: z.enum(SETTINGS_IMAGE_UPLOAD_POLICY.allowedContentTypes as [string, ...string[]], {
    error: 'errors.file.fileTypeNotAllowed',
  }),
  sizeBytes: z
    .number(invalid)
    .int(invalid)
    .min(1, { error: 'errors.validation.mustBePositive' })
    .max(SETTINGS_IMAGE_UPLOAD_POLICY.maxSizeBytes, { error: 'errors.file.fileTooLarge' }),
})
export type CreateSettingsImageUploadBody = z.infer<typeof CreateSettingsImageUploadSchema>


export const UpdateHeroSchema = z.object({
    slides: z.array(HeroSlideSchema).min(HERO_MIN_SLIDES, invalid).max(HERO_MAX_SLIDES, invalid),
})

export type UpdateHeroBody = z.infer<typeof UpdateHeroSchema>
