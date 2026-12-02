import {IStoryRepository, Story} from '@api/stories/domain'
import {ILogger} from '@common/logger'
import {IFileStorage} from '@common/storage'

import {STORY_IMAGE_UPLOAD_POLICY} from '../../constants'
import {CreateStoryCommand, ICreateStory} from '../../interfaces'

export default class CreateStoryUseCase implements ICreateStory {
    constructor(private readonly stories: IStoryRepository, private readonly storage: IFileStorage, private readonly logger: ILogger) {
    }

    async execute(command: CreateStoryCommand, actorId: string): Promise<Story> {
        const story = Story.create({...command, createdBy: actorId})
        await this.storage.verifyUploaded(STORY_IMAGE_UPLOAD_POLICY, story.imageKey)
        await this.stories.save(story)
        void this.logger.info('Story created', {
            module: 'CreateStoryUseCase',
            operation: 'execute',
            event: 'story.create',
            userId: actorId,
            resourceId: story.id,
            data: {startsAt: story.startsAt.toISOString(), expiresAt: story.expiresAt.toISOString()}
        })
        return story
    }
}
