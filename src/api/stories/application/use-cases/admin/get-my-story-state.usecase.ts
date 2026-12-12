import { IStoryEngagementRepository, IStoryRepository } from '@api/stories/domain'

import { MAX_PUBLIC_STORIES } from '../../constants'
import { IGetMyStoryState, MyStoryState } from '../../interfaces'

export default class GetMyStoryStateUseCase implements IGetMyStoryState {
  constructor(
    private readonly stories: IStoryRepository,
    private readonly engagement: IStoryEngagementRepository,
  ) {}

  async execute(userId: string): Promise<MyStoryState> {
    const visible = await this.stories.findVisible(new Date(), MAX_PUBLIC_STORIES)
    return this.engagement.findUserState(
      userId,
      visible.map((s) => s.id),
    )
  }
}
