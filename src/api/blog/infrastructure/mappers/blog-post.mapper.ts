import { BlogPost } from '@api/blog/domain'

import { blogPosts } from '../models'

export class BlogPostMapper {
  static toDomain(row: typeof blogPosts.$inferSelect): BlogPost {
    return BlogPost.restore({ ...row })
  }

  static toPersistence(p: BlogPost): typeof blogPosts.$inferInsert {
    return {
      id: p.id,
      title: p.title,
      slug: p.slug,
      contentMarkdown: p.contentMarkdown,
      contentHtml: p.contentHtml,
      excerpt: p.excerpt,
      readingMinutes: p.readingMinutes,
      coverImageKey: p.coverImageKey,
      tags: [...p.tags],
      keywords: [...p.keywords],
      metaTitle: p.metaTitle,
      metaDescription: p.metaDescription,
      status: p.status,
      publishedAt: p.publishedAt,
      createdBy: p.createdBy,
      updatedBy: p.updatedBy,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    }
  }
}
