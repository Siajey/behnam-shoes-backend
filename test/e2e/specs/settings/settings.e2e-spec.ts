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
    randomId,
} from '../../util/test.util'
import {cdnUrl, fakeFileStorage} from '../../util/fake-file-storage'
import {
    HERO_URL,
    MB,
    UPLOAD_URL,
    adminSettings,
    publicSettings,
    putHero,
    resetHero,
    setHero,
    slideInput,
    uploadSettingsImage,
    uploadSlides,
} from './settings-test.util'

describe('Settings: hero slides (e2e)', () => {
    let ctx: TestContext
    let adminSession: UserSession
    let admin: Api
    let anonymous: Api
    const exists = (key: string) => fakeFileStorage.objects.has(key)
    const keysOf = (slides: any[]) => slides.map((s) => s.imageKey)

    beforeAll(async () => {
        ctx = await testContextE2e()
        adminSession = await createUserSession(ctx, UserRole.ADMIN)
        admin = adminSession.api
        anonymous = anonymousApi(ctx.app)
    })

    afterEach(async () => {
        fakeFileStorage.failDeletes = null
        await resetHero(admin)
    })

    // keep this describe first: it relies on nothing having been saved yet
    describe('defaults', () => {
        it('has no slides when the hero was never set up (public and admin)', async () => {
            expect(await publicSettings(anonymous)).toEqual({hero: {slides: []}})
            expect(await adminSettings(admin)).toEqual({hero: {slides: []}})
        })
    })

    describe('GET /settings (public)', () => {
        it('needs no session, answers with the public code and is cacheable for one minute', async () => {
            const res = await anonymous.get('/settings')

            expectOk(res, 200, 'SETTINGS_GET_SUCCESS')
            expect(res.headers['cache-control']).toBe('public, max-age=60')
        })

        it('shows slides in order with URLs only (no storage keys)', async () => {
            const {targets} = await setHero(admin, 3, (i) => ({
                title: `Title ${i}`, subtitle: `Sub ${i}`, altText: `Alt ${i}`, ctaLabel: `Go ${i}`, ctaHref: `/page-${i}`,
            }))

            const data = await publicSettings(anonymous)

            expect(data.hero.slides).toEqual(
                targets.map((t, i) => ({
                    id: expect.any(String),
                    imageUrl: cdnUrl(t.key),
                    altText: `Alt ${i}`,
                    title: `Title ${i}`,
                    subtitle: `Sub ${i}`,
                    ctaLabel: `Go ${i}`,
                    ctaHref: `/page-${i}`,
                })),
            )
            for (const slide of data.hero.slides) expect(slide).not.toHaveProperty('imageKey')
        })

        it('returns optional fields as null for a slide that has only an image and a title', async () => {
            const {targets} = await setHero(admin, 3, (i) => ({title: `Only ${i}`}))

            expect((await publicSettings(anonymous)).hero.slides[0]).toEqual({
                id: expect.any(String), imageUrl: cdnUrl(targets[0].key), altText: null, title: 'Only 0', subtitle: null, ctaLabel: null, ctaHref: null,
            })
        })

        it('is the same for a signed-in shopper', async () => {
            await setHero(admin)
            const shopper = (await createUserSession(ctx)).api

            expect(await publicSettings(shopper)).toEqual(await publicSettings(anonymous))
        })
    })

    describe('POST /admin/settings/images/upload-url', () => {
        it('returns a presigned target in the settings folder', async () => {
            const res = await admin.post(UPLOAD_URL, {contentType: 'image/png', sizeBytes: 5000})

            expectOk(res, 200, 'SETTINGS_UPLOAD_URL_SUCCESS')
            const data = res.json().data
            expect(data).toEqual({
                key: expect.stringMatching(/^settings\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.png$/),
                method: 'POST',
                fields: expect.any(Object),
                uploadUrl: expect.stringContaining(data.key),
                headers: {'Content-Type': 'image/png', 'Cache-Control': expect.any(String)},
                expiresInSeconds: expect.any(Number),
                publicUrl: cdnUrl(data.key),
            })
        })

        it.each([
            ['image/jpeg', 'jpg'],
            ['image/png', 'png'],
            ['image/webp', 'webp'],
        ])('accepts %s and uses the .%s extension', async (contentType, extension) => {
            const res = await admin.post(UPLOAD_URL, {contentType, sizeBytes: 1000})

            expect(res.statusCode).toBe(200)
            expect(res.json().data.key.endsWith(`.${extension}`)).toBe(true)
        })

        it.each([1, 1024, 5 * MB])('accepts a declared size of %d bytes', async (sizeBytes) => {
            expect((await admin.post(UPLOAD_URL, {contentType: 'image/webp', sizeBytes})).statusCode).toBe(200)
        })

        it('generates the key itself, never reuses one and does not create the object', async () => {
            const keys = new Set<string>()
            for (let i = 0; i < 5; i++) {
                keys.add((await admin.post(UPLOAD_URL, {contentType: 'image/png', sizeBytes: 10, key: 'settings/evil.png'})).json().data.key)
            }

            expect(keys.size).toBe(5)
            keys.forEach((key) => {
                expect(key).not.toContain('evil')
                expect(exists(key)).toBe(false)
            })
        })

        it.each([
            ['an unsupported content type', {contentType: 'image/gif', sizeBytes: 10}],
            ['a document type', {contentType: 'application/pdf', sizeBytes: 10}],
            ['an upper-case content type', {contentType: 'IMAGE/PNG', sizeBytes: 10}],
            ['a missing content type', {sizeBytes: 10}],
            ['a missing size', {contentType: 'image/png'}],
            ['a zero size', {contentType: 'image/png', sizeBytes: 0}],
            ['a size over 5 MB', {contentType: 'image/png', sizeBytes: 5 * MB + 1}],
            ['a fractional size', {contentType: 'image/png', sizeBytes: 1.5}],
            ['a string size', {contentType: 'image/png', sizeBytes: '10'}],
            ['an empty body', {}],
        ])('rejects %s', async (_label, body) => {
            expectValidationError(await admin.post(UPLOAD_URL, body))
        })
    })

    describe('PUT /admin/settings/hero: saving the slides', () => {
        it('saves 3 slides, returns them in order with ids, keys and URLs, and persists them', async () => {
            const {targets, slides} = await uploadSlides(admin, 3, (i) => ({
                title: `Title ${i}`, subtitle: `Sub ${i}`, altText: `Alt ${i}`, ctaLabel: `Go ${i}`, ctaHref: `/page-${i}`,
            }))

            const res = await putHero(admin, slides)

            expectOk(res, 200, 'SETTINGS_HERO_UPDATE_SUCCESS')
            expect(res.json().data.hero.slides).toEqual(
                targets.map((t, i) => ({
                    id: expect.stringMatching(/^[0-9a-f-]{36}$/),
                    imageKey: t.key,
                    imageUrl: t.publicUrl,
                    altText: `Alt ${i}`,
                    title: `Title ${i}`,
                    subtitle: `Sub ${i}`,
                    ctaLabel: `Go ${i}`,
                    ctaHref: `/page-${i}`,
                })),
            )
            expect(new Set(res.json().data.hero.slides.map((s: any) => s.id)).size).toBe(3)
            expect(await adminSettings(admin)).toEqual({hero: res.json().data.hero})
            expect((await publicSettings(anonymous)).hero.slides.map((s) => s.title)).toEqual(['Title 0', 'Title 1', 'Title 2'])
        })

        it.each([3, 4, 10])('accepts %d slides', async (count) => {
            const {hero} = await setHero(admin, count)

            expect(hero.slides).toHaveLength(count)
        })

        it.each([0, 1, 2, 11])('rejects %d slides (the list must have 3 to 10) and changes nothing', async (count) => {
            const before = await setHero(admin)
            const {slides} = await uploadSlides(admin, count)

            expectValidationError(await putHero(admin, slides))

            expect(await adminSettings(admin)).toEqual({hero: before.hero})
        })

        it('replaces the whole list, it does not merge', async () => {
            await setHero(admin, 5)
            const {hero} = await setHero(admin, 3)

            expect((await adminSettings(admin)).hero.slides).toEqual(hero.slides)
        })

        it('needs only an image and a title: the other fields are optional', async () => {
            const {slides} = await uploadSlides(admin, 3, (i) => ({title: `T${i}`}))

            const res = await putHero(admin, slides)

            expect(res.statusCode).toBe(200)
            expect(res.json().data.hero.slides[1]).toMatchObject({subtitle: null, altText: null, ctaLabel: null, ctaHref: null})
        })

        it('accepts explicit nulls for the optional fields', async () => {
            const {slides} = await uploadSlides(admin, 3, () => ({subtitle: null, altText: null, ctaLabel: null, ctaHref: null}))

            expect((await putHero(admin, slides)).statusCode).toBe(200)
        })

        it('trims text, accepts the maximum lengths and normalises Arabic letters to Persian', async () => {
            const {slides} = await uploadSlides(admin, 3, (i) =>
                i === 0
                    ? {title: `  ${'t'.repeat(100)}  `, subtitle: 's'.repeat(200), altText: 'a'.repeat(200), ctaLabel: 'l'.repeat(40), ctaHref: `/${'h'.repeat(499)}`}
                    : {title: AR_NAME, subtitle: AR_NAME, altText: AR_NAME},
            )

            const res = await putHero(admin, slides)

            expect(res.statusCode).toBe(200)
            const [first, second] = res.json().data.hero.slides
            expect(first.title).toHaveLength(100)
            expect(first.ctaHref).toHaveLength(500)
            expect(second).toMatchObject({title: FA_NAME, subtitle: FA_NAME, altText: FA_NAME})
        })

        describe('slide ids', () => {
            it('keeps an id that is sent back, so slides keep their identity when reordered', async () => {
                const {hero} = await setHero(admin, 3)
                const reversed = [...hero.slides].reverse().map((s) => ({id: s.id, imageKey: s.imageKey, title: s.title}))

                const res = await putHero(admin, reversed)

                expect(res.json().data.hero.slides.map((s: any) => s.id)).toEqual(hero.slides.map((s) => s.id).reverse())
            })

            it('gives a slide without an id a new one, also when the same list is saved again', async () => {
                const {slides, hero} = await setHero(admin, 3)

                const res = await putHero(admin, slides)

                const ids = res.json().data.hero.slides.map((s: any) => s.id)
                expect(ids).toHaveLength(3)
                ids.forEach((id: string, i: number) => expect(id).not.toBe(hero.slides[i].id))
            })

            it('accepts an id chosen by the client and returns it unchanged', async () => {
                const chosen = randomId()
                const {slides} = await uploadSlides(admin, 3)
                slides[1] = {...slides[1], id: chosen} as any

                const res = await putHero(admin, slides)

                expect(res.json().data.hero.slides[1].id).toBe(chosen)
            })

            it('rejects a repeated id', async () => {
                const id = randomId()
                const {slides} = await uploadSlides(admin, 3)
                slides[0] = {...slides[0], id} as any
                slides[2] = {...slides[2], id} as any

                expectError(await putHero(admin, slides), 400, 'SETTING_INVALID')
            })

            it('rejects a malformed id', async () => {
                const {slides} = await uploadSlides(admin, 3)
                slides[0] = {...slides[0], id: 'not-a-uuid'} as any

                expectValidationError(await putHero(admin, slides))
            })
        })

        describe('the button (label and link)', () => {
            const withButton = async (button: Record<string, unknown>) => {
                const {slides} = await uploadSlides(admin, 3, (i) => (i === 1 ? button : {}))
                return putHero(admin, slides)
            }

            it.each([
                ['a relative path', '/products'],
                ['a path with a query', '/products?tag=best_seller&sort=rating:desc'],
                ['the home page', '/'],
                ['an https address', 'https://example.com/sale'],
                ['an http address', 'http://example.com'],
                ['an upper-case scheme', 'HTTPS://example.com'],
            ])('accepts %s', async (_label, ctaHref) => {
                const res = await withButton({ctaLabel: 'Go', ctaHref})

                expect(res.statusCode).toBe(200)
                expect(res.json().data.hero.slides[1]).toMatchObject({ctaLabel: 'Go', ctaHref})
            })

            it.each([
                ['a javascript: link', 'javascript:alert(1)'],
                ['a protocol-relative link', '//evil.example/x'],
                ['an ftp link', 'ftp://example.com/file'],
                ['a data: link', 'data:text/html,<script>alert(1)</script>'],
                ['a relative path without a leading slash', 'products'],
                ['an address without a host', 'https://'],
                ['an address with a space', 'https://exa mple.com'],
            ])('rejects %s with SETTING_INVALID', async (_label, ctaHref) => {
                expectError(await withButton({ctaLabel: 'Go', ctaHref}), 400, 'SETTING_INVALID')
            })

            it.each([
                ['a label without a link', {ctaLabel: 'Go'}],
                ['a link without a label', {ctaHref: '/products'}],
                ['a label with a null link', {ctaLabel: 'Go', ctaHref: null}],
                ['a link with a null label', {ctaLabel: null, ctaHref: '/products'}],
            ])('rejects %s (a button needs both)', async (_label, button) => {
                expectError(await withButton(button), 400, 'SETTING_INVALID')
            })

            it('tells which slide and which field is wrong', async () => {

                const res = await withButton({ctaLabel: 'Go'})
                expect(res.json().message).toBe('Invalid setting: cta (slide index: 1).')
            })
        })

        describe('validation of the body', () => {
            const base = () => uploadSlides(admin, 3)

            it.each([
                ['a missing slides field', () => ({})],
                ['slides that is not an array', () => ({slides: 'x'})],
                ['slides that is null', () => ({slides: null})],
            ])('rejects %s', async (_label, build) => {
                expectValidationError(await admin.put(HERO_URL, build()))
            })

            it.each([
                ['a slide that is not an object', (s: any[]) => s.map((x, i) => (i === 0 ? 'oops' : x))],
                ['a missing imageKey', (s: any[]) => s.map((x, i) => (i === 0 ? {title: 'T'} : x))],
                ['an empty imageKey', (s: any[]) => s.map((x, i) => (i === 0 ? {...x, imageKey: ''} : x))],
                ['a blank imageKey', (s: any[]) => s.map((x, i) => (i === 0 ? {...x, imageKey: '   '} : x))],
                ['an imageKey over 255 characters', (s: any[]) => s.map((x, i) => (i === 0 ? {...x, imageKey: `settings/${'k'.repeat(250)}`} : x))],
                ['a numeric imageKey', (s: any[]) => s.map((x, i) => (i === 0 ? {...x, imageKey: 12} : x))],
                ['a missing title', (s: any[]) => s.map((x, i) => (i === 0 ? {imageKey: x.imageKey} : x))],
                ['a blank title', (s: any[]) => s.map((x, i) => (i === 0 ? {...x, title: '   '} : x))],
                ['a title over 100 characters', (s: any[]) => s.map((x, i) => (i === 0 ? {...x, title: 't'.repeat(101)} : x))],
                ['a subtitle over 200 characters', (s: any[]) => s.map((x, i) => (i === 0 ? {...x, subtitle: 's'.repeat(201)} : x))],
                ['an empty subtitle', (s: any[]) => s.map((x, i) => (i === 0 ? {...x, subtitle: ''} : x))],
                ['an alt text over 200 characters', (s: any[]) => s.map((x, i) => (i === 0 ? {...x, altText: 'a'.repeat(201)} : x))],
                ['an empty alt text', (s: any[]) => s.map((x, i) => (i === 0 ? {...x, altText: ''} : x))],
                ['a button label over 40 characters', (s: any[]) => s.map((x, i) => (i === 0 ? {...x, ctaLabel: 'l'.repeat(41), ctaHref: '/x'} : x))],
                ['a link over 500 characters', (s: any[]) => s.map((x, i) => (i === 0 ? {...x, ctaLabel: 'Go', ctaHref: `/${'h'.repeat(500)}`} : x))],
                ['a blank link', (s: any[]) => s.map((x, i) => (i === 0 ? {...x, ctaLabel: 'Go', ctaHref: '   '} : x))],
            ])('rejects %s', async (_label, mutate) => {
                const {slides} = await base()

                expectValidationError(await putHero(admin, mutate(slides)))
            })

            it('changes nothing when a later slide is invalid', async () => {
                const before = await setHero(admin)
                const {slides} = await base()
                slides[2] = {...slides[2], title: ''} as any

                expectValidationError(await putHero(admin, slides))

                expect(await adminSettings(admin)).toEqual({hero: before.hero})
            })
        })
    })

    describe('PUT /admin/settings/hero: images and storage', () => {
        it('verifies only new images: slides that keep their image are not checked again', async () => {
            const {hero} = await setHero(admin, 3)
            for (const slide of hero.slides) fakeFileStorage.objects.delete(slide.imageKey) // gone from the bucket

            const res = await putHero(admin, hero.slides.map((s) => ({id: s.id, imageKey: s.imageKey, title: `Edited ${s.id.slice(0, 4)}`})))

            expect(res.statusCode).toBe(200)
        })

        it('does not delete anything when only the texts or the order change', async () => {
            const {hero} = await setHero(admin, 3)

            await putHero(admin, [...hero.slides].reverse().map((s) => ({id: s.id, imageKey: s.imageKey, title: 'Reordered'})))

            for (const slide of hero.slides) expect(exists(slide.imageKey)).toBe(true)
        })

        it('replaces one image: the new one is verified, the old one is deleted, the others stay', async () => {
            const {hero} = await setHero(admin, 3)
            const fresh = await uploadSettingsImage(admin)
            const next = hero.slides.map((s, i) => (i === 1 ? {imageKey: fresh.key, title: 'New'} : {id: s.id, imageKey: s.imageKey, title: s.title}))

            expect((await putHero(admin, next)).statusCode).toBe(200)

            expect(exists(hero.slides[1].imageKey)).toBe(false)
            expect(exists(fresh.key)).toBe(true)
            expect(exists(hero.slides[0].imageKey) && exists(hero.slides[2].imageKey)).toBe(true)
            expect(keysOf((await adminSettings(admin)).hero.slides)).toEqual([hero.slides[0].imageKey, fresh.key, hero.slides[2].imageKey])
        })

        it('deletes the image of a removed slide', async () => {
            const {hero} = await setHero(admin, 4)

            await putHero(admin, hero.slides.slice(0, 3).map((s) => ({id: s.id, imageKey: s.imageKey, title: s.title})))

            expect(exists(hero.slides[3].imageKey)).toBe(false)
            expect(hero.slides.slice(0, 3).every((s) => exists(s.imageKey))).toBe(true)
        })

        it('deletes every old image when the whole list is replaced', async () => {
            const {hero: old} = await setHero(admin, 3)
            const {hero: next} = await setHero(admin, 3)

            for (const slide of old.slides) expect(exists(slide.imageKey)).toBe(false)
            for (const slide of next.slides) expect(exists(slide.imageKey)).toBe(true)
        })

        it('allows the same image in several slides and deletes it only when no slide uses it', async () => {
            const [a, b] = [await uploadSettingsImage(admin), await uploadSettingsImage(admin)]
            const save = (keys: string[]) => putHero(admin, keys.map((imageKey, i) => slideInput(imageKey, {title: `S${i}`})))

            expect((await save([a.key, b.key, a.key])).statusCode).toBe(200)
            expect((await save([a.key, b.key, b.key])).statusCode).toBe(200)
            expect(exists(a.key)).toBe(true) // still used by the first slide

            expect((await save([b.key, b.key, b.key])).statusCode).toBe(200)
            expect(exists(a.key)).toBe(false)
            expect(exists(b.key)).toBe(true)
        })

        it('keeps the change even when removed images cannot be deleted', async () => {
            const {hero: old} = await setHero(admin, 3)
            const {slides} = await uploadSlides(admin, 3)
            fakeFileStorage.failDeletes = new Error('storage down')

            const res = await putHero(admin, slides)

            expect(res.statusCode).toBe(200)
            expect(keysOf((await adminSettings(admin)).hero.slides)).toEqual(slides.map((s) => s.imageKey))
            for (const slide of old.slides) expect(exists(slide.imageKey)).toBe(true) // left behind, only logged
        })

        describe('verification of what was really uploaded', () => {
            /** Two good new slides and a third one that uses the given key. */
            const withKey = async (imageKey: string) => {
                const {slides} = await uploadSlides(admin, 2)
                return {good: slides, response: await putHero(admin, [...slides, slideInput(imageKey, {title: 'Bad'})])}
            }

            it('rejects a key that was never uploaded and changes nothing', async () => {
                const before = await setHero(admin)
                const {response} = await withKey('settings/2030/01/missing.png')

                expectError(response, 404, 'FILE_NOT_FOUND')

                expect(await adminSettings(admin)).toEqual({hero: before.hero})
                for (const slide of before.hero.slides) expect(exists(slide.imageKey)).toBe(true)
            })

            it.each([
                ['another folder', 'products/2030/01/a.png'],
                ['a folder that only starts like the settings folder', 'settingsX/2030/01/a.png'],
                ['a path traversal', 'settings/../secret.png'],
                ['a key without a folder', 'a.png'],
            ])('rejects %s even if the object exists, and leaves it alone', async (_label, key) => {
                fakeFileStorage.simulateUpload(key, {sizeBytes: 100, contentType: 'image/png'})

                const {response} = await withKey(key)

                expectError(response, 404, 'FILE_NOT_FOUND')
                expect(exists(key)).toBe(true)
                expect((await adminSettings(admin)).hero.slides).toEqual([])
            })

            it('rejects an object bigger than 5 MB (the declared size was a lie), deletes it and saves nothing', async () => {
                const big = await uploadSettingsImage(admin, {sizeBytes: 1000})
                fakeFileStorage.simulateUpload(big.key, {sizeBytes: 5 * MB + 1, contentType: 'image/webp'})

                const {good, response} = await withKey(big.key)

                expectError(response, 400, 'FILE_TOO_LARGE')
                expect(exists(big.key)).toBe(false)
                expect(good.every((s) => exists(s.imageKey))).toBe(true) // the valid uploads are never deleted
                expect((await adminSettings(admin)).hero.slides).toEqual([])
            })

            it.each([
                ['application/pdf', 'application/pdf'],
                ['image/gif', 'image/gif'],
                ['no content type', null],
            ])('rejects an object stored as %s and deletes it', async (_label, contentType) => {
                const image = await uploadSettingsImage(admin)
                fakeFileStorage.simulateUpload(image.key, {sizeBytes: 100, contentType})

                const {response} = await withKey(image.key)

                expectError(response, 400, 'FILE_TYPE_NOT_ALLOWED')
                expect(exists(image.key)).toBe(false)
            })

            it('accepts an object of exactly 5 MB and a content type with another case', async () => {
                const exact = await uploadSettingsImage(admin, {sizeBytes: 5 * MB})
                const cased = await uploadSettingsImage(admin)
                fakeFileStorage.simulateUpload(cased.key, {sizeBytes: 100, contentType: 'IMAGE/PNG; foo=bar'})
                const third = await uploadSettingsImage(admin)

                const res = await putHero(admin, [exact, cased, third].map((t, i) => slideInput(t.key, {title: `S${i}`})))

                expect(res.statusCode).toBe(200)
            })

            it('does not delete the images of the current hero when the update is rejected', async () => {
                const {hero} = await setHero(admin)
                const {slides} = await uploadSlides(admin, 2)

                expectError(await putHero(admin, [...slides, slideInput('settings/2030/01/missing.png')]), 404, 'FILE_NOT_FOUND')

                for (const slide of hero.slides) expect(exists(slide.imageKey)).toBe(true)
            })
        })
    })

    describe('DELETE /admin/settings/hero: reset', () => {
        it('clears the slides, deletes all their images and returns an empty hero', async () => {
            const {hero} = await setHero(admin, 4)

            const res = await admin.delete(HERO_URL)

            expectOk(res, 200, 'SETTINGS_HERO_RESET_SUCCESS')
            expect(res.json().data).toEqual({hero: {slides: []}})
            expect(await publicSettings(anonymous)).toEqual({hero: {slides: []}})
            for (const slide of hero.slides) expect(exists(slide.imageKey)).toBe(false)
        })

        it('succeeds when there is nothing to reset, also when repeated', async () => {
            for (let i = 0; i < 2; i++) {
                const res = await admin.delete(HERO_URL)

                expect(res.statusCode).toBe(200)
                expect(res.json().data).toEqual({hero: {slides: []}})
            }
        })

        it('keeps the reset even when the files cannot be deleted', async () => {
            const {hero} = await setHero(admin)
            fakeFileStorage.failDeletes = new Error('storage down')

            const res = await admin.delete(HERO_URL)

            expect(res.statusCode).toBe(200)
            expect((await adminSettings(admin)).hero.slides).toEqual([])
            for (const slide of hero.slides) expect(exists(slide.imageKey)).toBe(true)
        })

        it('does not delete uploaded images that no slide uses', async () => {
            const unused = await uploadSettingsImage(admin)
            await setHero(admin)

            await admin.delete(HERO_URL)

            expect(exists(unused.key)).toBe(true)
        })

        it('allows setting a new hero afterwards', async () => {
            await setHero(admin)
            await admin.delete(HERO_URL)

            const {hero} = await setHero(admin, 3)

            expect((await adminSettings(admin)).hero.slides).toEqual(hero.slides)
        })

        it('replaces the old single-image route, which no longer exists', async () => {
            const res = await admin.delete(`${HERO_URL}/image`)

            expect(res.statusCode).toBe(404)
        })
    })

    describe('GET /admin/settings', () => {
        it('returns the slides with their keys and URLs', async () => {
            const {hero} = await setHero(admin)

            const res = await admin.get('/admin/settings')

            expectOk(res, 200, 'SETTINGS_ADMIN_GET_SUCCESS')
            expect(res.json().data).toEqual({hero})
            for (const slide of res.json().data.hero.slides) expect(slide).toEqual(expect.objectContaining({imageKey: expect.any(String), imageUrl: expect.any(String)}))
        })
    })

    describe('persistence and concurrency', () => {
        it('keeps the hero across requests and sessions and shows every change immediately', async () => {
            const {hero: first} = await setHero(admin)
            const otherAdmin = (await createUserSession(ctx, UserRole.ADMIN)).api
            expect((await adminSettings(otherAdmin)).hero).toEqual(first)

            const {slides} = await uploadSlides(otherAdmin, 3, (i) => ({title: `By other ${i}`}))
            await putHero(otherAdmin, slides)

            expect((await publicSettings(anonymous)).hero.slides.map((s) => s.title)).toEqual(['By other 0', 'By other 1', 'By other 2'])
        })

        it('is last-write-wins when two admins save at the same time (the list is replaced, never mixed)', async () => {
            const otherAdmin = (await createUserSession(ctx, UserRole.ADMIN)).api
            const [a, b] = [await uploadSlides(admin, 3, (i) => ({title: `A${i}`})), await uploadSlides(otherAdmin, 4, (i) => ({title: `B${i}`}))]

            await Promise.all([putHero(admin, a.slides), putHero(otherAdmin, b.slides)])

            const titles = (await adminSettings(admin)).hero.slides.map((s) => s.title)
            expect([['A0', 'A1', 'A2'], ['B0', 'B1', 'B2', 'B3']]).toContainEqual(titles)
        })
    })

    describe('access control', () => {
        it('needs an admin for every admin route, and the CSRF header for writes', async () => {
            const shopper = (await createUserSession(ctx)).api
            const noCsrf = apiWithoutCsrf(ctx.app, adminSession.session)
            const {slides} = await uploadSlides(admin, 3)
            const calls: ['GET' | 'POST' | 'PUT' | 'DELETE', string, unknown?][] = [
                ['GET', '/admin/settings'],
                ['POST', UPLOAD_URL, {contentType: 'image/png', sizeBytes: 10}],
                ['PUT', HERO_URL, {slides}],
                ['DELETE', HERO_URL],
            ]

            for (const [method, url, body] of calls) {
                expect([401, 403]).toContain((await anonymous.request(method, url, body)).statusCode)
                expect((await shopper.request(method, url, body)).statusCode).toBe(403)
                if (method !== 'GET') expect([401, 403]).toContain((await noCsrf.request(method, url, body)).statusCode)
            }

            expect(await adminSettings(admin)).toEqual({hero: {slides: []}}) // nothing was changed
            for (const slide of slides) expect(exists(slide.imageKey)).toBe(true)
        })

        it('authorises before validating the body', async () => {
            const invalidBody = {slides: []}

            expect([401, 403]).toContain((await anonymous.put(HERO_URL, invalidBody)).statusCode)
            expect((await (await createUserSession(ctx)).api.put(HERO_URL, invalidBody)).statusCode).toBe(403)
            expectValidationError(await admin.put(HERO_URL, invalidBody))
        })

        it('rejects the old admin session after logout', async () => {
            const session = await createUserSession(ctx, UserRole.ADMIN)
            expect((await session.api.post('/auth/logout')).statusCode).toBe(200)
            const {slides} = await uploadSlides(admin, 3)

            expect([401, 403]).toContain((await session.api.get('/admin/settings')).statusCode)
            expect([401, 403]).toContain((await session.api.put(HERO_URL, {slides})).statusCode)
            expect(await publicSettings(anonymous)).toEqual({hero: {slides: []}})
        })
    })
})