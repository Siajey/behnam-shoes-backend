import {
  BlogPost,
  BlogPostNotFoundError,
  BlogSlugTakenError,
  IBlogPostRepository,
  InvalidBlogPostError,
  MAX_CONTENT_LENGTH,
} from '@api/blog/domain'
import { ILogger } from '@common/logger'
import { discardFile, IFileStorage } from '@common/storage'

import { BLOG_IMAGE_UPLOAD_POLICY } from '../../constants'
import { EditBlogPostCommand, IEditBlogPost } from '../../interfaces'
import { IContentRenderer, RenderedContent } from '../../ports'

export default class EditBlogPostUseCase implements IEditBlogPost {
  constructor(
    private readonly posts: IBlogPostRepository,
    private readonly renderer: IContentRenderer,
    private readonly storage: IFileStorage,
    private readonly logger: ILogger,
  ) {}

  async execute(command: EditBlogPostCommand, actorId: string): Promise<BlogPost> {
    const post = await this.posts.findById(command.postId)
    if (!post) throw new BlogPostNotFoundError({ postId: command.postId })

    const { postId: _id, ...changes } = command
    const previousCover = post.coverImageKey

    if (changes.slug !== undefined && changes.slug.trim().toLowerCase() !== post.slug) {
      if (await this.posts.slugExists(changes.slug.trim().toLowerCase(), post.id)) {
        throw new BlogSlugTakenError(changes.slug)
      }
    }

    let rendered: RenderedContent | null = null
    if (changes.contentMarkdown !== undefined) {
      if (changes.contentMarkdown.length > MAX_CONTENT_LENGTH)
        throw new InvalidBlogPostError('content')
      rendered = this.renderer.render(changes.contentMarkdown)
    }

    if (changes.coverImageKey && changes.coverImageKey.trim() !== previousCover) {
      await this.storage.verifyUploaded(BLOG_IMAGE_UPLOAD_POLICY, changes.coverImageKey.trim())
    }

    post.edit(changes, rendered, actorId)
    await this.posts.save(post)

    if (previousCover && previousCover !== post.coverImageKey) {
      await discardFile(this.storage, this.logger, previousCover, 'EditBlogPostUseCase')
    }

    void this.logger.info('Blog post edited', {
      module: 'EditBlogPostUseCase',
      operation: 'execute',
      event: 'blog.post.edit',
      userId: actorId,
      resourceId: post.id,
    })
    return post
  }
}
