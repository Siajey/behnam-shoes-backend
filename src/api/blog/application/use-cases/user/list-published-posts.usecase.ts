import { IBlogPostRepository, InvalidBlogPostError } from '@api/blog/domain'
import { decodeKeysetCursor, encodeKeysetCursor } from '@common/util'

import { IListPublishedPosts, ListPublishedPostsCommand, PostPage } from '../../interfaces'

export default class ListPublishedPostsUseCase implements IListPublishedPosts {
  constructor(private readonly posts: IBlogPostRepository) {}

  async execute(command: ListPublishedPostsCommand): Promise<PostPage> {
    const nextCursor = command.nextCursor ? decodeKeysetCursor(command.nextCursor) : null
    if (command.nextCursor && !nextCursor) throw new InvalidBlogPostError('nextCursor')

    const rows = await this.posts.listPublished({
      now: new Date(),
      tag: command.tag,
      q: command.q,
      nextCursor: nextCursor,
      limit: command.pageSize + 1,
    })

    const posts = rows.slice(0, command.pageSize)
    const last = posts[posts.length - 1]
    return {
      posts,
      nextCursor:
        rows.length > command.pageSize && last?.publishedAt
          ? encodeKeysetCursor(last.publishedAt, last.id)
          : null,
    }
  }
}
