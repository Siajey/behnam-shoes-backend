import { BlogPost, BlogPostStatus } from '../entities'

export interface BlogPostSummary {
  id: string
  title: string
  slug: string
  excerpt: string
  readingMinutes: number
  coverImageKey: string | null
  tags: string[]
  metaDescription: string | null
  status: BlogPostStatus
  publishedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface BlogCursor {
  at: Date
  id: string
}

export interface PublishedPostQuery {
  now: Date
  tag?: string
  q?: string
  nextCursor?: BlogCursor | null
  limit: number
}

export interface AdminPostQuery {
  status?: BlogPostStatus
  tag?: string
  q?: string
  nextCursor?: BlogCursor | null
  limit: number
}

export interface IBlogPostRepository {
  findById(id: string): Promise<BlogPost | null>
  findPublishedBySlug(slug: string, now: Date): Promise<BlogPost | null>
  slugExists(slug: string, excludeId?: string): Promise<boolean>
  save(post: BlogPost): Promise<void>
  delete(id: string): Promise<void>
  listPublished(query: PublishedPostQuery): Promise<BlogPostSummary[]>
  listForAdmin(query: AdminPostQuery): Promise<BlogPostSummary[]>
  tagCounts(now: Date): Promise<{ tag: string; count: number }[]>
  publishedSlugs(now: Date, limit: number): Promise<{ slug: string; updatedAt: Date }[]>
}
