import { Inject, Injectable } from '@nestjs/common'
import { and, arrayContains, desc, eq, ilike, lt, lte, ne, or, sql, SQL } from 'drizzle-orm'

import { Database } from '@common/db'
import { DATABASE } from '@common/di'
import {
  AdminPostQuery,
  BlogPost,
  BlogPostSummary,
  BlogSlugTakenError,
  IBlogPostRepository,
  PublishedPostQuery,
} from '@api/blog/domain'

import * as schema from '../models'

import { BlogPostMapper } from '../mappers'

const p = schema.blogPosts

const SUMMARY_COLUMNS = {
  id: p.id,
  title: p.title,
  slug: p.slug,
  excerpt: p.excerpt,
  readingMinutes: p.readingMinutes,
  coverImageKey: p.coverImageKey,
  tags: p.tags,
  metaDescription: p.metaDescription,
  status: p.status,
  publishedAt: p.publishedAt,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
}

const escapeLike = (value: string): string => value.replace(/[\%_]/g, '\\$&')

const isUniqueViolation = (error: unknown): boolean => {
  const e = error as { code?: string; cause?: { code?: string } } | null
  return e?.code === '23505' || e?.cause?.code === '23505'
}

@Injectable()
export class BlogPostRepository implements IBlogPostRepository {
  constructor(@Inject(DATABASE) private readonly db: Database<typeof schema>) {}

  async findById(id: string): Promise<BlogPost | null> {
    const [row] = await this.db.select().from(p).where(eq(p.id, id)).limit(1)
    return row ? BlogPostMapper.toDomain(row) : null
  }

  async findPublishedBySlug(slug: string, now: Date): Promise<BlogPost | null> {
    const [row] = await this.db
      .select()
      .from(p)
      .where(and(eq(p.slug, slug), eq(p.status, 'published'), lte(p.publishedAt, now)))
      .limit(1)
    return row ? BlogPostMapper.toDomain(row) : null
  }

  async slugExists(slug: string, excludeId?: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: p.id })
      .from(p)
      .where(and(eq(p.slug, slug), excludeId ? ne(p.id, excludeId) : undefined))
      .limit(1)
    return !!row
  }

  async save(post: BlogPost): Promise<void> {
    const {
      id,
      createdAt: _createdAt,
      createdBy: _createdBy,
      ...rest
    } = BlogPostMapper.toPersistence(post)
    try {
      await this.db
        .insert(p)
        .values(BlogPostMapper.toPersistence(post))
        .onConflictDoUpdate({ target: p.id, set: rest })
      void id
    } catch (error) {
      if (isUniqueViolation(error)) throw new BlogSlugTakenError(post.slug) // someone took it a moment ago
      throw error
    }
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(p).where(eq(p.id, id))
  }

  async listPublished(query: PublishedPostQuery): Promise<BlogPostSummary[]> {
    return this.db
      .select(SUMMARY_COLUMNS)
      .from(p)
      .where(
        and(
          eq(p.status, 'published'),
          lte(p.publishedAt, query.now),
          this.filters(query.tag, query.q),
          query.nextCursor
            ? or(
                lt(p.publishedAt, query.nextCursor.at),
                and(eq(p.publishedAt, query.nextCursor.at), lt(p.id, query.nextCursor.id)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(p.publishedAt), desc(p.id))
      .limit(query.limit)
  }

  async listForAdmin(query: AdminPostQuery): Promise<BlogPostSummary[]> {
    return this.db
      .select(SUMMARY_COLUMNS)
      .from(p)
      .where(
        and(
          query.status ? eq(p.status, query.status) : undefined,
          this.filters(query.tag, query.q),
          query.nextCursor
            ? or(
                lt(p.updatedAt, query.nextCursor.at),
                and(eq(p.updatedAt, query.nextCursor.at), lt(p.id, query.nextCursor.id)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(p.updatedAt), desc(p.id))
      .limit(query.limit)
  }

  async tagCounts(now: Date): Promise<{ tag: string; count: number }[]> {
    const result = await this.db.execute(sql`
      select tag, count(*)::int as count
      from (
        select unnest(${p.tags}) as tag
        from ${p}
        where ${p.status} = 'published' and ${p.publishedAt} <= ${now}
      ) t
      group by tag
      order by count desc, tag asc
      limit 100
    `)
    return (result as unknown as { rows: { tag: string; count: number }[] }).rows
  }

  async publishedSlugs(now: Date, limit: number): Promise<{ slug: string; updatedAt: Date }[]> {
    return this.db
      .select({ slug: p.slug, updatedAt: p.updatedAt })
      .from(p)
      .where(and(eq(p.status, 'published'), lte(p.publishedAt, now)))
      .orderBy(desc(p.publishedAt))
      .limit(limit)
  }

  private filters(tag?: string, q?: string): SQL | undefined {
    const like = q?.trim() ? `%${escapeLike(q.trim())}%` : null
    return and(
      tag ? arrayContains(p.tags, [tag]) : undefined,
      like ? or(ilike(p.title, like), ilike(p.excerpt, like)) : undefined,
    )
  }
}
