import {afterEach, beforeAll, describe, expect, it} from '@jest/globals'

import {IListActiveStories, ILikeStory, IViewStory} from '@api/stories/application'
import {UserRole} from '@api/users/domain'
import {LIKE_STORY, LIST_ACTIVE_STORIES, VIEW_STORY} from '@common/di'

import {TestContext, testContextE2e} from '../test-context.e2e'
import {
    Api,
    UserSession,
    anonymousApi,
    apiWithoutCsrf,
    createUserSession,
    expectError,
    expectOk,
    expectValidationError,
    randomId,
    sleep,
    withNowPlus,
} from '../../util/test.util'
import {cdnUrl} from '../../util/fake-file-storage'
import {DAY, HOUR, PUBLIC_CACHE, adminStory, iso, myState, publicStories, storyTracker, uploadStoryImage} from './stories-test.util'

describe('Stories: what shoppers see and do (e2e)', () => {
    let ctx: TestContext
    let admin: Api
    let anonymous: Api
    let stories: ReturnType<typeof storyTracker>
    let listActive: IListActiveStories
    let viewStory: IViewStory
    let likeStory: ILikeStory

    beforeAll(async () => {
        ctx = await testContextE2e()
        admin = (await createUserSession(ctx, UserRole.ADMIN)).api
        anonymous = anonymousApi(ctx.app)
        stories = storyTracker(admin)
        listActive = ctx.app.get<IListActiveStories>(LIST_ACTIVE_STORIES, {strict: false})
        viewStory = ctx.app.get<IViewStory>(VIEW_STORY, {strict: false})
        likeStory = ctx.app.get<ILikeStory>(LIKE_STORY, {strict: false})
    })

    afterEach(async () => {
        await stories.cleanup()
    })

    const ids = (items: {id: string}[]) => items.map((i) => i.id)
    const scheduled = {startsAt: iso(2 * HOUR), expiresAt: iso(5 * HOUR)}
    const expired = {startsAt: iso(-3 * DAY), expiresAt: iso(-2 * DAY)}

    describe('GET /stories', () => {
        it('is an empty list when there are no stories', async () => {
            const res = await anonymous.get('/stories')

            expectOk(res, 200, 'STORY_LIST_SUCCESS')
            expect(res.json().data).toEqual({stories: []})
        })

        it('returns exactly the public shape: URL and dates, no storage key, counts or admin fields', async () => {
            const {story, image} = await stories.create({
                title: 'Sale', caption: 'Half price', ctaLabel: 'Shop', ctaHref: '/products?tag=newest',
                startsAt: iso(-HOUR), expiresAt: iso(HOUR), position: 3,
            })

            const items = await publicStories(anonymous)

            expect(items).toEqual([
                {
                    id: story.id, title: 'Sale', caption: 'Half price', imageUrl: cdnUrl(image.key),
                    ctaLabel: 'Shop', ctaHref: '/products?tag=newest', startsAt: story.startsAt, expiresAt: story.expiresAt,
                },
            ])
        })

        it('shows only stories that are visible now: active ones, not hidden, scheduled or expired', async () => {
            const live = await stories.create({title: 'live'})
            await stories.create({title: 'hidden', isActive: false})
            await stories.create({title: 'scheduled', ...scheduled})
            await stories.create({title: 'expired', ...expired})

            expect(ids(await publicStories(anonymous))).toEqual([live.story.id])
        })

        it('shows a story that started in the past and ends in the future', async () => {
            const {story} = await stories.create({startsAt: iso(-5 * HOUR), expiresAt: iso(5 * HOUR)})

            expect(ids(await publicStories(anonymous))).toEqual([story.id])
        })

        it('orders by position (lowest first), then the most recently started, then id', async () => {
            const late = await stories.create({title: 'p2', position: 2, startsAt: iso(-HOUR)})
            const olderFirst = await stories.create({title: 'p0 older', position: 0, startsAt: iso(-3 * HOUR), expiresAt: iso(DAY)})
            const newerFirst = await stories.create({title: 'p0 newer', position: 0, startsAt: iso(-30 * 60_000), expiresAt: iso(DAY)})
            const middle = await stories.create({title: 'p1', position: 1})

            expect(ids(await publicStories(anonymous))).toEqual([newerFirst, olderFirst, middle, late].map((x) => x.story.id))
        })

        it('returns at most 50 stories, dropping the last ones in display order', async () => {
            const image = await uploadStoryImage(admin)
            const created: any[] = []
            for (let i = 0; i < 51; i++) created.push(await stories.createWithKey(image.key, {startsAt: iso(-(i + 1) * 60_000), expiresAt: iso(DAY)}))

            const items = await publicStories(anonymous)

            expect(items).toHaveLength(50)
            expect(ids(items)).not.toContain(created[50].id) // the one that started longest ago
            expect(items[0].id).toBe(created[0].id)
        })

        it('reflects admin changes at once at the origin (hide, edit, delete)', async () => {
            const {story} = await stories.create({title: 'before'})
            await admin.patch(`/admin/stories/${story.id}`, {title: 'after'})
            expect((await publicStories(anonymous))[0].title).toBe('after')

            await admin.patch(`/admin/stories/${story.id}`, {isActive: false})
            expect(await publicStories(anonymous)).toEqual([])

            await admin.patch(`/admin/stories/${story.id}`, {isActive: true})
            await admin.delete(`/admin/stories/${story.id}`)
            expect(await publicStories(anonymous)).toEqual([])
        })

        describe('caching and safety for a shared cache', () => {
            it('may be cached by a CDN for 30 seconds', async () => {
                const res = await anonymous.get('/stories')

                expect(res.headers['cache-control']).toBe(PUBLIC_CACHE)
            })

            it('is the same for everyone: no cookies, same body for a signed-in user', async () => {
                await stories.create()
                const user = await createUserSession(ctx)

                const visitor = await anonymous.get('/stories')
                const signedIn = await user.api.get('/stories')

                expect(visitor.headers['set-cookie']).toBeUndefined()
                expect(signedIn.headers['set-cookie']).toBeUndefined()
                expect(signedIn.headers['cache-control']).toBe(PUBLIC_CACHE)
                expect(signedIn.json().data).toEqual(visitor.json().data)
            })

            it('does not become personal after a user views or likes', async () => {
                const {story} = await stories.create()
                const user = await createUserSession(ctx)
                await user.api.post(`/stories/${story.id}/view`)
                await user.api.put(`/stories/${story.id}/like`)

                const items = await publicStories(user.api)

                expect(JSON.stringify(items)).not.toMatch(/seen|liked|views|likes/i)
            })
        })

        describe('time passing (the use cases are called under a moved clock)', () => {
            it('stops showing a default story after 24 hours', async () => {
                const {story} = await stories.create()

                const inTime = await withNowPlus(DAY - 60_000, () => listActive.execute())
                const late = await withNowPlus(DAY + 60_000, () => listActive.execute())

                expect(ids(inTime)).toContain(story.id)
                expect(ids(late)).not.toContain(story.id)
            })

            it('starts showing a scheduled story at its start time and stops at its end', async () => {
                const {story} = await stories.create(scheduled)

                expect(ids(await withNowPlus(HOUR, () => listActive.execute()))).not.toContain(story.id)
                expect(ids(await withNowPlus(3 * HOUR, () => listActive.execute()))).toContain(story.id)
                expect(ids(await withNowPlus(6 * HOUR, () => listActive.execute()))).not.toContain(story.id)
            })

            it('does not let anyone view or like a story after it expired, while the data stays', async () => {
                const {story} = await stories.create()
                const viewer = await createUserSession(ctx)
                await viewer.api.post(`/stories/${story.id}/view`)

                await expect(withNowPlus(DAY + 60_000, () => viewStory.execute(story.id, viewer.userId))).rejects.toMatchObject({code: 'STORY_NOT_FOUND', status: 404})
                await expect(withNowPlus(DAY + 60_000, () => likeStory.execute(story.id, viewer.userId))).rejects.toMatchObject({code: 'STORY_NOT_FOUND'})
                expect((await adminStory(admin, story.id)).views).toBe(1)
            })
        })
    })

    describe('GET /stories/me', () => {
        it('is empty for a user who did nothing', async () => {
            await stories.create()
            const user = await createUserSession(ctx)

            expect(await myState(user.api)).toEqual({seenIds: [], likedIds: []})
        })

        it('lists the stories the user saw and liked, separately from other users', async () => {
            const [a, b, c] = [await stories.create(), await stories.create(), await stories.create()]
            const [user, other] = [await createUserSession(ctx), await createUserSession(ctx)]
            await user.api.post(`/stories/${a.story.id}/view`)
            await user.api.post(`/stories/${b.story.id}/view`)
            await user.api.put(`/stories/${b.story.id}/like`)
            await other.api.post(`/stories/${c.story.id}/view`)
            await other.api.put(`/stories/${c.story.id}/like`)

            const mine = await myState(user.api)

            expect([...mine.seenIds].sort()).toEqual([a.story.id, b.story.id].sort())
            expect(mine.likedIds).toEqual([b.story.id])
            expect(await myState(other.api)).toEqual({seenIds: [c.story.id], likedIds: [c.story.id]})
        })

        it('only covers stories that are visible now', async () => {
            const keep = await stories.create()
            const gone = await stories.create()
            const user = await createUserSession(ctx)
            for (const s of [keep, gone]) {
                await user.api.post(`/stories/${s.story.id}/view`)
                await user.api.put(`/stories/${s.story.id}/like`)
            }

            await admin.patch(`/admin/stories/${gone.story.id}`, {isActive: false})

            expect(await myState(user.api)).toEqual({seenIds: [keep.story.id], likedIds: [keep.story.id]})
        })

        it('needs a session but no CSRF header, and is not cacheable by a shared cache', async () => {
            const user = await createUserSession(ctx)

            expect([401, 403]).toContain((await anonymous.get('/stories/me')).statusCode)
            const res = await apiWithoutCsrf(ctx.app, user.session).get('/stories/me')
            expectOk(res, 200, 'STORY_STATE_SUCCESS')
            expect(res.headers['cache-control']).not.toBe(PUBLIC_CACHE)
        })
    })

    describe('POST /stories/:id/view', () => {
        it('marks the story as seen', async () => {
            const {story} = await stories.create()
            const user = await createUserSession(ctx)

            const res = await user.api.post(`/stories/${story.id}/view`)

            expectOk(res, 200, 'STORY_VIEW_SUCCESS')
            expect(res.json().data).toEqual({storyId: story.id, seen: true})
            expect((await myState(user.api)).seenIds).toEqual([story.id])
            expect((await adminStory(admin, story.id)).views).toBe(1)
        })

        it('counts a user once, however often the story is opened', async () => {
            const {story} = await stories.create()
            const user = await createUserSession(ctx)

            for (let i = 0; i < 3; i++) expect((await user.api.post(`/stories/${story.id}/view`)).statusCode).toBe(200)

            expect((await adminStory(admin, story.id)).views).toBe(1)
        })

        it('counts each user, and handles parallel views of the same user', async () => {
            const {story} = await stories.create()
            const [one, two] = [await createUserSession(ctx), await createUserSession(ctx)]

            await Promise.all([one.api.post(`/stories/${story.id}/view`), one.api.post(`/stories/${story.id}/view`), two.api.post(`/stories/${story.id}/view`)])

            expect((await adminStory(admin, story.id)).views).toBe(2)
        })

        it.each([
            ['an unknown story', async () => randomId()],
            ['a hidden story', async () => (await stories.create({isActive: false})).story.id],
            ['a scheduled story', async () => (await stories.create(scheduled)).story.id],
            ['an expired story', async () => (await stories.create(expired)).story.id],
        ])('answers 404 STORY_NOT_FOUND for %s and records nothing', async (_label, arrange) => {
            const id = await arrange()
            const user = await createUserSession(ctx)

            expectError(await user.api.post(`/stories/${id}/view`), 404, 'STORY_NOT_FOUND')

            expect((await myState(user.api)).seenIds).toEqual([])
        })

        it('needs a session and the CSRF header, and rejects a malformed id', async () => {
            const {story} = await stories.create()
            const user = await createUserSession(ctx)

            expect([401, 403]).toContain((await anonymous.post(`/stories/${story.id}/view`)).statusCode)
            expect([401, 403]).toContain((await apiWithoutCsrf(ctx.app, user.session).post(`/stories/${story.id}/view`)).statusCode)
            expectValidationError(await user.api.post('/stories/not-a-uuid/view'))
            expect((await adminStory(admin, story.id)).views).toBe(0)
        })
    })

    describe('PUT and DELETE /stories/:id/like', () => {
        it('likes and unlikes, and shows it in the user state and the admin counts', async () => {
            const {story} = await stories.create()
            const user = await createUserSession(ctx)

            const liked = await user.api.put(`/stories/${story.id}/like`)
            expectOk(liked, 200, 'STORY_LIKE_SUCCESS')
            expect(liked.json().data).toEqual({storyId: story.id, liked: true})
            expect((await myState(user.api)).likedIds).toEqual([story.id])
            expect((await adminStory(admin, story.id)).likes).toBe(1)

            const unliked = await user.api.delete(`/stories/${story.id}/like`)
            expectOk(unliked, 200, 'STORY_UNLIKE_SUCCESS')
            expect(unliked.json().data).toEqual({storyId: story.id, liked: false})
            expect((await myState(user.api)).likedIds).toEqual([])
            expect((await adminStory(admin, story.id)).likes).toBe(0)
        })

        it('is idempotent both ways, also in parallel', async () => {
            const {story} = await stories.create()
            const user = await createUserSession(ctx)

            await Promise.all([user.api.put(`/stories/${story.id}/like`), user.api.put(`/stories/${story.id}/like`)])
            expect((await adminStory(admin, story.id)).likes).toBe(1)

            expect((await user.api.delete(`/stories/${story.id}/like`)).statusCode).toBe(200)
            expect((await user.api.delete(`/stories/${story.id}/like`)).statusCode).toBe(200) // already removed: still fine
            expect((await adminStory(admin, story.id)).likes).toBe(0)
        })

        it('does not require having viewed the story, and does not count as a view', async () => {
            const {story} = await stories.create()
            const user = await createUserSession(ctx)

            await user.api.put(`/stories/${story.id}/like`)

            expect(await myState(user.api)).toEqual({seenIds: [], likedIds: [story.id]})
            expect(await adminStory(admin, story.id)).toMatchObject({views: 0, likes: 1})
        })

        it('counts each user separately', async () => {
            const {story} = await stories.create()
            const users = [await createUserSession(ctx), await createUserSession(ctx), await createUserSession(ctx)]
            for (const user of users) await user.api.put(`/stories/${story.id}/like`)
            await users[0].api.delete(`/stories/${story.id}/like`)

            expect((await adminStory(admin, story.id)).likes).toBe(2)
        })

        it.each([
            ['an unknown story', async () => randomId()],
            ['a hidden story', async () => (await stories.create({isActive: false})).story.id],
            ['a scheduled story', async () => (await stories.create(scheduled)).story.id],
            ['an expired story', async () => (await stories.create(expired)).story.id],
        ])('refuses to like %s with 404 STORY_NOT_FOUND', async (_label, arrange) => {
            const id = await arrange()
            const user = await createUserSession(ctx)

            expectError(await user.api.put(`/stories/${id}/like`), 404, 'STORY_NOT_FOUND')
        })

        it('lets a user take back a like after the story was hidden, and the count follows', async () => {
            const {story} = await stories.create()
            const user = await createUserSession(ctx)
            await user.api.put(`/stories/${story.id}/like`)
            await admin.patch(`/admin/stories/${story.id}`, {isActive: false})

            expect((await user.api.delete(`/stories/${story.id}/like`)).statusCode).toBe(200)

            expect((await adminStory(admin, story.id)).likes).toBe(0)
        })

        it('answers 200 when unliking an unknown story (there is nothing to remove)', async () => {
            const user = await createUserSession(ctx)

            expect((await user.api.delete(`/stories/${randomId()}/like`)).statusCode).toBe(200)
        })

        it('needs a session and the CSRF header, and rejects a malformed id', async () => {
            const {story} = await stories.create()
            const user = await createUserSession(ctx)
            const noCsrf = apiWithoutCsrf(ctx.app, user.session)

            for (const api of [anonymous, noCsrf]) {
                expect([401, 403]).toContain((await api.put(`/stories/${story.id}/like`)).statusCode)
                expect([401, 403]).toContain((await api.delete(`/stories/${story.id}/like`)).statusCode)
            }
            expectValidationError(await user.api.put('/stories/not-a-uuid/like'))
            expectValidationError(await user.api.delete('/stories/not-a-uuid/like'))
            expect((await adminStory(admin, story.id)).likes).toBe(0)
        })
    })

    describe('guests', () => {
        it('can see the stories but cannot view or like them', async () => {
            const {story} = await stories.create()

            expect(ids(await publicStories(anonymous))).toEqual([story.id])
            expect([401, 403]).toContain((await anonymous.post(`/stories/${story.id}/view`)).statusCode)
            expect([401, 403]).toContain((await anonymous.put(`/stories/${story.id}/like`)).statusCode)
            expect(await adminStory(admin, story.id)).toMatchObject({views: 0, likes: 0})
        })

        it('is not tracked: a logged-out request after logout is rejected too', async () => {
            const {story} = await stories.create()
            const session: UserSession = await createUserSession(ctx)
            expect((await session.api.post('/auth/logout')).statusCode).toBe(200)

            expect([401, 403]).toContain((await session.api.post(`/stories/${story.id}/view`)).statusCode)
            await sleep(1)
            expect((await adminStory(admin, story.id)).views).toBe(0)
        })
    })
})
