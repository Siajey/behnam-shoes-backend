import {
  ADMIN_GET_BLOG_POST,
  ADMIN_LIST_BLOG_POSTS,
  BLOG_CONTENT_RENDERER,
  BLOG_POST_REPOSITORY,
  CREATE_BLOG_IMAGE_UPLOAD,
  CREATE_BLOG_POST,
  createProvider,
  DELETE_BLOG_POST,
  EDIT_BLOG_POST,
  FILE_STORAGE,
  GET_PUBLISHED_POST,
  LIST_BLOG_SITEMAP,
  LIST_BLOG_TAGS,
  LIST_PUBLISHED_POSTS,
  PREVIEW_BLOG_CONTENT,
  PUBLISH_BLOG_POST,
  UNPUBLISH_BLOG_POST,
} from '@common/di'

import {
  AdminGetBlogPostUseCase,
  AdminListBlogPostsUseCase,
  CreateBlogImageUploadUseCase,
  CreateBlogPostUseCase,
  DeleteBlogPostUseCase,
  EditBlogPostUseCase,
  GetPublishedPostUseCase,
  ListBlogSitemapUseCase,
  ListBlogTagsUseCase,
  ListPublishedPostsUseCase,
  PreviewBlogContentUseCase,
  PublishBlogPostUseCase,
  UnpublishBlogPostUseCase,
} from '@api/blog/application'

export const BlogUseCaseProviders = [
  createProvider<ListPublishedPostsUseCase>(LIST_PUBLISHED_POSTS, ListPublishedPostsUseCase, [
    BLOG_POST_REPOSITORY,
  ]),
  createProvider<GetPublishedPostUseCase>(GET_PUBLISHED_POST, GetPublishedPostUseCase, [
    BLOG_POST_REPOSITORY,
  ]),
  createProvider<ListBlogTagsUseCase>(LIST_BLOG_TAGS, ListBlogTagsUseCase, [BLOG_POST_REPOSITORY]),
  createProvider<ListBlogSitemapUseCase>(LIST_BLOG_SITEMAP, ListBlogSitemapUseCase, [
    BLOG_POST_REPOSITORY,
  ]),

  createProvider<CreateBlogPostUseCase>(CREATE_BLOG_POST, CreateBlogPostUseCase, [
    BLOG_POST_REPOSITORY,
    BLOG_CONTENT_RENDERER,
    FILE_STORAGE,
  ]),
  createProvider<EditBlogPostUseCase>(EDIT_BLOG_POST, EditBlogPostUseCase, [
    BLOG_POST_REPOSITORY,
    BLOG_CONTENT_RENDERER,
    FILE_STORAGE,
  ]),
  createProvider<PublishBlogPostUseCase>(PUBLISH_BLOG_POST, PublishBlogPostUseCase, [
    BLOG_POST_REPOSITORY,
  ]),
  createProvider<UnpublishBlogPostUseCase>(UNPUBLISH_BLOG_POST, UnpublishBlogPostUseCase, [
    BLOG_POST_REPOSITORY,
  ]),
  createProvider<DeleteBlogPostUseCase>(DELETE_BLOG_POST, DeleteBlogPostUseCase, [
    BLOG_POST_REPOSITORY,
    BLOG_CONTENT_RENDERER,
    FILE_STORAGE,
  ]),
  createProvider<AdminListBlogPostsUseCase>(ADMIN_LIST_BLOG_POSTS, AdminListBlogPostsUseCase, [
    BLOG_POST_REPOSITORY,
  ]),
  createProvider<AdminGetBlogPostUseCase>(ADMIN_GET_BLOG_POST, AdminGetBlogPostUseCase, [
    BLOG_POST_REPOSITORY,
  ]),
  createProvider<PreviewBlogContentUseCase>(PREVIEW_BLOG_CONTENT, PreviewBlogContentUseCase, [
    BLOG_CONTENT_RENDERER,
  ]),
  createProvider<CreateBlogImageUploadUseCase>(
    CREATE_BLOG_IMAGE_UPLOAD,
    CreateBlogImageUploadUseCase,
    [FILE_STORAGE],
  ),
]
