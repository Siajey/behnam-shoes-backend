import {
  IStoryEngagementRepository,
  IStoryRepository,
  StoryNotFoundError,
} from '@api/stories/domain'

import { IAdminGetStory, StoryWithStats } from '../../interfaces'

export default class AdminGetStoryUseCase implements IAdminGetStory {
  constructor(
    private readonly stories: IStoryRepository,
    private readonly engagement: IStoryEngagementRepository,
  ) {}

  async execute(storyId: string): Promise<StoryWithStats> {
    const story = await this.stories.findById(storyId)
    if (!story) throw new StoryNotFoundError({ storyId })
    const counts = await this.engagement.countsFor([story.id])
    return { story, counts: counts.get(story.id) ?? { views: 0, likes: 0 } }
  }
}
