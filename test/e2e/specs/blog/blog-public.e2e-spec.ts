import {afterEach, beforeAll, describe, expect, it} from '@jest/globals'

import {IGetPublishedPost, IListBlogSitemap, IListBlogTags, IListPublishedPosts} from '@api/blog/application'
import {UserRole} from '@api/users/domain'
import {GET_PUBLISHED_POST, LIST_BLOG_SITEMAP, LIST_BLOG_TAGS, LIST_PUBLISHED_POSTS} from '@common/di'

import {TestContext, testContextE2e} from '../test-context.e2e'
import {
    Api,
    anonymousApi,
    createUserSession,
    expectError,
    expectOk,
    expectValidationError,
    qs,
    sleep,
    walkPages,
    withNowPlus,
} from '../../util/test.util'
import {cdnUrl} from '../../util/fake-file-storage'
import {
    CACHE_60,
    CACHE_SITEMAP,
    DAY,
    FA_GUIDE,
    FA_GUIDE_SLUG,
    HOUR,
    blogTracker,
    isSharedCacheable,
    iso,
    publicPosts,
    publishOk,
    uploadBlogImage,
    words,
} from './blog-test.util'

describe('Blog: what readers see (e2e)', () => {
    let ctx: TestContext
    let admin: Api
    let anonymous: Api
    let posts: ReturnType<typeof blogTracker>
    let listPosts: IListPublishedPosts
    let getPost: IGetPublishedPost
    let listTags: IListBlogTags
    let listSitemap: IListBlogSitemap

    beforeAll(async () => {
        ctx = await testContextE2e()
        admin = (await createUserSession(ctx, UserRole.ADMIN)).api
        anonymous = anonymousApi(ctx.app)
        posts = blogTracker(admin)
        const get = <T>(token: symbol) => ctx.app.get<T>(token, {strict: false})
        listPosts = get(LIST_PUBLISHED_POSTS)
        getPost = get(GET_PUBLISHED_POST)
        listTags = get(LIST_BLOG_TAGS)
        listSitemap = get(LIST_BLOG_SITEMAP)
    })

    afterEach(async () => {
        await posts.cleanup()
    })

    const ids = (items: {id: string}[]) => items.map((i) => i.id)

    describe('GET /blog/posts', () => {
        it('is empty when nothing is published', async () => {
            await posts.create() // a draft does not count

            const res = await anonymous.get('/blog/posts')

            expectOk(res, 200, 'BLOG_LIST_SUCCESS')
            expect(res.json().data).toEqual({items: [], nextCursor: null})
        })

        it('returns cards with exactly the public fields (no content, no admin fields)', async () => {
            const cover = await uploadBlogImage(admin)
            const post = await posts.published({
                title: 'Card post', contentMarkdown: 'Short body text.', coverImageKey: cover.key, tags: ['a', 'b'], keywords: ['hidden-keyword'],
            }, iso(-DAY))

            const [card] = (await publicPosts(anonymous)).items

            expect(card).toEqual({
                id: post.id, title: 'Card post', slug: post.slug, excerpt: 'Short body text.', readingMinutes: 1, coverImageUrl: cdnUrl(cover.key),
                tags: ['a', 'b'], publishedAt: post.publishedAt,
            })
        })

        it('uses the meta description as the card excerpt when there is one', async () => {
            await posts.published({contentMarkdown: 'Body excerpt.', metaDescription: 'Meta for cards'})

            expect((await publicPosts(anonymous)).items[0].excerpt).toBe('Meta for cards')
        })

        it('shows only published posts whose date has passed (not drafts, not scheduled ones)', async () => {
            const live = await posts.published({title: 'live'})
            await posts.create({title: 'draft'})
            const scheduled = await posts.create({title: 'scheduled'})
            await publishOk(admin, scheduled.id, iso(2 * HOUR))

            expect(ids((await publicPosts(anonymous)).items)).toEqual([live.id])
        })

        it('orders by publish date, newest first, and ties by id', async () => {
            const [oldest, middle, newest] = [await posts.published({title: 'a'}, iso(-3 * HOUR)), await posts.published({title: 'b'}, iso(-2 * HOUR)), await posts.published({title: 'c'}, iso(-HOUR))]
            const same = iso(-30 * 60_000)
            const tied = [await posts.published({title: 't1'}, same), await posts.published({title: 't2'}, same), await posts.published({title: 't3'}, same)]

            const order = ids((await publicPosts(anonymous)).items)

            expect(order.slice(3)).toEqual([newest.id, middle.id, oldest.id])
            expect(order.slice(0, 3)).toEqual(ids(tied).sort().reverse()) // same date: id descending
        })

        it('uses a default page size of 12 and walks pages without gaps or duplicates, also for posts with the same date', async () => {
            const same = iso(-HOUR)
            for (let i = 0; i < 13; i++) await posts.published({}, i < 7 ? same : iso(-(i + 2) * HOUR))

            const first = await publicPosts(anonymous)
            expect(first.items).toHaveLength(12)
            expect(first.nextCursor).toEqual(expect.any(String))

            const full = ids((await publicPosts(anonymous, '?pageSize=50')).items)
            const pages = await walkPages(anonymous, '/blog/posts', {pageSize: 3}, 20)
            const walked = pages.flatMap((p) => p.items.map((i: any) => i.id))
            expect(walked).toEqual(full)
            expect(new Set(walked).size).toBe(13)
            expect(pages[pages.length - 1].nextCursor).toBeNull()
        })

        it('filters by tag (exact, case sensitive) and by search text in title or excerpt', async () => {
            const a = await posts.published({title: 'Leather care', tags: ['care', 'Shoes'], contentMarkdown: 'Polish your boots.'})
            const b = await posts.published({title: 'Boot guide', tags: ['guide'], contentMarkdown: 'Choosing leather boots.'})
            const c = await posts.published({title: '100% cotton', tags: ['shoes'], contentMarkdown: 'Nothing here.'})

            expect(ids((await publicPosts(anonymous, '?tag=care')).items)).toEqual([a.id])
            expect(ids((await publicPosts(anonymous, '?tag=Shoes')).items)).toEqual([a.id])
            expect(ids((await publicPosts(anonymous, '?tag=shoes')).items)).toEqual([c.id])
            expect(ids((await publicPosts(anonymous, '?q=LEATHER')).items).sort()).toEqual([a.id, b.id].sort())
            expect(ids((await publicPosts(anonymous, '?q=leather&tag=guide')).items)).toEqual([b.id])
            expect(ids((await publicPosts(anonymous, `?${qs({q: '100%'}).slice(1)}`)).items)).toEqual([c.id])
            expect((await publicPosts(anonymous, `?${qs({q: '%%'}).slice(1)}`)).items).toEqual([])
        })

        it('searches the title and the excerpt only, not the whole text', async () => {
            await posts.published({title: 'Long post', contentMarkdown: `${words(80)} uniquelatetoken`})

            expect((await publicPosts(anonymous, '?q=uniquelatetoken')).items).toEqual([])
        })

        it.each([
            ['pageSize=0', '?pageSize=0'],
            ['pageSize=51', '?pageSize=51'],
            ['pageSize=abc', '?pageSize=abc'],
            ['a tag over 30 characters', `?tag=${'t'.repeat(31)}`],
            ['a search text over 100 characters', `?q=${'q'.repeat(101)}`],
            ['a cursor over 200 characters', `?nextCursor=${'x'.repeat(201)}`],
        ])('rejects %s', async (_label, query) => {
            expectValidationError(await anonymous.get(`/blog/posts${query}`))
        })

        it('answers 400 BLOG_POST_INVALID for a cursor that cannot be decoded', async () => {
            expectError(await anonymous.get(`/blog/posts?nextCursor=${Buffer.from('x|y').toString('base64url')}`), 400, 'BLOG_POST_INVALID')
        })

        it('follows admin changes at once at the origin (edit, unpublish, delete)', async () => {
            const post = await posts.published({title: 'before'})
            await admin.patch(`/admin/blog/posts/${post.id}`, {title: 'after'})
            expect((await publicPosts(anonymous)).items[0].title).toBe('after')

            await admin.post(`/admin/blog/posts/${post.id}/unpublish`)
            expect((await publicPosts(anonymous)).items).toEqual([])
        })
    })

    describe('GET /blog/posts/:slug', () => {
        it('returns the page of one post: html, dates and seo, without internal fields', async () => {
            const cover = await uploadBlogImage(admin)
            const post = await posts.published({
                title: 'The post', contentMarkdown: '# Hello\n\nBody **text**.', coverImageKey: cover.key, tags: ['t1'], keywords: ['k1', 'k2'],
                metaTitle: 'SEO title', metaDescription: 'SEO description',
            })

            const res = await anonymous.get(`/blog/posts/${post.slug}`)

            expectOk(res, 200, 'BLOG_GET_SUCCESS')
            expect(res.json().data).toEqual({
                id: post.id, title: 'The post', slug: post.slug,
                contentHtml: expect.stringContaining('<h1>Hello</h1>'),
                excerpt: 'Hello Body text.', readingMinutes: 1, coverImageUrl: cdnUrl(cover.key), tags: ['t1'],
                publishedAt: post.publishedAt, updatedAt: expect.any(String),
                seo: {title: 'SEO title', description: 'SEO description', keywords: ['k1', 'k2'], image: cdnUrl(cover.key)},
            })
            for (const key of ['contentMarkdown', 'coverImageKey', 'createdBy', 'updatedBy', 'status', 'metaTitle']) expect(res.json().data).not.toHaveProperty(key)
        })

        it('falls back to the title and the excerpt for the seo fields, and has no image without a cover', async () => {
            const post = await posts.published({title: 'Plain', contentMarkdown: 'Plain body.'})

            expect((await anonymous.get(`/blog/posts/${post.slug}`)).json().data.seo).toEqual({title: 'Plain', description: 'Plain body.', keywords: [], image: null})
        })

        it('finds a post with a Persian slug (URL encoded)', async () => {
            const post = await posts.published({title: FA_GUIDE})
            expect(post.slug).toBe(FA_GUIDE_SLUG)

            const res = await anonymous.get(`/blog/posts/${encodeURIComponent(FA_GUIDE_SLUG)}`)

            expect(res.statusCode).toBe(200)
            expect(res.json().data.title).toBe(FA_GUIDE)
        })

        it('answers 404 for drafts, scheduled posts, unpublished posts and unknown slugs alike', async () => {
            const draft = await posts.create({title: 'draft'})
            const scheduled = await posts.create({title: 'scheduled'})
            await publishOk(admin, scheduled.id, iso(2 * HOUR))
            const gone = await posts.published({title: 'gone'})
            await admin.post(`/admin/blog/posts/${gone.id}/unpublish`)

            for (const slug of [draft.slug, scheduled.slug, gone.slug, 'no-such-post']) {
                expectError(await anonymous.get(`/blog/posts/${slug}`), 404, 'BLOG_POST_NOT_FOUND')
            }
        })

        it('is case sensitive and rejects a slug over 120 characters', async () => {
            const post = await posts.published({title: 'Exact case'})

            expectError(await anonymous.get(`/blog/posts/${post.slug.toUpperCase()}`), 404, 'BLOG_POST_NOT_FOUND')
            expectError(await anonymous.get(`/blog/posts/${'a'.repeat(121)}`),414,'FST_ERR_MAX_PARAM_LENGTH')
        })

        it('shows an edit and a changed slug at once, and the old slug stops working', async () => {
            const post = await posts.published({title: 'Moving', slug: 'old-address'})

            await admin.patch(`/admin/blog/posts/${post.id}`, {slug: 'new-address', title: 'Moved'})

            expectError(await anonymous.get('/blog/posts/old-address'), 404, 'BLOG_POST_NOT_FOUND')
            expect((await anonymous.get('/blog/posts/new-address')).json().data.title).toBe('Moved')
        })
    })

    describe('GET /blog/tags', () => {
        it('counts tags of visible posts, most used first, then alphabetical', async () => {
            await posts.published({tags: ['shoes', 'care']})
            await posts.published({tags: ['shoes', 'guide']})
            await posts.published({tags: ['shoes', 'care', 'zeta']})

            const res = await anonymous.get('/blog/tags')

            expectOk(res, 200, 'BLOG_TAGS_SUCCESS')
            expect(res.json().data.tags).toEqual([
                {tag: 'shoes', count: 3},
                {tag: 'care', count: 2},
                {tag: 'guide', count: 1},
                {tag: 'zeta', count: 1},
            ])
        })

        it('ignores drafts, scheduled posts and unpublished posts, and follows changes', async () => {
            await posts.create({tags: ['draft-only']})
            const scheduled = await posts.create({tags: ['soon']})
            await publishOk(admin, scheduled.id, iso(2 * HOUR))
            const live = await posts.published({tags: ['live']})
            expect((await anonymous.get('/blog/tags')).json().data.tags).toEqual([{tag: 'live', count: 1}])

            await admin.post(`/admin/blog/posts/${live.id}/unpublish`)

            expect((await anonymous.get('/blog/tags')).json().data.tags).toEqual([])
        })

        it('is empty without posts', async () => {
            expect((await anonymous.get('/blog/tags')).json().data).toEqual({tags: []})
        })
    })

    describe('GET /blog/sitemap', () => {
        it('lists the slugs of visible posts, newest first, with their last change', async () => {
            const [older, newer] = [await posts.published({title: 'older'}, iso(-3 * HOUR)), await posts.published({title: 'newer'}, iso(-HOUR))]
            await posts.create({title: 'a draft'})

            const res = await anonymous.get('/blog/sitemap')

            expectOk(res, 200, 'BLOG_SITEMAP_SUCCESS')
            expect(res.json().data.items).toEqual([
                {slug: newer.slug, updatedAt: expect.any(String)},
                {slug: older.slug, updatedAt: expect.any(String)},
            ])
        })

        it('shows a later change in updatedAt', async () => {
            const post = await posts.published({title: 'changes'})
            const before = (await anonymous.get('/blog/sitemap')).json().data.items[0].updatedAt
            await sleep(10)

            await admin.patch(`/admin/blog/posts/${post.id}`, {title: 'changed'})

            expect(new Date((await anonymous.get('/blog/sitemap')).json().data.items[0].updatedAt).getTime()).toBeGreaterThan(new Date(before).getTime())
        })
    })

    describe('scheduled posts appear when their time has come (the use cases are called under a moved clock)', () => {
        it('shows a post from its publish date on, in the list, the page, the tags and the sitemap', async () => {
            const post = await posts.create({title: 'On a schedule', tags: ['timed']})
            await publishOk(admin, post.id, iso(2 * HOUR))

            const at = async (ms: number) => withNowPlus(ms, async () => ({
                list: ids((await listPosts.execute({pageSize: 50})).posts),
                page: await getPost.execute(post.slug).then(() => true, () => false),
                tags: (await listTags.execute()).map((t) => t.tag),
                sitemap: (await listSitemap.execute()).map((e) => e.slug),
            }))

            const early = await at(HOUR)
            const later = await at(3 * HOUR)

            expect(early).toEqual({list: [], page: false, tags: [], sitemap: []})
            expect(later).toEqual({list: [post.id], page: true, tags: ['timed'], sitemap: [post.slug]})
        })
    })

    describe('caching and safety for a shared cache', () => {
        it('may be cached by a CDN: 60 seconds for the reads, 5 minutes for the sitemap', async () => {
            const post = await posts.published({title: 'Cacheable'})

            expect((await anonymous.get('/blog/posts')).headers['cache-control']).toBe(CACHE_60)
            expect((await anonymous.get(`/blog/posts/${post.slug}`)).headers['cache-control']).toBe(CACHE_60)
            expect((await anonymous.get('/blog/tags')).headers['cache-control']).toBe(CACHE_60)
            expect((await anonymous.get('/blog/sitemap')).headers['cache-control']).toBe(CACHE_SITEMAP)
        })

        it('is the same for everyone: no cookies, same body for a signed-in user', async () => {
            const post = await posts.published({title: 'For all'})
            const user = await createUserSession(ctx)

            for (const url of ['/blog/posts', `/blog/posts/${post.slug}`, '/blog/tags', '/blog/sitemap']) {
                const visitor = await anonymous.get(url)
                const signedIn = await user.api.get(url)

                expect(visitor.headers['set-cookie']).toBeUndefined()
                expect(signedIn.headers['set-cookie']).toBeUndefined()
                expect(signedIn.json().data).toEqual(visitor.json().data)
            }
        })

        it('is not cacheable by shared caches for a post that is not visible (publishing must show up at once)', async () => {
            const draft = await posts.create({title: 'not yet'})

            const res = await anonymous.get(`/blog/posts/${draft.slug}`)

            expect(res.statusCode).toBe(404)
            expect(isSharedCacheable(res.headers['cache-control'])).toBe(false)
        })

        it('is not cacheable for invalid requests either', async () => {
            const res = await anonymous.get('/blog/posts?pageSize=0')

            expect(res.statusCode).toBe(400)
            expect(isSharedCacheable(res.headers['cache-control'])).toBe(false)
        })

        it('needs no session: every public route answers a guest', async () => {
            for (const url of ['/blog/posts', '/blog/tags', '/blog/sitemap']) expect((await anonymous.get(url)).statusCode).toBe(200)
        })
    })
})
