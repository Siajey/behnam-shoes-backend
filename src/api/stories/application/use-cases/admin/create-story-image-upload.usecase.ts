import {IFileStorage, UploadTarget} from '@common/storage'

import {STORY_IMAGE_UPLOAD_POLICY} from '../../constants'
import {ICreateStoryImageUpload} from '../../interfaces'

export default class CreateStoryImageUploadUseCase implements ICreateStoryImageUpload {
    constructor(private readonly storage: IFileStorage) {
    }

    execute(command: { contentType: string; sizeBytes: number }): Promise<UploadTarget> {
        return this.storage.createUploadTarget(STORY_IMAGE_UPLOAD_POLICY, command)
    }
}
