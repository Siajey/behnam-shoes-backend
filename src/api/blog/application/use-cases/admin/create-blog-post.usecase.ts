import {
  BlogPost,
  BlogSlugTakenError,
  IBlogPostRepository,
  InvalidBlogPostError,
  isValidSlug,
  MAX_CONTENT_LENGTH,
  slugify,
} from '@api/blog/domain'
import { ILogger } from '@common/logger'
import { IFileStorage } from '@common/storage'

import { BLOG_IMAGE_UPLOAD_POLICY } from '../../constants'
import { uniqueSlug } from '../../helpers'
import { CreateBlogPostCommand, ICreateBlogPost } from '../../interfaces'
import { IContentRenderer } from '../../ports'

export default class CreateBlogPostUseCase implements ICreateBlogPost {
  constructor(
    private readonly posts: IBlogPostRepository,
    private readonly renderer: IContentRenderer,
    private readonly storage: IFileStorage,
    private readonly logger: ILogger,
  ) {}

  async execute(command: CreateBlogPostCommand, actorId: string): Promise<BlogPost> {
    const markdown = command.contentMarkdown ?? ''
    if (markdown.length > MAX_CONTENT_LENGTH) throw new InvalidBlogPostError('content')

    const slug = await this.resolveSlug(command)
    if (command.coverImageKey) {
      await this.storage.verifyUploaded(BLOG_IMAGE_UPLOAD_POLICY, command.coverImageKey.trim())
    }

    const post = BlogPost.create(
      { ...command, slug, contentMarkdown: markdown, createdBy: actorId },
      this.renderer.render(markdown),
    )
    await this.posts.save(post)

    void this.logger.info('Blog post created', {
      module: 'CreateBlogPostUseCase',
      operation: 'execute',
      event: 'blog.post.create',
      userId: actorId,
      resourceId: post.id,
    })
    return post
  }

  private async resolveSlug(command: CreateBlogPostCommand): Promise<string> {
    const exists = (slug: string) => this.posts.slugExists(slug)

    if (command.slug?.trim()) {
      const slug = command.slug.trim().toLowerCase()
      if (!isValidSlug(slug)) throw new InvalidBlogPostError('slug')
      if (await exists(slug)) throw new BlogSlugTakenError(slug)
      return slug
    }

    const base = slugify(command.title)
    if (!base) throw new InvalidBlogPostError('slug')
    return uniqueSlug(base, exists)
  }
}
