import { decodeKeysetCursor, encodeKeysetCursor } from '@common/util'
import {
  InvalidStoryError,
  IStoryEngagementRepository,
  IStoryRepository,
  StoryNotFoundError,
} from '@api/stories/domain'

import { IListStoryViewers, ListStoryViewersCommand, StoryViewerPage } from '../../interfaces'

export default class ListStoryViewersUseCase implements IListStoryViewers {
  constructor(
    private readonly stories: IStoryRepository,
    private readonly engagement: IStoryEngagementRepository,
  ) {}

  async execute(command: ListStoryViewersCommand): Promise<StoryViewerPage> {
    if (!(await this.stories.findById(command.storyId)))
      throw new StoryNotFoundError({ storyId: command.storyId })
    const cursor = command.nextCursor ? decodeKeysetCursor(command.nextCursor) : null
    if (command.nextCursor && !cursor) throw new InvalidStoryError('cursor')
    const rows = await this.engagement.listViewers(command.storyId, cursor, command.pageSize + 1)
    const viewers = rows.slice(0, command.pageSize)
    const last = viewers[viewers.length - 1]
    return {
      viewers,
      nextCursor:
        rows.length > command.pageSize && last
          ? encodeKeysetCursor(last.viewedAt, last.userId)
          : null,
    }
  }
}
