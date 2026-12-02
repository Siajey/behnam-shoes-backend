import { IBlogPostRepository, InvalidBlogPostError } from '@api/blog/domain'
import { decodeKeysetCursor, encodeKeysetCursor } from '@common/pagination'

import { IListPublishedPosts, ListPublishedPostsCommand, PostPage } from '../../interfaces'

export default class ListPublishedPostsUseCase implements IListPublishedPosts {
  constructor(private readonly posts: IBlogPostRepository) {}

  async execute(command: ListPublishedPostsCommand): Promise<PostPage> {
    const cursor = command.cursor ? decodeKeysetCursor(command.cursor) : null
    if (command.cursor && !cursor) throw new InvalidBlogPostError('cursor')

    const rows = await this.posts.listPublished({
      now: new Date(),
      tag: command.tag,
      q: command.q,
      cursor,
      limit: command.pageSize + 1,
    })

    const posts = rows.slice(0, command.pageSize)
    const last = posts[posts.length - 1]
    return {
      posts,
      nextCursor:
        rows.length > command.pageSize && last?.publishedAt ? encodeKeysetCursor(last.publishedAt, last.id) : null,
    }
  }
}
