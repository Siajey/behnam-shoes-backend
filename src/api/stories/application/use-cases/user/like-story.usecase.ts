import {IStoryEngagementRepository, IStoryRepository, StoryNotFoundError} from '@api/stories/domain'

import {ILikeStory} from '../../interfaces'

export default class LikeStoryUseCase implements ILikeStory {
    constructor(private readonly stories: IStoryRepository,
                private readonly engagement: IStoryEngagementRepository) {
    }

    async execute(storyId: string, userId: string): Promise<void> {
        const now = new Date()
        const story = await this.stories.findById(storyId)
        if (!story || !story.isVisibleAt(now)) throw new StoryNotFoundError({storyId})
        await this.engagement.like(storyId, userId, now)
    }
}
