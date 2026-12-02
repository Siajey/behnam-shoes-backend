import { IFileStorage, UploadTarget } from '@common/storage'

import { BLOG_IMAGE_UPLOAD_POLICY } from '../../constants'
import { ICreateBlogImageUpload } from '../../interfaces'

export default class CreateBlogImageUploadUseCase implements ICreateBlogImageUpload {
  constructor(private readonly storage: IFileStorage) {}

  execute(command: { contentType: string; sizeBytes: number }): Promise<UploadTarget> {
    return this.storage.createUploadTarget(BLOG_IMAGE_UPLOAD_POLICY, command)
  }
}
