import { BlogPost, BlogPostNotFoundError, IBlogPostRepository } from '@api/blog/domain'

import { IAdminGetBlogPost } from '../../interfaces'

export default class AdminGetBlogPostUseCase implements IAdminGetBlogPost {
  constructor(private readonly posts: IBlogPostRepository) {}

  async execute(postId: string): Promise<BlogPost> {
    const post = await this.posts.findById(postId)
    if (!post) throw new BlogPostNotFoundError({ postId })
    return post
  }
}
