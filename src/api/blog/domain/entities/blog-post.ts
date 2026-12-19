import { randomUUID } from 'node:crypto'

import { normalizePersianLetters } from '@common/util'

import { BlogPostNotPublishableError, InvalidBlogPostError } from '../errors'
import { cleanList, estimateReadingMinutes, isValidSlug, makeExcerpt } from '../services'

export const BLOG_POST_STATUSES = ['draft', 'published'] as const
export type BlogPostStatus = (typeof BLOG_POST_STATUSES)[number]

export const MAX_CONTENT_LENGTH = 200_000

export interface RenderedBody {
  html: string
  plainText: string
}

export interface BlogPostProps {
  id: string
  title: string
  slug: string
  contentMarkdown: string
  contentHtml: string
  excerpt: string
  readingMinutes: number
  coverImageKey: string | null
  tags: string[]
  keywords: string[]
  metaTitle: string | null
  metaDescription: string | null
  status: BlogPostStatus
  publishedAt: Date | null
  createdBy: string
  updatedBy: string | null
  createdAt: Date
  updatedAt: Date
}

export interface NewBlogPost {
  title: string
  slug: string
  contentMarkdown: string
  coverImageKey?: string | null
  tags?: string[]
  keywords?: string[]
  metaTitle?: string | null
  metaDescription?: string | null
  createdBy: string
}

export interface BlogPostChanges {
  title?: string
  slug?: string
  contentMarkdown?: string
  coverImageKey?: string | null
  tags?: string[]
  keywords?: string[]
  metaTitle?: string | null
  metaDescription?: string | null
}

const optionalText = (
  value: string | null | undefined,
  max: number,
  reason: string,
): string | null => {
  const text = normalizePersianLetters((value ?? '').trim())
  if (text.length === 0) return null
  if (text.length > max) throw new InvalidBlogPostError(reason)
  return text
}

const cleanTitle = (value: string): string => {
  const title = normalizePersianLetters(value.trim())
  if (title.length < 1 || title.length > 200) throw new InvalidBlogPostError('title')
  return title
}

const cleanSlug = (value: string): string => {
  const slug = value.trim().toLowerCase()
  if (!isValidSlug(slug)) throw new InvalidBlogPostError('slug')
  return slug
}

const cleanCover = (value: string | null | undefined): string | null => {
  const key = (value ?? '').trim()
  if (key.length === 0) return null
  if (key.length > 255) throw new InvalidBlogPostError('coverImageKey')
  return key
}

export class BlogPost {
  private constructor(private props: BlogPostProps) {}

  static create(input: NewBlogPost, rendered: RenderedBody, now: Date = new Date()): BlogPost {
    if (input.contentMarkdown.length > MAX_CONTENT_LENGTH) throw new InvalidBlogPostError('content')

    return new BlogPost({
      id: randomUUID(),
      title: cleanTitle(input.title),
      slug: cleanSlug(input.slug),
      contentMarkdown: input.contentMarkdown,
      contentHtml: rendered.html,
      excerpt: makeExcerpt(rendered.plainText),
      readingMinutes: estimateReadingMinutes(rendered.plainText),
      coverImageKey: cleanCover(input.coverImageKey),
      tags: cleanList(input.tags ?? [], 10, 30, 'tags'),
      keywords: cleanList(input.keywords ?? [], 15, 40, 'keywords'),
      metaTitle: optionalText(input.metaTitle, 70, 'metaTitle'),
      metaDescription: optionalText(input.metaDescription, 300, 'metaDescription'),
      status: 'draft',
      publishedAt: null,
      createdBy: input.createdBy,
      updatedBy: null,
      createdAt: now,
      updatedAt: now,
    })
  }

  static restore(props: BlogPostProps): BlogPost {
    return new BlogPost(props)
  }

  get id() {
    return this.props.id
  }
  get title() {
    return this.props.title
  }
  get slug() {
    return this.props.slug
  }
  get contentMarkdown() {
    return this.props.contentMarkdown
  }
  get contentHtml() {
    return this.props.contentHtml
  }
  get excerpt() {
    return this.props.excerpt
  }
  get readingMinutes() {
    return this.props.readingMinutes
  }
  get coverImageKey() {
    return this.props.coverImageKey
  }
  get tags(): readonly string[] {
    return this.props.tags
  }
  get keywords(): readonly string[] {
    return this.props.keywords
  }
  get metaTitle() {
    return this.props.metaTitle
  }
  get metaDescription() {
    return this.props.metaDescription
  }
  get status() {
    return this.props.status
  }
  get publishedAt() {
    return this.props.publishedAt
  }
  get createdBy() {
    return this.props.createdBy
  }
  get updatedBy() {
    return this.props.updatedBy
  }
  get createdAt() {
    return this.props.createdAt
  }
  get updatedAt() {
    return this.props.updatedAt
  }

  edit(
    changes: BlogPostChanges,
    rendered: RenderedBody | null,
    actorId: string,
    now: Date = new Date(),
  ): void {
    const p = this.props

    if (changes.title !== undefined) p.title = cleanTitle(changes.title)
    if (changes.slug !== undefined) p.slug = cleanSlug(changes.slug)
    if (changes.contentMarkdown !== undefined) {
      if (changes.contentMarkdown.length > MAX_CONTENT_LENGTH || !rendered)
        throw new InvalidBlogPostError('content')
      p.contentMarkdown = changes.contentMarkdown
      p.contentHtml = rendered.html
      p.excerpt = makeExcerpt(rendered.plainText)
      p.readingMinutes = estimateReadingMinutes(rendered.plainText)
    }
    if (changes.coverImageKey !== undefined) p.coverImageKey = cleanCover(changes.coverImageKey)
    if (changes.tags !== undefined) p.tags = cleanList(changes.tags, 10, 30, 'tags')
    if (changes.keywords !== undefined) p.keywords = cleanList(changes.keywords, 15, 40, 'keywords')
    if (changes.metaTitle !== undefined)
      p.metaTitle = optionalText(changes.metaTitle, 70, 'metaTitle')
    if (changes.metaDescription !== undefined) {
      p.metaDescription = optionalText(changes.metaDescription, 300, 'metaDescription')
    }

    p.updatedBy = actorId
    p.updatedAt = now
  }

  publish(at: Date, actorId: string, now: Date = new Date()): void {
    if (this.props.contentMarkdown.trim().length === 0) throw new BlogPostNotPublishableError()
    this.props.status = 'published'
    this.props.publishedAt = at
    this.props.updatedBy = actorId
    this.props.updatedAt = now
  }

  unpublish(actorId: string, now: Date = new Date()): void {
    this.props.status = 'draft'
    this.props.publishedAt = null
    this.props.updatedBy = actorId
    this.props.updatedAt = now
  }

  isPublicAt(now: Date): boolean {
    return (
      this.props.status === 'published' &&
      this.props.publishedAt !== null &&
      this.props.publishedAt <= now
    )
  }
}
