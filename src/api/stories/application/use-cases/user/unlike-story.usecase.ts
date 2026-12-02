import {IStoryEngagementRepository} from '@api/stories/domain'

import {IUnlikeStory} from '../../interfaces'

export default class UnlikeStoryUseCase implements IUnlikeStory {
    constructor(private readonly engagement: IStoryEngagementRepository) {
    }

    async execute(storyId: string, userId: string): Promise<void> {
        await this.engagement.unlike(storyId, userId)
    }
}
