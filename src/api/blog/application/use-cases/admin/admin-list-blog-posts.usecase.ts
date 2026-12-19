import { IBlogPostRepository, InvalidBlogPostError } from '@api/blog/domain'
import { decodeKeysetCursor, encodeKeysetCursor } from '@common/util'

import { AdminListBlogPostsCommand, IAdminListBlogPosts, PostPage } from '../../interfaces'

export default class AdminListBlogPostsUseCase implements IAdminListBlogPosts {
  constructor(private readonly posts: IBlogPostRepository) {}

  async execute(command: AdminListBlogPostsCommand): Promise<PostPage> {
    const cursor = command.nextCursor ? decodeKeysetCursor(command.nextCursor) : null
    if (command.nextCursor && !cursor) throw new InvalidBlogPostError('cursor')

    const rows = await this.posts.listForAdmin({
      status: command.status,
      tag: command.tag,
      q: command.q,
      nextCursor: cursor,
      limit: command.pageSize + 1,
    })

    const posts = rows.slice(0, command.pageSize)
    const last = posts[posts.length - 1]
    return {
      posts,
      nextCursor:
        rows.length > command.pageSize && last ? encodeKeysetCursor(last.updatedAt, last.id) : null,
    }
  }
}
