import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'

import { BLOG_POST_STATUSES } from '@api/blog/domain'
import { commonTimestamps, timestamptz } from '@common/db'

export const blogPostStatusEnum = pgEnum('blog_post_status', BLOG_POST_STATUSES)

export const blogPosts = pgTable(
  'blog_posts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: varchar('title', { length: 200 }).notNull(),
    slug: varchar('slug', { length: 120 }).notNull(),
    contentMarkdown: text('content_markdown').notNull().default(''),
    contentHtml: text('content_html').notNull().default(''),
    excerpt: varchar('excerpt', { length: 300 }).notNull().default(''),
    readingMinutes: integer('reading_minutes').notNull().default(1),
    coverImageKey: varchar('cover_image_key', { length: 255 }),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    keywords: text('keywords')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    metaTitle: varchar('meta_title', { length: 70 }),
    metaDescription: varchar('meta_description', { length: 300 }),
    status: blogPostStatusEnum('status').notNull().default('draft'),
    publishedAt: timestamptz('published_at'),
    createdBy: uuid('created_by').notNull(),
    updatedBy: uuid('updated_by'),
    ...commonTimestamps,
  },
  (t) => [
    uniqueIndex('blog_posts_slug_uq').on(t.slug),
    index('blog_posts_published_idx').on(t.status, t.publishedAt, t.id),
    index('blog_posts_updated_idx').on(t.updatedAt, t.id),
    index('blog_posts_tags_gin').using('gin', t.tags),
    check(
      'blog_posts_published_has_date',
      sql`${t.status} <> 'published' or ${t.publishedAt} is not null`,
    ),
  ],
)
