import {IStoryEngagementRepository, IStoryRepository, StoryNotFoundError} from '@api/stories/domain'

import {IViewStory} from '../../interfaces'

export default class ViewStoryUseCase implements IViewStory {
    constructor(private readonly stories: IStoryRepository, private readonly engagement: IStoryEngagementRepository) {
    }

    async execute(storyId: string, userId: string): Promise<void> {
        const now = new Date()
        const story = await this.stories.findById(storyId)
        if (!story || !story.isVisibleAt(now)) throw new StoryNotFoundError({storyId})
        await this.engagement.recordView(storyId, userId, now)
    }
}
