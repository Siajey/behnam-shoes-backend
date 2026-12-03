import { BlogPost, BlogPostNotFoundError, IBlogPostRepository } from '@api/blog/domain'
import { ILogger } from '@common/logger'

import { IUnpublishBlogPost } from '../../interfaces'

export default class UnpublishBlogPostUseCase implements IUnpublishBlogPost {
  constructor(
    private readonly posts: IBlogPostRepository,
    private readonly logger: ILogger,
  ) {}

  async execute(postId: string, actorId: string): Promise<BlogPost> {
    const post = await this.posts.findById(postId)
    if (!post) throw new BlogPostNotFoundError({ postId })

    post.unpublish(actorId)
    await this.posts.save(post)

    void this.logger.info('Blog post unpublished', {
      module: 'UnpublishBlogPostUseCase',
      operation: 'execute',
      event: 'blog.post.unpublish',
      userId: actorId,
      resourceId: post.id,
    })
    return post
  }
}
