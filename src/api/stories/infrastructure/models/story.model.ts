import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'

import { commonTimestamps, timestamptz } from '@common/db'

export const stories = pgTable(
  'stories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: varchar('title', { length: 40 }),
    caption: varchar('caption', { length: 200 }),
    imageKey: varchar('image_key', { length: 255 }).notNull(),
    ctaLabel: varchar('cta_label', { length: 40 }),
    ctaHref: varchar('cta_href', { length: 500 }),
    startsAt: timestamptz('starts_at').notNull(),
    expiresAt: timestamptz('expires_at').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    position: integer('position').notNull().default(0),
    createdBy: uuid('created_by').notNull(),
    ...commonTimestamps,
  },
  (t) => [
    index('stories_visible_idx').on(t.isActive, t.startsAt, t.expiresAt),
    index('stories_created_idx').on(t.createdAt, t.id),
    check(
      'stories_schedule_valid',
      sql`${t.expiresAt}
    >
    ${t.startsAt}`,
    ),
  ],
)

export const storyViews = pgTable(
  'story_views',
  {
    storyId: uuid('story_id')
      .notNull()
      .references(() => stories.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    viewedAt: timestamptz('viewed_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.storyId, t.userId] }),
    index('story_views_story_time_idx').on(t.storyId, t.viewedAt, t.userId),
  ],
)

export const storyLikes = pgTable(
  'story_likes',
  {
    storyId: uuid('story_id')
      .notNull()
      .references(() => stories.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.storyId, t.userId] }),
    index('story_likes_user_idx').on(t.userId),
  ],
)
