import {Controller, Delete, Get, Header, Inject, Param, Post, Put, UseGuards} from '@nestjs/common'
import {Throttle} from '@nestjs/throttler'

import {IGetMyStoryState, ILikeStory, IListActiveStories, IUnlikeStory, IViewStory} from '@api/stories/application'
import {CSRFGuard, JwtSessionGuard} from '@api/session/presentation'
import {User} from '@api/users/domain'
import {SuccessResponse} from '@common/api'
import {ReqUser} from '@common/decorator'
import {FILE_STORAGE, GET_MY_STORY_STATE, LIKE_STORY, LIST_ACTIVE_STORIES, UNLIKE_STORY, VIEW_STORY} from '@common/di'
import {ZodValidationPipe} from '@common/validations'
import {IFileStorage} from '@common/storage'

import {StoryIdParamSchema} from '../dto'
import {StoryPresenter} from '../presenters'

const idPipe = new ZodValidationPipe(StoryIdParamSchema)
@Controller('stories')
@Throttle({default: {ttl: 60000, limit: process.env.NODE_ENV === 'production' ? 120 : 10000}})
export default class StoriesController {
    constructor(
        @Inject(LIST_ACTIVE_STORIES) private readonly listStories: IListActiveStories,
        @Inject(GET_MY_STORY_STATE) private readonly getMyState: IGetMyStoryState,
        @Inject(VIEW_STORY) private readonly viewStory: IViewStory,
        @Inject(LIKE_STORY) private readonly likeStory: ILikeStory,
        @Inject(UNLIKE_STORY) private readonly unlikeStory: IUnlikeStory,
        @Inject(FILE_STORAGE) private readonly storage: IFileStorage,
    ) {
    }

    @Get()
    @Header('Cache-Control', 'public, max-age=0, s-maxage=30, stale-while-revalidate=60')
    async listController() {
        const stories = await this.listStories.execute()
        return new SuccessResponse({
            messageObj: {message: 'common.story.listSuccess'}, code: 'STORY_LIST_SUCCESS', path: '/stories',
            data: {stories: stories.map(s => StoryPresenter.publicItem(s, this.urlOf))}
        })
    }

    @Get('me')
    @UseGuards(JwtSessionGuard)
    async meController(@ReqUser() user: User) {
        return new SuccessResponse({
            messageObj: {message: 'common.story.stateSuccess'},
            code: 'STORY_STATE_SUCCESS',
            path: '/stories/me',
            data: await this.getMyState.execute(user.id)
        })
    }

    @Post(':id/view')
    @UseGuards(CSRFGuard, JwtSessionGuard)
    async viewController(@Param('id', idPipe) id: string, @ReqUser() user: User) {
        await this.viewStory.execute(id, user.id)
        return new SuccessResponse({
            messageObj: {message: 'common.story.viewSuccess'},
            code: 'STORY_VIEW_SUCCESS',
            path: `/stories/${id}/view`,
            data: {storyId: id, seen: true}
        })
    }

    @Put(':id/like')
    @UseGuards(CSRFGuard, JwtSessionGuard)
    async likeController(@Param('id', idPipe) id: string, @ReqUser() user: User) {
        await this.likeStory.execute(id, user.id)
        return new SuccessResponse({
            messageObj: {message: 'common.story.likeSuccess'},
            code: 'STORY_LIKE_SUCCESS',
            path: `/stories/${id}/like`,
            data: {storyId: id, liked: true}
        })
    }

    @Delete(':id/like')
    @UseGuards(CSRFGuard, JwtSessionGuard)
    async unlikeController(@Param('id', idPipe) id: string, @ReqUser() user: User) {
        await this.unlikeStory.execute(id, user.id)
        return new SuccessResponse({
            messageObj: {message: 'common.story.unlikeSuccess'},
            code: 'STORY_UNLIKE_SUCCESS',
            path: `/stories/${id}/like`,
            data: {storyId: id, liked: false}
        })
    }

    private readonly urlOf = (key: string): string => this.storage.publicUrl(key)
}
