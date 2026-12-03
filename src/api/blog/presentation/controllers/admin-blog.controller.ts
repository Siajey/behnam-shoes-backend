import {Body, Controller, Delete, Get, HttpStatus, Inject, Param, Patch, Post, Query,} from '@nestjs/common'

import {
    IAdminGetBlogPost,
    IAdminListBlogPosts,
    ICreateBlogImageUpload,
    ICreateBlogPost,
    IDeleteBlogPost,
    IEditBlogPost,
    IPreviewBlogContent,
    IPublishBlogPost,
    IUnpublishBlogPost,
} from '@api/blog/application'
import {User} from '@api/users/domain'
import {SuccessResponse} from '@common/api'
import {AdminOnly, AdminWriteOnly, ReqUser} from '@common/decorator'
import {
    ADMIN_GET_BLOG_POST,
    ADMIN_LIST_BLOG_POSTS,
    CREATE_BLOG_IMAGE_UPLOAD,
    CREATE_BLOG_POST,
    DELETE_BLOG_POST,
    EDIT_BLOG_POST,
    FILE_STORAGE,
    PREVIEW_BLOG_CONTENT,
    PUBLISH_BLOG_POST,
    UNPUBLISH_BLOG_POST,
} from '@common/di'
import {ZodValidationPipe} from '@common/validations'
import {IFileStorage} from '@common/storage'

import {
    AdminListPostsQuery,
    AdminListPostsQuerySchema,
    CreateBlogImageUploadBody,
    CreateBlogImageUploadSchema,
    CreateBlogPostBody,
    CreateBlogPostSchema,
    EditBlogPostBody,
    EditBlogPostSchema,
    PostIdParamSchema,
    PreviewBlogContentBody,
    PreviewBlogContentSchema,
    PublishBlogPostBody,
    PublishBlogPostSchema,
} from '../dto'
import {BlogPresenter} from '../presenters'

const idPipe = new ZodValidationPipe(PostIdParamSchema)

@Controller('admin/blog')
export default class AdminBlogController {
    constructor(
        @Inject(ADMIN_LIST_BLOG_POSTS) private readonly listPosts: IAdminListBlogPosts,
        @Inject(ADMIN_GET_BLOG_POST) private readonly getPost: IAdminGetBlogPost,
        @Inject(CREATE_BLOG_POST) private readonly createPost: ICreateBlogPost,
        @Inject(EDIT_BLOG_POST) private readonly editPost: IEditBlogPost,
        @Inject(PUBLISH_BLOG_POST) private readonly publishPost: IPublishBlogPost,
        @Inject(UNPUBLISH_BLOG_POST) private readonly unpublishPost: IUnpublishBlogPost,
        @Inject(DELETE_BLOG_POST) private readonly deletePost: IDeleteBlogPost,
        @Inject(PREVIEW_BLOG_CONTENT) private readonly previewContent: IPreviewBlogContent,
        @Inject(CREATE_BLOG_IMAGE_UPLOAD) private readonly createUpload: ICreateBlogImageUpload,
        @Inject(FILE_STORAGE) private readonly storage: IFileStorage,
    ) {
    }

    private readonly urlOf = (key: string): string => this.storage.publicUrl(key)

    @Get('posts')
    @AdminOnly()
    async listController(@Query(new ZodValidationPipe(AdminListPostsQuerySchema)) query: AdminListPostsQuery) {
        const page = await this.listPosts.execute(query)
        return new SuccessResponse({
            messageObj: {message: 'common.blog.adminListSuccess'},
            code: 'BLOG_ADMIN_LIST_SUCCESS',
            path: '/admin/blog/posts',
            data: {items: page.posts.map((p) => BlogPresenter.adminItem(p, this.urlOf)), nextCursor: page.nextCursor},
        })
    }

    @Get('posts/:id')
    @AdminOnly()
    async getController(@Param('id', idPipe) id: string) {
        return new SuccessResponse({
            messageObj: {message: 'common.blog.adminGetSuccess'},
            code: 'BLOG_ADMIN_GET_SUCCESS',
            path: `/admin/blog/posts/${id}`,
            data: BlogPresenter.adminPost(await this.getPost.execute(id), this.urlOf),
        })
    }

