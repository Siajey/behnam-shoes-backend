import {Controller, Get, Header, Inject, Param, Query} from '@nestjs/common'
import {Throttle} from '@nestjs/throttler'

import {IGetPublishedPost, IListBlogSitemap, IListBlogTags, IListPublishedPosts,} from '@api/blog/application'
import {SuccessResponse} from '@common/api'
import {FILE_STORAGE, GET_PUBLISHED_POST, LIST_BLOG_SITEMAP, LIST_BLOG_TAGS, LIST_PUBLISHED_POSTS,} from '@common/di'
import {ZodValidationPipe} from '@common/validations'
import {IFileStorage} from '@common/storage'

import {ListPostsQuery, ListPostsQuerySchema, PostSlugParamSchema} from '../dto'
import {BlogPresenter} from '../presenters'

const CACHE_60 = 'public, max-age=0, s-maxage=60, stale-while-revalidate=120'

@Controller('blog')
@Throttle({default: {ttl: 60_000, limit: process.env.NODE_ENV === 'production' ? 120 : 10_000}})
export default class BlogController {
    constructor(
        @Inject(LIST_PUBLISHED_POSTS) private readonly listPosts: IListPublishedPosts,
        @Inject(GET_PUBLISHED_POST) private readonly getPost: IGetPublishedPost,
        @Inject(LIST_BLOG_TAGS) private readonly listTags: IListBlogTags,
        @Inject(LIST_BLOG_SITEMAP) private readonly listSitemap: IListBlogSitemap,
        @Inject(FILE_STORAGE) private readonly storage: IFileStorage,
    ) {
    }

    private readonly urlOf = (key: string): string => this.storage.publicUrl(key)

    @Get('posts')
    async listController(@Query(new ZodValidationPipe(ListPostsQuerySchema)) query: ListPostsQuery) {
        const page = await this.listPosts.execute(query)
        return new SuccessResponse({
            messageObj: {message: 'common.blog.listSuccess'},
            code: 'BLOG_LIST_SUCCESS',
            path: '/blog/posts',
            data: {items: page.posts.map((p) => BlogPresenter.card(p, this.urlOf)), nextCursor: page.nextCursor},
            headers: {
                'Cache-Control': CACHE_60
            }
        })
    }

    @Get('posts/:slug')
    async getController(@Param('slug', new ZodValidationPipe(PostSlugParamSchema)) slug: string) {
        const post = await this.getPost.execute(slug)
        return new SuccessResponse({
            messageObj: {message: 'common.blog.getSuccess'},
            code: 'BLOG_GET_SUCCESS',
            path: `/blog/posts/${slug}`,
            data: BlogPresenter.publicPost(post, this.urlOf),
            headers: {
                'Cache-Control': CACHE_60
            }
        })
    }

    @Get('tags')
    async tagsController() {
        return new SuccessResponse({
            messageObj: {message: 'common.blog.tagsSuccess'},
            code: 'BLOG_TAGS_SUCCESS',
            path: '/blog/tags',
            data: {tags: await this.listTags.execute()},
            headers: {
                'Cache-Control': CACHE_60
            }
        })
    }

    @Get('sitemap')
    async sitemapController() {
        const entries = await this.listSitemap.execute()
        return new SuccessResponse({
            messageObj: {message: 'common.blog.sitemapSuccess'},
            code: 'BLOG_SITEMAP_SUCCESS',
            path: '/blog/sitemap',
            data: {items: entries.map((e) => ({slug: e.slug, updatedAt: e.updatedAt.toISOString()}))},
            headers: {
                'Cache-Control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=600'
            }
        })
    }
}
