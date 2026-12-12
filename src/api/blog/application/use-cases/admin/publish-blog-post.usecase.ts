import { BlogPost, BlogPostNotFoundError, IBlogPostRepository } from '@api/blog/domain'
import { ILogger } from '@common/logger'

import { IPublishBlogPost } from '../../interfaces'

export default class PublishBlogPostUseCase implements IPublishBlogPost {
  constructor(
    private readonly posts: IBlogPostRepository,
    private readonly logger: ILogger,
  ) {}

  async execute(
    command: { postId: string; publishedAt?: Date },
    actorId: string,
  ): Promise<BlogPost> {
    const post = await this.posts.findById(command.postId)
    if (!post) throw new BlogPostNotFoundError({ postId: command.postId })

    const now = new Date()
    post.publish(command.publishedAt ?? now, actorId, now)
    await this.posts.save(post)

    void this.logger.info('Blog post published', {
      module: 'PublishBlogPostUseCase',
      operation: 'execute',
      event: 'blog.post.publish',
      userId: actorId,
      resourceId: post.id,
      data: { publishedAt: post.publishedAt?.toISOString() },
    })
    return post
  }
}
