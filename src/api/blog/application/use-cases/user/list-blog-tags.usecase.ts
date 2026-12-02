import { IBlogPostRepository } from '@api/blog/domain'

import { IListBlogTags } from '../../interfaces'

export default class ListBlogTagsUseCase implements IListBlogTags {
  constructor(private readonly posts: IBlogPostRepository) {}

  execute(): Promise<{ tag: string; count: number }[]> {
    return this.posts.tagCounts(new Date())
  }
}
