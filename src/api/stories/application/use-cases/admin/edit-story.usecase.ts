import {IStoryRepository, StoryNotFoundError} from '@api/stories/domain'
import {ILogger} from '@common/logger'

import {EditStoryCommand, IEditStory} from '../../interfaces'

export default class EditStoryUseCase implements IEditStory {
    constructor(private readonly stories: IStoryRepository,
                private readonly logger: ILogger) {
    }

    async execute(command: EditStoryCommand, actorId: string) {
        const story = await this.stories.findById(command.storyId)
        if (!story) throw new StoryNotFoundError({storyId: command.storyId})
        const {storyId: _id, ...changes} = command
        story.edit(changes)
        await this.stories.save(story)
        void this.logger.info('Story edited', {
            module: 'EditStoryUseCase', operation: 'execute', event: 'story.edit',
            userId: actorId, resourceId: story.id
        })
        return story
    }
}
