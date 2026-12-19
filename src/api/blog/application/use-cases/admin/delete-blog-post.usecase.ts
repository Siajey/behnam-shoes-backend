import { BlogPostNotFoundError, IBlogPostRepository } from '@api/blog/domain'
import { ILogger } from '@common/logger'
import { discardFile, IFileStorage } from '@common/storage'

import { IDeleteBlogPost } from '../../interfaces'
import { IContentRenderer } from '../../ports'

export default class DeleteBlogPostUseCase implements IDeleteBlogPost {
  constructor(
    private readonly posts: IBlogPostRepository,
    private readonly renderer: IContentRenderer,
    private readonly storage: IFileStorage,
    private readonly logger: ILogger,
  ) {}

  async execute(postId: string, actorId: string): Promise<void> {
    const post = await this.posts.findById(postId)
    if (!post) throw new BlogPostNotFoundError({ postId })

    const keys = new Set(this.renderer.render(post.contentMarkdown).imageKeys)
    if (post.coverImageKey) keys.add(post.coverImageKey)

    await this.posts.delete(post.id)
    for (const key of keys)
      await discardFile(this.storage, this.logger, key, 'DeleteBlogPostUseCase')

    void this.logger.info('Blog post deleted', {
      module: 'DeleteBlogPostUseCase',
      operation: 'execute',
      event: 'blog.post.delete',
      userId: actorId,
      resourceId: post.id,
      data: { images: keys.size },
    })
  }
}