    @Post('posts')
    @AdminWriteOnly()
    async createController(
        @Body(new ZodValidationPipe(CreateBlogPostSchema)) body: CreateBlogPostBody,
        @ReqUser() user: User,
    ) {
        const post = await this.createPost.execute(body, user.id)
        return new SuccessResponse({
            messageObj: {message: 'common.blog.createSuccess'},
            code: 'BLOG_CREATE_SUCCESS',
            path: '/admin/blog/posts',
            status: HttpStatus.CREATED,
            data: BlogPresenter.adminPost(post, this.urlOf),
        })
    }

    @Patch('posts/:id')
    @AdminWriteOnly()
    async editController(
        @Param('id', idPipe) id: string,
        @Body(new ZodValidationPipe(EditBlogPostSchema)) body: EditBlogPostBody,
        @ReqUser() user: User,
    ) {
        const post = await this.editPost.execute({postId: id, ...body}, user.id)
        return new SuccessResponse({
            messageObj: {message: 'common.blog.editSuccess'},
            code: 'BLOG_EDIT_SUCCESS',
            path: `/admin/blog/posts/${id}`,
            data: BlogPresenter.adminPost(post, this.urlOf),
        })
    }

    @Post('posts/:id/publish')
    @AdminWriteOnly()
    async publishController(
        @Param('id', idPipe) id: string,
        @Body(new ZodValidationPipe(PublishBlogPostSchema)) body: PublishBlogPostBody,
        @ReqUser() user: User,
    ) {
        const post = await this.publishPost.execute({postId: id, publishedAt: body.publishedAt}, user.id)
        return new SuccessResponse({
            messageObj: {message: 'common.blog.publishSuccess'},
            code: 'BLOG_PUBLISH_SUCCESS',
            path: `/admin/blog/posts/${id}/publish`,
            data: BlogPresenter.adminPost(post, this.urlOf),
        })
    }

    @Post('posts/:id/unpublish')
    @AdminWriteOnly()
    async unpublishController(@Param('id', idPipe) id: string, @ReqUser() user: User) {
        const post = await this.unpublishPost.execute(id, user.id)
        return new SuccessResponse({
            messageObj: {message: 'common.blog.unpublishSuccess'},
            code: 'BLOG_UNPUBLISH_SUCCESS',
            path: `/admin/blog/posts/${id}/unpublish`,
            data: BlogPresenter.adminPost(post, this.urlOf),
        })
    }

    @Delete('posts/:id')
    @AdminWriteOnly()
    async deleteController(@Param('id', idPipe) id: string, @ReqUser() user: User) {
        await this.deletePost.execute(id, user.id)
        return new SuccessResponse({
            messageObj: {message: 'common.blog.deleteSuccess'},
            code: 'BLOG_DELETE_SUCCESS',
            path: `/admin/blog/posts/${id}`,
            data: null,
        })
    }

    @Post('preview')
    @AdminWriteOnly()
    async previewController(
        @Body(new ZodValidationPipe(PreviewBlogContentSchema)) body: PreviewBlogContentBody,
    ) {
        return new SuccessResponse({
            messageObj: {message: 'common.blog.previewSuccess'},
            code: 'BLOG_PREVIEW_SUCCESS',
            path: '/admin/blog/preview',
            data: this.previewContent.execute(body.contentMarkdown),
        })
    }

    @Post('images/upload-url')
    @AdminWriteOnly()
    async uploadUrlController(
        @Body(new ZodValidationPipe(CreateBlogImageUploadSchema)) body: CreateBlogImageUploadBody,
    ) {
        const target = await this.createUpload.execute(body)
        return new SuccessResponse({
            messageObj: {message: 'common.blog.uploadUrlSuccess'},
            code: 'BLOG_UPLOAD_URL_SUCCESS',
            path: '/admin/blog/images/upload-url',
            data: {
                key: target.key,
                method: target.method,
                fields: target.fields,
                uploadUrl: target.url,
                headers: target.headers,
                expiresInSeconds: target.expiresInSeconds,
                publicUrl: target.publicUrl,
            },
        })
    }
}
