import {afterEach, beforeAll, describe, expect, it} from '@jest/globals'

import {UserRole} from '@api/users/domain'

import {TestContext, testContextE2e} from '../test-context.e2e'
import {
    AR_NAME,
    Api,
    FA_NAME,
    UserSession,
    anonymousApi,
    apiWithoutCsrf,
    createUserSession,
    expectError,
    expectOk,
    expectValidationError,
    omit,
    qs,
    randomId,
    sleep,
    walkPages,
} from '../../util/test.util'
import {cdnUrl, fakeFileStorage} from '../../util/fake-file-storage'
import {
    DAY,
    HOUR,
    MB,
    UPLOAD_URL,
    adminStory,
    iso,
    postStory,
    publicStories,
    storyBody,
    storyTracker,
    uploadStoryImage,
} from './stories-test.util'

describe('Admin stories (e2e)', () => {
    let ctx: TestContext
    let adminSession: UserSession
    let admin: Api
    let anonymous: Api
    let stories: ReturnType<typeof storyTracker>
    const exists = (key: string) => fakeFileStorage.objects.has(key)
    const edit = (id: string, body: Record<string, unknown>) => admin.patch(`/admin/stories/${id}`, body)

    beforeAll(async () => {
        ctx = await testContextE2e()
        adminSession = await createUserSession(ctx, UserRole.ADMIN)
        admin = adminSession.api
        anonymous = anonymousApi(ctx.app)
        stories = storyTracker(admin)
    })

    afterEach(async () => {
        fakeFileStorage.failDeletes = null
        await stories.cleanup()
    })

    describe('POST /admin/stories/images/upload-url', () => {
        it('returns a presigned target in the stories folder', async () => {
            const res = await admin.post(UPLOAD_URL, {contentType: 'image/png', sizeBytes: 5000})

            expectOk(res, 200, 'STORY_UPLOAD_URL_SUCCESS')
            const data = res.json().data
            expect(data).toEqual({
                key: expect.stringMatching(/^stories\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.png$/),
                method: 'POST',
                fields: {},
                uploadUrl: expect.stringContaining(data.key),
                headers: {'Content-Type': 'image/png', 'Cache-Control': expect.any(String)},
                expiresInSeconds: expect.any(Number),
                publicUrl: cdnUrl(data.key),
            })
        })

        it.each([['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp']])('accepts %s (.%s) and sizes up to 5 MB', async (contentType, ext) => {
            const res = await admin.post(UPLOAD_URL, {contentType, sizeBytes: 5 * MB})

            expect(res.statusCode).toBe(200)
            expect(res.json().data.key.endsWith(`.${ext}`)).toBe(true)
        })

        it.each([
            ['an unsupported type', {contentType: 'image/gif', sizeBytes: 10}],
            ['a video type', {contentType: 'video/mp4', sizeBytes: 10}],
            ['a missing type', {sizeBytes: 10}],
            ['a missing size', {contentType: 'image/png'}],
            ['a zero size', {contentType: 'image/png', sizeBytes: 0}],
            ['a size over 5 MB', {contentType: 'image/png', sizeBytes: 5 * MB + 1}],
            ['a fractional size', {contentType: 'image/png', sizeBytes: 1.5}],
            ['an empty body', {}],
        ])('rejects %s', async (_label, body) => {
            expectValidationError(await admin.post(UPLOAD_URL, body))
        })

        it('does not create the object (only the browser upload does) and never reuses a key', async () => {
            const keys = new Set<string>()
            for (let i = 0; i < 4; i++) keys.add((await admin.post(UPLOAD_URL, {contentType: 'image/png', sizeBytes: 10})).json().data.key)

            expect(keys.size).toBe(4)
            keys.forEach((k) => expect(exists(k)).toBe(false))
        })
    })

    describe('POST /admin/stories', () => {
        it('creates a story that is live now for 24 hours, with the admin shape', async () => {
            const image = await uploadStoryImage(admin)
            const before = Date.now()

            const res = await postStory(admin, {imageKey: image.key})
            const after = Date.now()

            expectOk(res, 201, 'STORY_CREATE_SUCCESS')
            const story = res.json().data
            await admin.delete(`/admin/stories/${story.id}`)
            expect(story).toEqual({
                id: expect.any(String),
                title: null,
                caption: null,
                imageUrl: image.publicUrl,
                ctaLabel: null,
                ctaHref: null,
                startsAt: expect.any(String),
                expiresAt: expect.any(String),
                imageKey: image.key,
                status: 'active',
                isActive: true,
                position: 0,
                views: 0,
                likes: 0,
                createdBy: adminSession.userId,
                createdAt: expect.any(String),
                updatedAt: expect.any(String),
            })
            const start = new Date(story.startsAt).getTime()
            expect(start).toBeGreaterThanOrEqual(before - 1000)
            expect(start).toBeLessThanOrEqual(after + 1000)
            expect(new Date(story.expiresAt).getTime() - start).toBe(DAY)
        })

        it('stores every field and converts dates to UTC ISO strings', async () => {
            const {story} = await stories.create({
                title: 'Sale', caption: 'Up to 50% off', ctaLabel: 'Shop', ctaHref: '/products?tag=newest',
                startsAt: '2030-01-01T00:00:00+03:30', expiresAt: '2030-01-02T12:00:00Z', position: 7, isActive: true,
            })

            expect(story).toMatchObject({
                title: 'Sale', caption: 'Up to 50% off', ctaLabel: 'Shop', ctaHref: '/products?tag=newest',
                startsAt: '2029-12-31T20:30:00.000Z', expiresAt: '2030-01-02T12:00:00.000Z', position: 7, status: 'scheduled',
            })
        })

        it('defaults the end to 24 hours after a given start', async () => {
            const {story} = await stories.create({startsAt: '2030-03-01T08:00:00Z'})

            expect(story.expiresAt).toBe('2030-03-02T08:00:00.000Z')
        })

        it.each([
            ['active', {}],
            ['scheduled', {startsAt: iso(2 * HOUR), expiresAt: iso(5 * HOUR)}],
            ['expired', {startsAt: iso(-3 * DAY), expiresAt: iso(-2 * DAY)}],
            ['hidden', {isActive: false}],
            ['hidden', {isActive: false, startsAt: iso(2 * HOUR), expiresAt: iso(5 * HOUR)}], // hidden beats scheduled
        ])('reports the status %s', async (status, body) => {
            expect((await stories.create(body)).story.status).toBe(status)
        })

        it('accepts a schedule of exactly 30 days and rejects anything longer', async () => {
            const image = await uploadStoryImage(admin)

            const exact = await postStory(admin, storyBody(image.key, {startsAt: '2030-01-01T00:00:00Z', expiresAt: '2030-01-31T00:00:00Z'}))
            expect(exact.statusCode).toBe(201)
            await admin.delete(`/admin/stories/${exact.json().data.id}`)

            const image2 = await uploadStoryImage(admin)
            expectError(await postStory(admin, storyBody(image2.key, {startsAt: '2030-01-01T00:00:00Z', expiresAt: '2030-01-31T00:00:00.001Z'})), 400, 'STORY_INVALID')
        })

        it.each([
            ['the end equal to the start', {startsAt: '2030-01-01T00:00:00Z', expiresAt: '2030-01-01T00:00:00Z'}],
            ['the end before the start', {startsAt: '2030-01-02T00:00:00Z', expiresAt: '2030-01-01T00:00:00Z'}],
            ['an end in the past without a start (the start defaults to now)', {expiresAt: iso(-HOUR)}],
        ])('rejects %s with STORY_INVALID', async (_label, body) => {
            const image = await uploadStoryImage(admin)

            expectError(await postStory(admin, storyBody(image.key, body)), 400, 'STORY_INVALID')
        })

        it('trims text, accepts the maximum lengths and normalises Arabic letters to Persian', async () => {
            const long = await stories.create({title: `  ${'t'.repeat(40)}  `, caption: 'c'.repeat(200), ctaLabel: 'l'.repeat(40), ctaHref: `/${'h'.repeat(499)}`})
            expect(long.story.title).toHaveLength(40)
            expect(long.story.ctaHref).toHaveLength(500)

            const persian = await stories.create({title: AR_NAME.slice(0, 5), caption: AR_NAME})
            expect(persian.story.caption).toBe(FA_NAME)
        })

        it('treats a blank optional text sent as null as not set', async () => {
            const {story} = await stories.create({title: null, caption: null, ctaLabel: null, ctaHref: null})

            expect(story).toMatchObject({title: null, caption: null, ctaLabel: null, ctaHref: null})
        })

        describe('the button', () => {
            const withButton = async (button: Record<string, unknown>) => postStory(admin, storyBody((await uploadStoryImage(admin)).key, button))

            it.each([['/products'], ['/products?tag=best_seller&sort=rating:desc'], ['/'], ['https://example.com/sale'], ['http://example.com']])('accepts the link %p', async (ctaHref) => {
                const res = await withButton({ctaLabel: 'Go', ctaHref})

                expect(res.statusCode).toBe(201)
                await admin.delete(`/admin/stories/${res.json().data.id}`)
            })

            it.each([
                ['a javascript: link', 'javascript:alert(1)'],
                ['a protocol-relative link', '//evil.example'],
                ['an ftp link', 'ftp://example.com'],
                ['a data: link', 'data:text/html,x'],
                ['a path without a leading slash', 'products'],
                ['an address with a space', 'https://exa mple.com'],
            ])('rejects %s with STORY_INVALID', async (_label, ctaHref) => {
                expectError(await withButton({ctaLabel: 'Go', ctaHref}), 400, 'STORY_INVALID')
            })

            it.each([
                ['a label without a link', {ctaLabel: 'Go'}],
                ['a link without a label', {ctaHref: '/products'}],
                ['a label with a null link', {ctaLabel: 'Go', ctaHref: null}],
            ])('rejects %s (a button needs both)', async (_label, button) => {
                expectError(await withButton(button), 400, 'STORY_INVALID')
            })
        })

        describe('the image', () => {
            it('rejects a key that was never uploaded and creates nothing', async () => {
                expectError(await postStory(admin, storyBody('stories/2030/01/missing.png')), 404, 'FILE_NOT_FOUND')

                expect((await admin.get('/admin/stories')).json().data.items).toEqual([])
            })

            it.each([
                ['another folder', 'settings/2030/01/a.png'],
                ['a folder that only starts like the stories folder', 'storiesX/2030/01/a.png'],
                ['a path traversal', 'stories/../secret.png'],
                ['no folder', 'a.png'],
            ])('rejects %s even if the object exists, and leaves it alone', async (_label, key) => {
                fakeFileStorage.simulateUpload(key, {sizeBytes: 100, contentType: 'image/png'})

                expectError(await postStory(admin, storyBody(key)), 404, 'FILE_NOT_FOUND')

                expect(exists(key)).toBe(true)
            })

            it('rejects an object over 5 MB (the declared size was a lie) and deletes it', async () => {
                const image = await uploadStoryImage(admin, {sizeBytes: 1000})
                fakeFileStorage.simulateUpload(image.key, {sizeBytes: 5 * MB + 1, contentType: 'image/webp'})

                expectError(await postStory(admin, storyBody(image.key)), 400, 'FILE_TOO_LARGE')

                expect(exists(image.key)).toBe(false)
            })

            it.each([['application/pdf', 'application/pdf'], ['image/gif', 'image/gif'], ['no content type', null]])('rejects an object stored as %s and deletes it', async (_label, contentType) => {
                const image = await uploadStoryImage(admin)
                fakeFileStorage.simulateUpload(image.key, {sizeBytes: 100, contentType})

                expectError(await postStory(admin, storyBody(image.key)), 400, 'FILE_TYPE_NOT_ALLOWED')

                expect(exists(image.key)).toBe(false)
            })

            it('checks the fields before the image: an invalid story does not delete a good upload', async () => {
                const image = await uploadStoryImage(admin)

                expectError(await postStory(admin, storyBody(image.key, {ctaLabel: 'Go'})), 400, 'STORY_INVALID')

                expect(exists(image.key)).toBe(true)
            })
        })

        const valid = () => storyBody('stories/2030/01/x.png')
        it.each([
            ['a missing imageKey', () => omit(valid(), 'imageKey')],
            ['a blank imageKey', () => ({...valid(), imageKey: '   '})],
            ['an imageKey over 255 characters', () => ({...valid(), imageKey: `stories/${'k'.repeat(250)}`})],
            ['a numeric imageKey', () => ({...valid(), imageKey: 12})],
            ['an empty title', () => ({...valid(), title: ''})],
            ['a title over 40 characters', () => ({...valid(), title: 't'.repeat(41)})],
            ['an empty caption', () => ({...valid(), caption: ''})],
            ['a caption over 200 characters', () => ({...valid(), caption: 'c'.repeat(201)})],
            ['a button label over 40 characters', () => ({...valid(), ctaLabel: 'l'.repeat(41), ctaHref: '/x'})],
            ['an empty link', () => ({...valid(), ctaLabel: 'Go', ctaHref: ''})],
            ['a link over 500 characters', () => ({...valid(), ctaLabel: 'Go', ctaHref: `/${'h'.repeat(500)}`})],
            ['a date without a time', () => ({...valid(), startsAt: '2030-01-01'})],
            ['a date without an offset', () => ({...valid(), startsAt: '2030-01-01T00:00:00'})],
            ['a non-date startsAt', () => ({...valid(), startsAt: 'tomorrow'})],
            ['a numeric expiresAt', () => ({...valid(), expiresAt: 1893456000000})],
            ['a negative position', () => ({...valid(), position: -1})],
            ['a position over 9999', () => ({...valid(), position: 10000})],
            ['a fractional position', () => ({...valid(), position: 1.5})],
            ['a string position', () => ({...valid(), position: '1'})],
            ['a non-boolean isActive', () => ({...valid(), isActive: 'yes'})],
            ['an empty body', () => ({})],
        ])('rejects %s', async (_label, build) => {
            expectValidationError(await postStory(admin, build()))
        })

        it('accepts position 0 and 9999', async () => {
            expect((await stories.create({position: 0})).story.position).toBe(0)
            expect((await stories.create({position: 9999})).story.position).toBe(9999)
        })
    })

    describe('GET /admin/stories/:id', () => {
        it('returns the story with its counts, whatever its status', async () => {
            const {story} = await stories.create({isActive: false})

            const res = await admin.get(`/admin/stories/${story.id}`)

            expectOk(res, 200, 'STORY_ADMIN_GET_SUCCESS')
            expect(res.json().data).toEqual(story)
            expect(res.json().data.status).toBe('hidden')
        })

        it('answers 404 for an unknown story and 400 for a malformed id', async () => {
            expectError(await admin.get(`/admin/stories/${randomId()}`), 404, 'STORY_NOT_FOUND')
            expectValidationError(await admin.get('/admin/stories/not-a-uuid'))
        })
    })

    describe('PATCH /admin/stories/:id', () => {
        it('edits the fields and keeps the image, the creator and the counts', async () => {
            const {story, image} = await stories.create({title: 'Old'})
            const viewer = await createUserSession(ctx)
            await viewer.api.post(`/stories/${story.id}/view`)
            await viewer.api.put(`/stories/${story.id}/like`)
            await sleep(10)

            const res = await edit(story.id, {title: 'New', caption: 'Caption', ctaLabel: 'Go', ctaHref: '/x', position: 4})

            expectOk(res, 200, 'STORY_EDIT_SUCCESS')
            expect(res.json().data).toMatchObject({
                id: story.id, title: 'New', caption: 'Caption', ctaLabel: 'Go', ctaHref: '/x', position: 4,
                imageKey: image.key, imageUrl: image.publicUrl, createdBy: adminSession.userId, createdAt: story.createdAt,
                views: 1, likes: 1,
            })
            expect(new Date(res.json().data.updatedAt).getTime()).toBeGreaterThan(new Date(story.updatedAt).getTime())
            expect(await adminStory(admin, story.id)).toEqual(res.json().data)
        })

        it('clears title, caption and the button with null, and keeps what is omitted', async () => {
            const {story} = await stories.create({title: 'T', caption: 'C', ctaLabel: 'Go', ctaHref: '/x', position: 3})

            const res = await edit(story.id, {title: null, caption: null, ctaLabel: null, ctaHref: null})

            expect(res.json().data).toMatchObject({title: null, caption: null, ctaLabel: null, ctaHref: null, position: 3})
        })

        it('can never change the image', async () => {
            const {story, image} = await stories.create()
            const other = await uploadStoryImage(admin)

            const res = await edit(story.id, {imageKey: other.key, title: 'Still the same image'})

            expect(res.json().data).toMatchObject({imageKey: image.key, title: 'Still the same image'})
            expectValidationError(await edit(story.id, {imageKey: other.key})) // nothing left after unknown fields are dropped
        })

        it('validates the button on the merged story', async () => {
            const {story} = await stories.create({ctaLabel: 'Go', ctaHref: '/x'})
            const {story: plain} = await stories.create()

            expectError(await edit(story.id, {ctaLabel: null}), 400, 'STORY_INVALID') // a link without a label
            expectError(await edit(plain.id, {ctaLabel: 'Go'}), 400, 'STORY_INVALID') // a label without a link
            expectError(await edit(plain.id, {ctaLabel: 'Go', ctaHref: 'javascript:alert(1)'}), 400, 'STORY_INVALID')
            expect((await edit(plain.id, {ctaLabel: 'Go', ctaHref: '/now-both'})).statusCode).toBe(200)
            expect(await adminStory(admin, story.id)).toMatchObject({ctaLabel: 'Go', ctaHref: '/x'}) // unchanged
        })

        it.each([
            ['an end before the existing start', {expiresAt: () => iso(-HOUR)}],
            ['a start after the existing end', {startsAt: () => iso(2 * DAY)}],
            ['a schedule over 30 days', {expiresAt: () => iso(31 * DAY)}],
        ])('rejects %s and changes nothing', async (_label, changes) => {
            const {story} = await stories.create()
            const body = Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, (v as () => string)()]))

            expectError(await edit(story.id, body), 400, 'STORY_INVALID')

            expect(await adminStory(admin, story.id)).toMatchObject({startsAt: story.startsAt, expiresAt: story.expiresAt})
        })

        it('hides and shows a story (the public list follows)', async () => {
            const {story} = await stories.create()
            expect((await publicStories(anonymous)).map((s) => s.id)).toEqual([story.id])

            expect((await edit(story.id, {isActive: false})).json().data.status).toBe('hidden')
            expect(await publicStories(anonymous)).toEqual([])

            expect((await edit(story.id, {isActive: true})).json().data.status).toBe('active')
            expect((await publicStories(anonymous)).map((s) => s.id)).toEqual([story.id])
        })

        it('ends a story early by moving its window into the past, and brings it back by extending it', async () => {
            const {story} = await stories.create()

            const ended = await edit(story.id, {startsAt: iso(-2 * HOUR), expiresAt: iso(-HOUR)})
            expect(ended.json().data.status).toBe('expired')
            expect(await publicStories(anonymous)).toEqual([])

            const extended = await edit(story.id, {expiresAt: iso(DAY)})
            expect(extended.json().data.status).toBe('active')
            expect((await publicStories(anonymous)).map((s) => s.id)).toEqual([story.id])
        })

        it('reschedules a live story into the future', async () => {
            const {story} = await stories.create()

            const res = await edit(story.id, {startsAt: iso(2 * HOUR), expiresAt: iso(5 * HOUR)})

            expect(res.json().data.status).toBe('scheduled')
            expect(await publicStories(anonymous)).toEqual([])
        })

        it('normalises text like on creation', async () => {
            const {story} = await stories.create()

            expect((await edit(story.id, {caption: `  ${AR_NAME}  `})).json().data.caption).toBe(FA_NAME)
        })

        it.each([
            ['an empty body', {}],
            ['only unknown fields', {foo: 1}],
            ['an empty title', {title: ''}],
            ['a title over 40 characters', {title: 't'.repeat(41)}],
            ['a caption over 200 characters', {caption: 'c'.repeat(201)}],
            ['an empty link', {ctaHref: ''}],
            ['a date without an offset', {expiresAt: '2030-01-01T00:00:00'}],
            ['a position over 9999', {position: 10000}],
            ['a non-boolean isActive', {isActive: 1}],
        ])('rejects %s', async (_label, body) => {
            const {story} = await stories.create()

            expectValidationError(await edit(story.id, body))
        })

        it('answers 404 for an unknown story and 400 for a malformed id', async () => {
            expectError(await edit(randomId(), {title: 'x'}), 404, 'STORY_NOT_FOUND')
            expectValidationError(await edit('not-a-uuid', {title: 'x'}))
        })
    })

    describe('DELETE /admin/stories/:id', () => {
        it('deletes the story and its image file, and removes it everywhere', async () => {
            const {story, image} = await stories.create()
            const viewer = await createUserSession(ctx)
            await viewer.api.post(`/stories/${story.id}/view`)
            await viewer.api.put(`/stories/${story.id}/like`)

            const res = await admin.delete(`/admin/stories/${story.id}`)

            expectOk(res, 200, 'STORY_DELETE_SUCCESS')
            expect(res.json().data).toBeNull()
            expect(exists(image.key)).toBe(false)
            expectError(await admin.get(`/admin/stories/${story.id}`), 404, 'STORY_NOT_FOUND')
            expectError(await admin.get(`/admin/stories/${story.id}/viewers`), 404, 'STORY_NOT_FOUND') // views and likes went with it
            expect(await publicStories(anonymous)).toEqual([])
            expectError(await viewer.api.post(`/stories/${story.id}/view`), 404, 'STORY_NOT_FOUND')
            expect((await viewer.api.get('/stories/me')).json().data).toEqual({seenIds: [], likedIds: []})
        })

        it('keeps the deletion even when the image file cannot be deleted', async () => {
            const {story, image} = await stories.create()
            fakeFileStorage.failDeletes = new Error('storage down')

            const res = await admin.delete(`/admin/stories/${story.id}`)

            expect(res.statusCode).toBe(200)
            expectError(await admin.get(`/admin/stories/${story.id}`), 404, 'STORY_NOT_FOUND')
            expect(exists(image.key)).toBe(true) // left behind, only logged
        })

        it('deletes hidden, scheduled and expired stories too, and leaves other stories alone', async () => {
            const [keep, hidden, expired] = [await stories.create(), await stories.create({isActive: false}), await stories.create({startsAt: iso(-3 * DAY), expiresAt: iso(-2 * DAY)})]

            expect((await admin.delete(`/admin/stories/${hidden.story.id}`)).statusCode).toBe(200)
            expect((await admin.delete(`/admin/stories/${expired.story.id}`)).statusCode).toBe(200)

            expect(exists(keep.image.key)).toBe(true)
            expect((await adminStory(admin, keep.story.id)).id).toBe(keep.story.id)
        })

        it('answers 404 when deleting twice and 400 for a malformed id', async () => {
            const {story} = await stories.create()
            await admin.delete(`/admin/stories/${story.id}`)

            expectError(await admin.delete(`/admin/stories/${story.id}`), 404, 'STORY_NOT_FOUND')
            expectValidationError(await admin.delete('/admin/stories/not-a-uuid'))
        })
    })

    describe('GET /admin/stories', () => {
        const list = async (params: Record<string, any> = {}) => {
            const res = await admin.get(`/admin/stories${qs({pageSize: 100, ...params})}`)
            expectOk(res, 200, 'STORY_ADMIN_LIST_SUCCESS')
            return res.json().data.items as any[]
        }

        it('lists every status newest first, with counts', async () => {
            const a = await stories.create({title: 'a-active'})
            await sleep(15)
            const b = await stories.create({title: 'b-hidden', isActive: false})
            await sleep(15)
            const c = await stories.create({title: 'c-scheduled', startsAt: iso(2 * HOUR), expiresAt: iso(5 * HOUR)})
            await sleep(15)
            const d = await stories.create({title: 'd-expired', startsAt: iso(-3 * DAY), expiresAt: iso(-2 * DAY)})

            const items = await list()

            expect(items.map((i) => i.id)).toEqual([d, c, b, a].map((x) => x.story.id))
            expect(items.map((i) => i.status)).toEqual(['expired', 'scheduled', 'hidden', 'active'])
            expect(items[0]).toMatchObject({views: 0, likes: 0})
        })

        it.each([['active'], ['scheduled'], ['expired'], ['hidden']])('filters by status=%s', async (status) => {
            const made = {
                active: await stories.create(),
                scheduled: await stories.create({startsAt: iso(2 * HOUR), expiresAt: iso(5 * HOUR)}),
                expired: await stories.create({startsAt: iso(-3 * DAY), expiresAt: iso(-2 * DAY)}),
                hidden: await stories.create({isActive: false}),
            }

            expect((await list({status})).map((i) => i.id)).toEqual([(made as any)[status].story.id])
        })

        it('counts views and likes per story: repeated views and likes count once per user', async () => {
            const [popular, quiet] = [await stories.create(), await stories.create()]
            const users = [await createUserSession(ctx), await createUserSession(ctx), await createUserSession(ctx)]
            for (const user of users) {
                await user.api.post(`/stories/${popular.story.id}/view`)
                await user.api.post(`/stories/${popular.story.id}/view`) // seeing it again changes nothing
            }
            await users[0].api.put(`/stories/${popular.story.id}/like`)
            await users[1].api.put(`/stories/${popular.story.id}/like`)
            await users[1].api.put(`/stories/${popular.story.id}/like`)
            await users[0].api.post(`/stories/${quiet.story.id}/view`)

            const items = await list()

            expect(items.find((i) => i.id === popular.story.id)).toMatchObject({views: 3, likes: 2})
            expect(items.find((i) => i.id === quiet.story.id)).toMatchObject({views: 1, likes: 0})
        })

        it('keeps the counts of an expired story readable', async () => {
            const {story} = await stories.create()
            const viewer = await createUserSession(ctx)
            await viewer.api.post(`/stories/${story.id}/view`)
            await viewer.api.put(`/stories/${story.id}/like`)

            await edit(story.id, {startsAt: iso(-3 * HOUR), expiresAt: iso(-HOUR)})

            expect(await adminStory(admin, story.id)).toMatchObject({status: 'expired', views: 1, likes: 1})
        })

        it('walks pages without gaps or duplicates (also with a status filter)', async () => {
            for (let i = 0; i < 5; i++) await stories.create({isActive: i % 2 === 0})
            const full = (await list()).map((i) => i.id)
            const hiddenOnly = (await list({status: 'hidden'})).map((i) => i.id)

            const pages = await walkPages(admin, '/admin/stories', {pageSize: 2}, 20)
            const filtered = await walkPages(admin, '/admin/stories', {pageSize: 1, status: 'hidden'}, 20)

            expect(pages.flatMap((p) => p.items.map((i: any) => i.id))).toEqual(full)
            expect(pages[pages.length - 1].nextCursor).toBeNull()
            expect(filtered.flatMap((p) => p.items.map((i: any) => i.id))).toEqual(hiddenOnly)
        })

        it('walks stories created within the same millisecond without repeating or skipping any', async () => {
            const image = await uploadStoryImage(admin)
            await Promise.all(Array.from({length: 8}, () => stories.createWithKey(image.key)))
            const full = (await list()).map((i) => i.id)

            const pages = await walkPages(admin, '/admin/stories', {pageSize: 3}, 20)

            const walked = pages.flatMap((p) => p.items.map((i: any) => i.id))
            expect(walked).toEqual(full)
            expect(new Set(walked).size).toBe(8)
        })

        it('uses a default page size of 30', async () => {
            const image = await uploadStoryImage(admin)
            for (let i = 0; i < 31; i++) await stories.createWithKey(image.key)

            const res = await admin.get('/admin/stories')

            expect(res.json().data.items).toHaveLength(30)
            expect(res.json().data.nextCursor).toEqual(expect.any(String))
        })

        it.each([
            ['status=bogus', {status: 'bogus'}],
            ['status=ACTIVE', {status: 'ACTIVE'}],
            ['pageSize=0', {pageSize: 0}],
            ['pageSize=101', {pageSize: 101}],
            ['pageSize=abc', {pageSize: 'abc'}],
            ['a cursor over 200 characters', {nextCursor: 'x'.repeat(201)}],
        ])('rejects %s', async (_label, params) => {
            expectValidationError(await admin.get(`/admin/stories${qs(params as any)}`))
        })

        it('answers 400 STORY_INVALID for a cursor that cannot be decoded', async () => {
            expectError(await admin.get(`/admin/stories${qs({nextCursor: Buffer.from('x|y').toString('base64url')})}`), 400, 'STORY_INVALID')
        })
    })

    describe('GET /admin/stories/:id/viewers', () => {
        const viewersOf = async (id: string, params: Record<string, any> = {}) => {
            const res = await admin.get(`/admin/stories/${id}/viewers${qs({pageSize: 100, ...params})}`)
            expectOk(res, 200, 'STORY_VIEWERS_SUCCESS')
            return res.json().data as {items: any[]; nextCursor: string | null}
        }

        it('lists who viewed, newest view first, with whether they liked it', async () => {
            const {story} = await stories.create()
            const [first, second, third] = [await createUserSession(ctx), await createUserSession(ctx), await createUserSession(ctx)]
            for (const user of [first, second, third]) {
                await user.api.post(`/stories/${story.id}/view`)
                await sleep(10)
            }
            await first.api.put(`/stories/${story.id}/like`)
            await third.api.put(`/stories/${story.id}/like`)
            await third.api.delete(`/stories/${story.id}/like`)

            const {items, nextCursor} = await viewersOf(story.id)

            expect(items).toEqual([
                {userId: third.userId, viewedAt: expect.any(String), liked: false},
                {userId: second.userId, viewedAt: expect.any(String), liked: false},
                {userId: first.userId, viewedAt: expect.any(String), liked: true},
            ])
            expect(nextCursor).toBeNull()
        })

        it('lists only people who viewed: someone who only liked is a like, not a viewer', async () => {
            const {story} = await stories.create()
            const liker = await createUserSession(ctx)
            await liker.api.put(`/stories/${story.id}/like`)

            expect((await viewersOf(story.id)).items).toEqual([])
            expect((await adminStory(admin, story.id)).likes).toBe(1)
        })

        it('keeps the first view time when someone views again', async () => {
            const {story} = await stories.create()
            const viewer = await createUserSession(ctx)
            await viewer.api.post(`/stories/${story.id}/view`)
            const first = (await viewersOf(story.id)).items[0].viewedAt
            await sleep(15)

            await viewer.api.post(`/stories/${story.id}/view`)

            expect((await viewersOf(story.id)).items).toEqual([{userId: viewer.userId, viewedAt: first, liked: false}])
        })

        it('paginates (default 30, up to 100) without gaps or duplicates', async () => {
            const {story} = await stories.create()
            const users: UserSession[] = []
            for (let i = 0; i < 5; i++) {
                const user = await createUserSession(ctx)
                users.push(user)
                await user.api.post(`/stories/${story.id}/view`)
                await sleep(8)
            }

            const pages = await walkPages(admin, `/admin/stories/${story.id}/viewers`, {pageSize: 2}, 10)

            expect(pages.flatMap((p) => p.items.map((i: any) => i.userId))).toEqual([...users].reverse().map((u) => u.userId))
            expect(pages[pages.length - 1].nextCursor).toBeNull()
        })

        it('works for hidden and expired stories', async () => {
            const {story} = await stories.create()
            const viewer = await createUserSession(ctx)
            await viewer.api.post(`/stories/${story.id}/view`)
            await edit(story.id, {isActive: false})

            expect((await viewersOf(story.id)).items).toHaveLength(1)
        })

        it('answers 404 for an unknown story, 400 STORY_INVALID for a bad cursor and 400 for bad parameters', async () => {
            const {story} = await stories.create()

            expectError(await admin.get(`/admin/stories/${randomId()}/viewers`), 404, 'STORY_NOT_FOUND')
            expectError(await admin.get(`/admin/stories/${story.id}/viewers${qs({nextCursor: Buffer.from('x|y').toString('base64url')})}`), 400, 'STORY_INVALID')
            expectValidationError(await admin.get(`/admin/stories/${story.id}/viewers?pageSize=0`))
            expectValidationError(await admin.get(`/admin/stories/${story.id}/viewers?pageSize=101`))
            expectValidationError(await admin.get('/admin/stories/not-a-uuid/viewers'))
        })
    })

    describe('access control', () => {
        it('needs an admin for every admin route, and the CSRF header for writes', async () => {
            const shopper = (await createUserSession(ctx)).api
            const noCsrf = apiWithoutCsrf(ctx.app, adminSession.session)
            const {story} = await stories.create()
            const image = await uploadStoryImage(admin)
            const calls: ['GET' | 'POST' | 'PATCH' | 'DELETE', string, unknown?][] = [
                ['GET', '/admin/stories'],
                ['GET', `/admin/stories/${story.id}`],
                ['GET', `/admin/stories/${story.id}/viewers`],
                ['POST', UPLOAD_URL, {contentType: 'image/png', sizeBytes: 10}],
                ['POST', '/admin/stories', storyBody(image.key)],
                ['PATCH', `/admin/stories/${story.id}`, {title: 'Hacked'}],
                ['DELETE', `/admin/stories/${story.id}`],
            ]

            for (const [method, url, body] of calls) {
                expect([401, 403]).toContain((await anonymous.request(method, url, body)).statusCode)
                expect((await shopper.request(method, url, body)).statusCode).toBe(403)
                if (method !== 'GET') expect([401, 403]).toContain((await noCsrf.request(method, url, body)).statusCode)
            }

            expect(await adminStory(admin, story.id)).toEqual(story) // nothing changed
            expect((await admin.get('/admin/stories')).json().data.items).toHaveLength(1) // nothing was created
            expect(exists(image.key)).toBe(true)
        })

        it('authorises before validating the body', async () => {
            expect([401, 403]).toContain((await anonymous.post('/admin/stories', {})).statusCode)
            expect((await (await createUserSession(ctx)).api.post('/admin/stories', {})).statusCode).toBe(403)
            expectValidationError(await admin.post('/admin/stories', {}))
        })
    })
})
