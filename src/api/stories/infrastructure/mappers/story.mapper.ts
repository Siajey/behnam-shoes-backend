import {Story} from '@api/stories/domain'

import {stories} from '../models'

export class StoryMapper {
    static toDomain(row: typeof stories.$inferSelect): Story {
        return Story.restore({
            id: row.id,
            title: row.title,
            caption: row.caption,
            imageKey: row.imageKey,
            ctaLabel: row.ctaLabel,
            ctaHref: row.ctaHref,
            startsAt: row.startsAt,
            expiresAt: row.expiresAt,
            isActive: row.isActive,
            position: row.position,
            createdBy: row.createdBy,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt
        })
    }

    static toPersistence(s: Story): typeof stories.$inferInsert {
        return {
            id: s.id,
            title: s.title,
            caption: s.caption,
            imageKey: s.imageKey,
            ctaLabel: s.ctaLabel,
            ctaHref: s.ctaHref,
            startsAt: s.startsAt,
            expiresAt: s.expiresAt,
            isActive: s.isActive,
            position: s.position,
            createdBy: s.createdBy,
            createdAt: s.createdAt,
            updatedAt: s.updatedAt
        }
    }
}
