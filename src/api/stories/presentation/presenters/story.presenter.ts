import {Story, StoryCounts, StoryViewer} from '@api/stories/domain'

export type UrlOf = (fileKey: string) => string

export class StoryPresenter {
    static publicItem(s: Story, urlOf: UrlOf) {
        return {
            id: s.id,
            title: s.title,
            caption: s.caption,
            imageUrl: urlOf(s.imageKey),
            ctaLabel: s.ctaLabel,
            ctaHref: s.ctaHref,
            startsAt: s.startsAt.toISOString(),
            expiresAt: s.expiresAt.toISOString()
        }
    }

    static adminItem(s: Story, counts: StoryCounts, urlOf: UrlOf, now: Date = new Date()) {
        return {
            ...StoryPresenter.publicItem(s, urlOf),
            imageKey: s.imageKey,
            status: s.statusAt(now),
            isActive: s.isActive,
            position: s.position,
            views: counts.views,
            likes: counts.likes,
            createdBy: s.createdBy,
            createdAt: s.createdAt.toISOString(),
            updatedAt: s.updatedAt.toISOString()
        }
    }

    static viewer(v: StoryViewer) {
        return {userId: v.userId, viewedAt: v.viewedAt.toISOString(), liked: v.liked}
    }
}
