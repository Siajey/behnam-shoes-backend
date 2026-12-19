import { UploadPolicy } from '@common/storage'

export const STORY_IMAGE_UPLOAD_POLICY: UploadPolicy = {
  folder: 'stories',
  allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
  maxSizeBytes: 5 * 1024 * 1024,
}
export const MAX_PUBLIC_STORIES = 50
