import { Inject, Injectable } from '@nestjs/common'
import { and, asc, desc, eq, gt, lt, lte, or, SQL } from 'drizzle-orm'

import { IStoryRepository, Story, StoryListQuery, StoryStatus } from '@api/stories/domain'
import { Database } from '@common/db'
import { DATABASE } from '@common/di'

import * as schema from '../models'
import { StoryMapper } from '../mappers'

@Injectable()
export class StoryRepository implements IStoryRepository {
  constructor(@Inject(DATABASE) private readonly db: Database<typeof schema>) {}

  async findById(id: string): Promise<Story | null> {
    const [row] = await this.db
      .select()
      .from(schema.stories)
      .where(eq(schema.stories.id, id))
      .limit(1)
    return row ? StoryMapper.toDomain(row) : null
  }

  async findVisible(now: Date, limit: number): Promise<Story[]> {
    const rows = await this.db
      .select()
      .from(schema.stories)
      .where(this.statusCondition('active', now))
      .orderBy(asc(schema.stories.position), desc(schema.stories.startsAt), asc(schema.stories.id))
      .limit(limit)
    return rows.map(StoryMapper.toDomain)
  }

  async list(query: StoryListQuery): Promise<Story[]> {
    const s = schema.stories
    const rows = await this.db
      .select()
      .from(s)
      .where(
        and(
          this.statusCondition(query.status, query.now),
          query.cursor
            ? or(
                lt(s.createdAt, query.cursor.at),
                and(eq(s.createdAt, query.cursor.at), lt(s.id, query.cursor.id)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(s.createdAt), desc(s.id))
      .limit(query.limit)
    return rows.map(StoryMapper.toDomain)
  }

  async save(story: Story): Promise<void> {
    const {
      id: _id,
      createdAt: _createdAt,
      createdBy: _createdBy,
      ...rest
    } = StoryMapper.toPersistence(story)
    await this.db
      .insert(schema.stories)
      .values(StoryMapper.toPersistence(story))
      .onConflictDoUpdate({
        target: schema.stories.id,
        set: rest,
      })
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(schema.stories).where(eq(schema.stories.id, id))
  }

  private statusCondition(status: StoryStatus | undefined, now: Date): SQL | undefined {
    const s = schema.stories
    switch (status) {
      case 'hidden':
        return eq(s.isActive, false)
      case 'scheduled':
        return and(eq(s.isActive, true), gt(s.startsAt, now))
      case 'expired':
        return and(eq(s.isActive, true), lte(s.expiresAt, now))
      case 'active':
        return and(eq(s.isActive, true), lte(s.startsAt, now), gt(s.expiresAt, now))
      default:
        return undefined
    }
  }
}
