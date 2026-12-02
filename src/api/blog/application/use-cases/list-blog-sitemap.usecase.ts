import { IBlogPostRepository } from '@api/blog/domain'

import { IListBlogSitemap } from '../../interfaces'

export default class ListBlogSitemapUseCase implements IListBlogSitemap {
  constructor(private readonly posts: IBlogPostRepository) {}

  execute(): Promise<{ slug: string; updatedAt: Date }[]> {
    return this.posts.publishedSlugs(new Date(), 5000)
  }
}
