import { BlogPost, BlogPostStatus, BlogPostSummary } from '@api/blog/domain'
import { UploadTarget } from '@common/storage'

export interface PostPage {
  posts: BlogPostSummary[]
  nextCursor: string | null
}

// ---- readers ----
export interface ListPublishedPostsCommand {
  tag?: string
  q?: string
  cursor?: string
  pageSize: number
}

export interface IListPublishedPosts {
  execute(command: ListPublishedPostsCommand): Promise<PostPage>
}
export interface IGetPublishedPost {
  execute(slug: string): Promise<BlogPost>
}
export interface IListBlogTags {
  execute(): Promise<{ tag: string; count: number }[]>
}
export interface IListBlogSitemap {
  execute(): Promise<{ slug: string; updatedAt: Date }[]>
}

// ---- admin ----
export interface CreateBlogPostCommand {
  title: string
  slug?: string
  contentMarkdown?: string
  coverImageKey?: string | null
  tags?: string[]
  keywords?: string[]
  metaTitle?: string | null
  metaDescription?: string | null
}

export interface EditBlogPostCommand {
  postId: string
  title?: string
  slug?: string
  contentMarkdown?: string
  coverImageKey?: string | null
  tags?: string[]
  keywords?: string[]
  metaTitle?: string | null
  metaDescription?: string | null
}

export interface AdminListBlogPostsCommand {
  status?: BlogPostStatus
  tag?: string
  q?: string
  cursor?: string
  pageSize: number
}

export interface ICreateBlogPost {
  execute(command: CreateBlogPostCommand, actorId: string): Promise<BlogPost>
}
export interface IEditBlogPost {
  execute(command: EditBlogPostCommand, actorId: string): Promise<BlogPost>
}
export interface IPublishBlogPost {
  execute(command: { postId: string; publishedAt?: Date }, actorId: string): Promise<BlogPost>
}
export interface IUnpublishBlogPost {
  execute(postId: string, actorId: string): Promise<BlogPost>
}
export interface IDeleteBlogPost {
  execute(postId: string, actorId: string): Promise<void>
}
export interface IAdminListBlogPosts {
  execute(command: AdminListBlogPostsCommand): Promise<PostPage>
}
export interface IAdminGetBlogPost {
  execute(postId: string): Promise<BlogPost>
}
export interface IPreviewBlogContent {
  execute(markdown: string): { html: string }
}
export interface ICreateBlogImageUpload {
  execute(command: { contentType: string; sizeBytes: number }): Promise<UploadTarget>
}
