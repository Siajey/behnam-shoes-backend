import {Body, Controller, Delete, Get, HttpStatus, Inject, Param, Patch, Post, Query} from '@nestjs/common'

import {
    IAdminGetStory,
    IAdminListStories,
    ICreateStory,
    ICreateStoryImageUpload,
    IDeleteStory,
    IEditStory,
    IListStoryViewers
} from '@api/stories/application'
import {User} from '@api/users/domain'
import {SuccessResponse} from '@common/api'
import {AdminOnly, AdminWriteOnly, ReqUser} from '@common/decorator'
import {
    ADMIN_GET_STORY,
    ADMIN_LIST_STORIES,
    CREATE_STORY,
    CREATE_STORY_IMAGE_UPLOAD,
    DELETE_STORY,
    EDIT_STORY,
    FILE_STORAGE,
    LIST_STORY_VIEWERS
} from '@common/di'
import {ZodValidationPipe} from '@common/validations'
import {IFileStorage} from '@common/storage'
import {
    AdminListStoriesQuery,
    AdminListStoriesQuerySchema,
    CreateStoryBody,
    CreateStoryImageUploadBody,
    CreateStoryImageUploadSchema,
    CreateStorySchema,
    EditStoryBody,
    EditStorySchema,
    ListStoryViewersQuery,
    ListStoryViewersQuerySchema,
    StoryIdParamSchema
} from '../dto'
import {StoryPresenter} from '../presenters'

const idPipe = new ZodValidationPipe(StoryIdParamSchema)
@Controller('admin/stories')
export default class AdminStoriesController {
    constructor(
        @Inject(ADMIN_LIST_STORIES) private readonly listStories: IAdminListStories, @Inject(ADMIN_GET_STORY) private readonly getStory: IAdminGetStory,
        @Inject(LIST_STORY_VIEWERS) private readonly listViewers: IListStoryViewers, @Inject(CREATE_STORY_IMAGE_UPLOAD) private readonly createUpload: ICreateStoryImageUpload,
        @Inject(CREATE_STORY) private readonly createStory: ICreateStory, @Inject(EDIT_STORY) private readonly editStory: IEditStory,
        @Inject(DELETE_STORY) private readonly deleteStory: IDeleteStory, @Inject(FILE_STORAGE) private readonly storage: IFileStorage,
    ) {
    }

    @Get() @AdminOnly()
    async listController(@Query(new ZodValidationPipe(AdminListStoriesQuerySchema)) query: AdminListStoriesQuery) {
        const page = await this.listStories.execute(query);
        const now = new Date()
        return new SuccessResponse({
            messageObj: {message: 'common.story.adminListSuccess'},
            code: 'STORY_ADMIN_LIST_SUCCESS',
            path: '/admin/stories',
            data: {
                items: page.items.map(i => StoryPresenter.adminItem(i.story, i.counts, this.urlOf, now)),
                nextCursor: page.nextCursor
            }
        })
    }

    @Post('images/upload-url') @AdminWriteOnly()
    async uploadUrlController(@Body(new ZodValidationPipe(CreateStoryImageUploadSchema)) body: CreateStoryImageUploadBody) {
        const target = await this.createUpload.execute(body)
        return new SuccessResponse({
            messageObj: {message: 'common.story.uploadUrlSuccess'},
            code: 'STORY_UPLOAD_URL_SUCCESS',
            path: '/admin/stories/images/upload-url',
            data: {
                key: target.key,
                method: target.method,
                fields: target.fields,
                uploadUrl: target.url,
                headers: target.headers,
                expiresInSeconds: target.expiresInSeconds,
                publicUrl: target.publicUrl
            }
        })
    }

    @Get(':id') @AdminOnly()
    async getController(@Param('id', idPipe) id: string) {
        const {story, counts} = await this.getStory.execute(id)
        return new SuccessResponse({
            messageObj: {message: 'common.story.adminGetSuccess'},
            code: 'STORY_ADMIN_GET_SUCCESS',
            path: `/admin/stories/${id}`,
            data: StoryPresenter.adminItem(story, counts, this.urlOf)
        })
    }

    @Get(':id/viewers') @AdminOnly()
    async viewersController(@Param('id', idPipe) id: string, @Query(new ZodValidationPipe(ListStoryViewersQuerySchema)) query: ListStoryViewersQuery) {
        const page = await this.listViewers.execute({storyId: id, ...query})
        return new SuccessResponse({
            messageObj: {message: 'common.story.viewersSuccess'},
            code: 'STORY_VIEWERS_SUCCESS',
            path: `/admin/stories/${id}/viewers`,
            data: {items: page.viewers.map(StoryPresenter.viewer), nextCursor: page.nextCursor}
        })
    }

    @Post() @AdminWriteOnly()
    async createController(@Body(new ZodValidationPipe(CreateStorySchema)) body: CreateStoryBody, @ReqUser() user: User) {
        const story = await this.createStory.execute(body, user.id)
        return new SuccessResponse({
            messageObj: {message: 'common.story.createSuccess'},
            code: 'STORY_CREATE_SUCCESS',
            path: '/admin/stories',
            status: HttpStatus.CREATED,
            data: StoryPresenter.adminItem(story, {views: 0, likes: 0}, this.urlOf)
        })
    }

    @Patch(':id') @AdminWriteOnly()
    async editController(@Param('id', idPipe) id: string, @Body(new ZodValidationPipe(EditStorySchema)) body: EditStoryBody, @ReqUser() user: User) {
        await this.editStory.execute({storyId: id, ...body}, user.id);
        const {story, counts} = await this.getStory.execute(id)
        return new SuccessResponse({
            messageObj: {message: 'common.story.editSuccess'},
            code: 'STORY_EDIT_SUCCESS',
            path: `/admin/stories/${id}`,
            data: StoryPresenter.adminItem(story, counts, this.urlOf)
        })
    }

    @Delete(':id') @AdminWriteOnly()
    async deleteController(@Param('id', idPipe) id: string, @ReqUser() user: User) {
        await this.deleteStory.execute(id, user.id)
        return new SuccessResponse({
            messageObj: {message: 'common.story.deleteSuccess'},
            code: 'STORY_DELETE_SUCCESS',
            path: `/admin/stories/${id}`,
            data: null
        })
    }

    private readonly urlOf = (key: string): string => this.storage.publicUrl(key)
}
