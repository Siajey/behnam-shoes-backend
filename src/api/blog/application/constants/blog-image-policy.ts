import { UploadPolicy } from '@common/storage'

export const BLOG_IMAGE_UPLOAD_POLICY: UploadPolicy = {
  folder: 'blog',
  allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
  maxSizeBytes: 5 * 1024 * 1024,
}
