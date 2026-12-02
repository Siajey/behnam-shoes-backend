import { BlogPost, BlogPostNotFoundError, IBlogPostRepository } from '@api/blog/domain'

import { IGetPublishedPost } from '../../interfaces'

export default class GetPublishedPostUseCase implements IGetPublishedPost {
  constructor(private readonly posts: IBlogPostRepository) {}

  async execute(slug: string): Promise<BlogPost> {
    const post = await this.posts.findPublishedBySlug(slug, new Date())
    if (!post) throw new BlogPostNotFoundError({ slug }) // drafts and scheduled posts look exactly like missing ones
    return post
  }
}
