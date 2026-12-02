import { BlogPost, BlogPostSummary } from '@api/blog/domain'

export type UrlOf = (fileKey: string) => string

const cover = (key: string | null, urlOf: UrlOf): string | null => (key ? urlOf(key) : null)

export class BlogPresenter {
  static card(s: BlogPostSummary, urlOf: UrlOf) {
    return {
      id: s.id,
      title: s.title,
      slug: s.slug,
      excerpt: s.metaDescription ?? s.excerpt,
      readingMinutes: s.readingMinutes,
      coverImageUrl: cover(s.coverImageKey, urlOf),
      tags: s.tags,
      publishedAt: s.publishedAt?.toISOString() ?? null,
    }
  }

  static publicPost(p: BlogPost, urlOf: UrlOf) {
    const coverImageUrl = cover(p.coverImageKey, urlOf)
    return {
      id: p.id,
      title: p.title,
      slug: p.slug,
      contentHtml: p.contentHtml,
      excerpt: p.excerpt,
      readingMinutes: p.readingMinutes,
      coverImageUrl,
      tags: [...p.tags],
      publishedAt: p.publishedAt?.toISOString() ?? null,
      updatedAt: p.updatedAt.toISOString(),
      seo: {
        title: p.metaTitle ?? p.title,
        description: p.metaDescription ?? p.excerpt,
        keywords: [...p.keywords],
        image: coverImageUrl,
      },
    }
  }

  static adminItem(s: BlogPostSummary, urlOf: UrlOf) {
    return {
      id: s.id,
      title: s.title,
      slug: s.slug,
      excerpt: s.excerpt,
      readingMinutes: s.readingMinutes,
      coverImageUrl: cover(s.coverImageKey, urlOf),
      tags: s.tags,
      status: s.status,
      publishedAt: s.publishedAt?.toISOString() ?? null,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    }
  }

  static adminPost(p: BlogPost, urlOf: UrlOf) {
    return {
      id: p.id,
      title: p.title,
      slug: p.slug,
      contentMarkdown: p.contentMarkdown,
      contentHtml: p.contentHtml,
      excerpt: p.excerpt,
      readingMinutes: p.readingMinutes,
      coverImageKey: p.coverImageKey,
      coverImageUrl: cover(p.coverImageKey, urlOf),
      tags: [...p.tags],
      keywords: [...p.keywords],
      metaTitle: p.metaTitle,
      metaDescription: p.metaDescription,
      status: p.status,
      publishedAt: p.publishedAt?.toISOString() ?? null,
      createdBy: p.createdBy,
      updatedBy: p.updatedBy,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    }
  }
}
