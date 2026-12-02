import {IStoryRepository, StoryNotFoundError} from '@api/stories/domain'
import {ILogger} from '@common/logger'
import {discardFile, IFileStorage} from '@common/storage'

import {IDeleteStory} from '../../interfaces'

export default class DeleteStoryUseCase implements IDeleteStory {
    constructor(private readonly stories: IStoryRepository, private readonly storage: IFileStorage, private readonly logger: ILogger) {
    }

    async execute(storyId: string, actorId: string): Promise<void> {
        const story = await this.stories.findById(storyId)
        if (!story) throw new StoryNotFoundError({storyId})
        await this.stories.delete(story.id)
        await discardFile(this.storage, this.logger, story.imageKey, 'DeleteStoryUseCase')
        void this.logger.info('Story deleted', {
            module: 'DeleteStoryUseCase', operation: 'execute', event: 'story.delete',
            userId: actorId, resourceId: story.id
        })
    }
}
