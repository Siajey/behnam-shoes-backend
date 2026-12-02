import {decodeKeysetCursor, encodeKeysetCursor} from '@common/util'
import {InvalidStoryError, IStoryEngagementRepository, IStoryRepository} from '@api/stories/domain'

import {AdminListStoriesCommand, AdminStoryPage, IAdminListStories} from '../../interfaces'

const NO_COUNTS = {views: 0, likes: 0}
export default class AdminListStoriesUseCase implements IAdminListStories {
    constructor(private readonly stories: IStoryRepository, private readonly engagement: IStoryEngagementRepository) {
    }

    async execute(command: AdminListStoriesCommand): Promise<AdminStoryPage> {
        const cursor = command.nextCursor ? decodeKeysetCursor(command.nextCursor) : null
        if (command.nextCursor && !cursor) throw new InvalidStoryError('cursor')
        const rows = await this.stories.list({
            status: command.status,
            now: new Date(),
            cursor,
            limit: command.pageSize + 1
        })
        const page = rows.slice(0, command.pageSize)
        const last = page[page.length - 1]
        const counts = await this.engagement.countsFor(page.map((s) => s.id))
        return {
            items: page.map((story) => ({story, counts: counts.get(story.id) ?? NO_COUNTS})),
            nextCursor: rows.length > command.pageSize && last ? encodeKeysetCursor(last.createdAt, last.id) : null
        }
    }
}
