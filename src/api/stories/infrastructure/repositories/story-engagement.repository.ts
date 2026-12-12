import { Inject, Injectable } from '@nestjs/common'
import { and, count, desc, eq, inArray, lt, or } from 'drizzle-orm'

import { IStoryEngagementRepository, StoryCounts, StoryViewer } from '@api/stories/domain'
import { Database } from '@common/db'
import { DATABASE } from '@common/di'

import * as schema from '../models/story.model'

@Injectable()
export class StoryEngagementRepository implements IStoryEngagementRepository {
  constructor(@Inject(DATABASE) private readonly db: Database<typeof schema>) {}

  async recordView(storyId: string, userId: string, at: Date): Promise<void> {
    await this.db
      .insert(schema.storyViews)
      .values({ storyId, userId, viewedAt: at })
      .onConflictDoNothing()
  }

  async like(storyId: string, userId: string, at: Date): Promise<void> {
    await this.db
      .insert(schema.storyLikes)
      .values({ storyId, userId, createdAt: at })
      .onConflictDoNothing()
  }

  async unlike(storyId: string, userId: string): Promise<void> {
    await this.db
      .delete(schema.storyLikes)
      .where(and(eq(schema.storyLikes.storyId, storyId), eq(schema.storyLikes.userId, userId)))
  }

  async findUserState(userId: string, storyIds: string[]) {
    if (!storyIds.length) return { seenIds: [], likedIds: [] }
    const [seen, liked] = await Promise.all([
      this.db
        .select({ id: schema.storyViews.storyId })
        .from(schema.storyViews)
        .where(
          and(eq(schema.storyViews.userId, userId), inArray(schema.storyViews.storyId, storyIds)),
        ),
      this.db
        .select({ id: schema.storyLikes.storyId })
        .from(schema.storyLikes)
        .where(
          and(eq(schema.storyLikes.userId, userId), inArray(schema.storyLikes.storyId, storyIds)),
        ),
    ])
    return { seenIds: seen.map((r) => r.id), likedIds: liked.map((r) => r.id) }
  }

  async countsFor(storyIds: string[]): Promise<Map<string, StoryCounts>> {
    const result = new Map<string, StoryCounts>()
    if (!storyIds.length) return result
    const [views, likes] = await Promise.all([
      this.db
        .select({
          storyId: schema.storyViews.storyId,
          total: count(),
        })
        .from(schema.storyViews)
        .where(inArray(schema.storyViews.storyId, storyIds))
        .groupBy(schema.storyViews.storyId),
      this.db
        .select({
          storyId: schema.storyLikes.storyId,
          total: count(),
        })
        .from(schema.storyLikes)
        .where(inArray(schema.storyLikes.storyId, storyIds))
        .groupBy(schema.storyLikes.storyId),
    ])
    for (const id of storyIds) result.set(id, { views: 0, likes: 0 })
    for (const v of views) (result.get(v.storyId) as StoryCounts).views = v.total
    for (const l of likes) (result.get(l.storyId) as StoryCounts).likes = l.total
    return result
  }

  async listViewers(
    storyId: string,
    cursor: { at: Date; id: string } | null,
    limit: number,
  ): Promise<StoryViewer[]> {
    const v = schema.storyViews
    const rows = await this.db
      .select({
        userId: v.userId,
        viewedAt: v.viewedAt,
      })
      .from(v)
      .where(
        and(
          eq(v.storyId, storyId),
          cursor
            ? or(lt(v.viewedAt, cursor.at), and(eq(v.viewedAt, cursor.at), lt(v.userId, cursor.id)))
            : undefined,
        ),
      )
      .orderBy(desc(v.viewedAt), desc(v.userId))
      .limit(limit)
    if (!rows.length) return []
    const liked = await this.db
      .select({ userId: schema.storyLikes.userId })
      .from(schema.storyLikes)
      .where(
        and(
          eq(schema.storyLikes.storyId, storyId),
          inArray(
            schema.storyLikes.userId,
            rows.map((r) => r.userId),
          ),
        ),
      )
    const ids = new Set(liked.map((x) => x.userId))
    return rows.map((r) => ({ userId: r.userId, viewedAt: r.viewedAt, liked: ids.has(r.userId) }))
  }
}
