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
    FA_GUIDE,
    FA_GUIDE_SLUG,
    HOUR,
    MB,
    UPLOAD_URL,
    adminPost,
    blogTracker,
    createPost,
    iso,
    postBody,
    publishOk,
    publishPost,
    uploadBlogImage,
    words,
} from './blog-test.util'

describe('Admin blog (e2e)', () => {
    let ctx: TestContext
    let adminSession: UserSession
    let admin: Api
    let anonymous: Api
    let posts: ReturnType<typeof blogTracker>
    const exists = (key: string) => fakeFileStorage.objects.has(key)
    const edit = (id: string, body: Record<string, unknown>) => admin.patch(`/admin/blog/posts/${id}`, body)
    const create = (body: Record<string, unknown>) => admin.post('/admin/blog/posts', body)

    beforeAll(async () => {
        ctx = await testContextE2e()
        adminSession = await createUserSession(ctx, UserRole.ADMIN)
        admin = adminSession.api
        anonymous = anonymousApi(ctx.app)
        posts = blogTracker(admin)
    })

    afterEach(async () => {
        fakeFileStorage.failDeletes = null
        await posts.cleanup()
    })

    describe('POST /admin/blog/images/upload-url', () => {
        it('returns a presigned target in the blog folder, whose public URL goes into the text', async () => {
            const res = await admin.post(UPLOAD_URL, {contentType: 'image/png', sizeBytes: 5000})

            expectOk(res, 200, 'BLOG_UPLOAD_URL_SUCCESS')
            const data = res.json().data
            expect(data).toEqual({
                key: expect.stringMatching(/^blog\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.png$/),
                method: 'POST',
                fields: {},
                uploadUrl: expect.stringContaining(data.key),
                headers: {'Content-Type': 'image/png', 'Cache-Control': expect.any(String)},
                expiresInSeconds: expect.any(Number),
                publicUrl: cdnUrl(data.key),
            })
        })

        it.each([['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp']])('accepts %s (.%s) up to 5 MB', async (contentType, ext) => {
            const res = await admin.post(UPLOAD_URL, {contentType, sizeBytes: 5 * MB})

            expect(res.statusCode).toBe(200)
            expect(res.json().data.key.endsWith(`.${ext}`)).toBe(true)
        })

        it.each([
            ['an unsupported type', {contentType: 'image/gif', sizeBytes: 10}],
            ['a document type', {contentType: 'application/pdf', sizeBytes: 10}],
            ['a missing type', {sizeBytes: 10}],
            ['a missing size', {contentType: 'image/png'}],
            ['a zero size', {contentType: 'image/png', sizeBytes: 0}],
            ['a size over 5 MB', {contentType: 'image/png', sizeBytes: 5 * MB + 1}],
            ['a fractional size', {contentType: 'image/png', sizeBytes: 1.5}],
            ['an empty body', {}],
        ])('rejects %s', async (_label, body) => {
            expectValidationError(await admin.post(UPLOAD_URL, body))
        })
    })

    describe('POST /admin/blog/posts', () => {
        it('creates a draft from a title alone, with every derived field', async () => {
            const res = await create({title: 'Hello World'})
            await admin.delete(`/admin/blog/posts/${res.json().data.id}`)

            expectOk(res, 201, 'BLOG_CREATE_SUCCESS')
            expect(res.json().data).toEqual({
                id: expect.any(String),
                title: 'Hello World',
                slug: 'hello-world',
                contentMarkdown: '',
                contentHtml: '',
                excerpt: '',
                readingMinutes: 1,
                coverImageKey: null,
                coverImageUrl: null,
                tags: [],
                keywords: [],
                metaTitle: null,
                metaDescription: null,
                status: 'draft',
                publishedAt: null,
                createdBy: adminSession.userId,
                updatedBy: null,
                createdAt: expect.any(String),
                updatedAt: expect.any(String),
            })
        })

        it('stores every field and renders the content', async () => {
            const cover = await uploadBlogImage(admin)

            const post = await posts.create({
                title: 'Full post', slug: 'full-post-slug', contentMarkdown: '# Heading\n\nSome **bold** words.',
                coverImageKey: cover.key, tags: ['shoes', 'care'], keywords: ['buy shoes', 'leather'],
                metaTitle: 'Meta title', metaDescription: 'Meta description',
            })

            expect(post).toMatchObject({
                slug: 'full-post-slug', coverImageKey: cover.key, coverImageUrl: cover.publicUrl, tags: ['shoes', 'care'],
                keywords: ['buy shoes', 'leather'], metaTitle: 'Meta title', metaDescription: 'Meta description', status: 'draft',
            })
            expect(post.contentMarkdown).toBe('# Heading\n\nSome **bold** words.')
            expect(post.contentHtml).toContain('<h1>Heading</h1>')
            expect(post.contentHtml).toContain('<strong>bold</strong>')
            expect(post.excerpt).toBe('Heading Some bold words.')
            expect(await adminPost(admin, post.id)).toEqual(post)
        })

        it('trims the title and normalises Arabic letters to Persian in text fields', async () => {
            const post = await posts.create({title: `  ${AR_NAME}  `, tags: [AR_NAME], keywords: [AR_NAME], metaTitle: AR_NAME, metaDescription: AR_NAME})

            expect(post).toMatchObject({title: FA_NAME, tags: [FA_NAME], keywords: [FA_NAME], metaTitle: FA_NAME, metaDescription: FA_NAME})
        })

        describe('the slug', () => {
            it.each([
                ['Hello World', 'hello-world'],
                ['  Spaces   and -- dashes  ', 'spaces-and-dashes'],
                ['C++ & Rust!', 'c-rust'],
                ['Under_score here', 'under-score-here'],
                ['Title 2030: The Plan', 'title-2030-the-plan'],
                ['UPPER Case', 'upper-case'],
                ['Size \u06F4\u06F0 guide', 'size-40-guide'], // Persian digits become Latin digits
                [FA_GUIDE, FA_GUIDE_SLUG], // Persian letters stay
            ])('is generated from the title %p as %p', async (title, slug) => {
                expect((await posts.create({title})).slug).toBe(slug)
            })

            it('converts Arabic letters of a title to Persian ones', async () => {
                expect((await posts.create({title: AR_NAME})).slug).not.toMatch(/[\u064A\u0643]/)
            })

            it('is cut to 120 characters without a dangling dash', async () => {
                const post = await posts.create({title: 'abcd '.repeat(39).trim()})

                expect(post.slug.length).toBeLessThanOrEqual(120)
                expect(post.slug.endsWith('-')).toBe(false)
                expect(post.slug.startsWith('abcd-abcd')).toBe(true)
            })

            it('uses a given slug, lowercased and trimmed, also a Persian one', async () => {
                expect((await posts.create({slug: '  My-Custom-Slug  '})).slug).toBe('my-custom-slug')
                expect((await posts.create({slug: FA_GUIDE_SLUG})).slug).toBe(FA_GUIDE_SLUG)
            })

            it('adds -2, -3 to a generated slug that is taken', async () => {
                const [a, b, c] = [await posts.create({title: 'Same Title'}), await posts.create({title: 'Same Title'}), await posts.create({title: 'Same title'})]

                expect([a.slug, b.slug, c.slug]).toEqual(['same-title', 'same-title-2', 'same-title-3'])
            })

            it('adds a suffix when a generated slug collides with a chosen one', async () => {
                await posts.create({slug: 'taken-title'})

                expect((await posts.create({title: 'Taken Title'})).slug).toBe('taken-title-2')
            })

            it('rejects a chosen slug that is taken (case-insensitively) and creates nothing', async () => {
                const first = await posts.create({slug: 'chosen-slug'})

                for (const slug of ['chosen-slug', 'CHOSEN-Slug', '  chosen-slug  ']) {
                    expectError(await create(postBody({slug})), 409, 'BLOG_SLUG_TAKEN')
                }
                expect((await admin.get('/admin/blog/posts')).json().data.items.map((i: any) => i.id)).toEqual([first.id])
            })

            it('frees a slug when its post is deleted', async () => {
                const first = await createPost(admin, {slug: 'reusable'})
                await admin.delete(`/admin/blog/posts/${first.id}`)

                expect((await posts.create({slug: 'reusable'})).slug).toBe('reusable')
            })

            it('answers 400 BLOG_POST_INVALID when a title yields no slug at all', async () => {
                expectError(await create(postBody({title: '!!! ???'})), 400, 'BLOG_POST_INVALID')
            })

            it.each([
                ['a space', 'has space'],
                ['an underscore', 'under_score'],
                ['a leading dash', '-lead'],
                ['a trailing dash', 'trail-'],
                ['a double dash', 'double--dash'],
                ['a slash', 'a/b'],
                ['a dot', 'a.b'],
                ['an empty value', ''],
                ['a blank value', '   '],
                ['121 characters', 'a'.repeat(121)],
            ])('rejects a chosen slug with %s', async (_label, slug) => {
                expectValidationError(await create(postBody({slug})))
            })

            it('accepts exactly 120 characters', async () => {
                expect((await posts.create({slug: 'a'.repeat(120)})).slug).toHaveLength(120)
            })

            it('lets only one of two parallel posts take a chosen slug', async () => {
                const results = await Promise.all([create(postBody({slug: 'race-slug'})), create(postBody({slug: 'race-slug'}))])

                expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409])
                await admin.delete(`/admin/blog/posts/${results.find((r) => r.statusCode === 201)!.json().data.id}`)
            })

            it('never creates two posts with the same slug when the same title is posted in parallel', async () => {
                const results = await Promise.all(Array.from({length: 3}, () => create(postBody({title: 'Parallel Title'}))))

                const created = results.filter((r) => r.statusCode === 201).map((r) => r.json().data)
                results.filter((r) => r.statusCode !== 201).forEach((r) => expectError(r, 409, 'BLOG_SLUG_TAKEN'))
                expect(created.length).toBeGreaterThanOrEqual(1)
                expect(new Set(created.map((p) => p.slug)).size).toBe(created.length)
                for (const post of created) await admin.delete(`/admin/blog/posts/${post.id}`)
            })
        })

        describe('tags and keywords', () => {
            it('trims, collapses spaces and removes repeated values, keeping the order', async () => {
                const post = await posts.create({tags: ['shoes', ' care  tips ', 'shoes', 'care tips'], keywords: ['a', 'a ', 'b']})

                expect(post.tags).toEqual(['shoes', 'care tips'])
                expect(post.keywords).toEqual(['a', 'b'])
            })

            it('treats tags as case sensitive', async () => {
                expect((await posts.create({tags: ['Shoes', 'shoes']})).tags).toEqual(['Shoes', 'shoes'])
            })

            it('accepts 10 tags of 30 characters and 15 keywords of 40 characters', async () => {
                const post = await posts.create({
                    tags: Array.from({length: 10}, (_, i) => `${'t'.repeat(29)}${i}`),
                    keywords: Array.from({length: 15}, (_, i) => 'k'.repeat(30) + String(i).padStart(2, '0')),
                })

                expect(post.tags).toHaveLength(10)
                expect(post.keywords).toHaveLength(15)
            })

            it.each([
                ['11 tags', {tags: Array.from({length: 11}, (_, i) => `t${i}`)}],
                ['a tag over 30 characters', {tags: ['t'.repeat(31)]}],
                ['an empty tag', {tags: ['']}],
                ['16 keywords', {keywords: Array.from({length: 16}, (_, i) => `k${i}`)}],
                ['a keyword over 40 characters', {keywords: ['k'.repeat(41)]}],
                ['tags that are not an array', {tags: 'shoes'}],
            ])('rejects %s', async (_label, body) => {
                expectValidationError(await create(postBody(body)))
            })
        })

        describe('the cover image', () => {
            it('checks that the cover really was uploaded, and creates nothing when it was not', async () => {
                expectError(await create(postBody({coverImageKey: 'blog/2030/01/missing.png'})), 404, 'FILE_NOT_FOUND')

                expect((await admin.get('/admin/blog/posts')).json().data.items).toEqual([])
            })

            it.each([
                ['another folder', 'stories/2030/01/a.png'],
                ['a folder that only starts like the blog folder', 'blogX/2030/01/a.png'],
                ['a path traversal', 'blog/../secret.png'],
                ['no folder', 'a.png'],
            ])('rejects a cover in %s even if the object exists, and leaves it alone', async (_label, key) => {
                fakeFileStorage.simulateUpload(key, {sizeBytes: 100, contentType: 'image/png'})

                expectError(await create(postBody({coverImageKey: key})), 404, 'FILE_NOT_FOUND')

                expect(exists(key)).toBe(true)
            })

            it('rejects an object over 5 MB and one of the wrong type, and deletes them', async () => {
                const [big, pdf] = [await uploadBlogImage(admin), await uploadBlogImage(admin)]
                fakeFileStorage.simulateUpload(big.key, {sizeBytes: 5 * MB + 1, contentType: 'image/webp'})
                fakeFileStorage.simulateUpload(pdf.key, {sizeBytes: 100, contentType: 'application/pdf'})

                expectError(await create(postBody({coverImageKey: big.key})), 400, 'FILE_TOO_LARGE')
                expectError(await create(postBody({coverImageKey: pdf.key})), 400, 'FILE_TYPE_NOT_ALLOWED')

                expect([exists(big.key), exists(pdf.key)]).toEqual([false, false])
            })

            it('accepts null and rejects an empty or too long key', async () => {
                expect((await posts.create({coverImageKey: null})).coverImageKey).toBeNull()
                expectValidationError(await create(postBody({coverImageKey: ''})))
                expectValidationError(await create(postBody({coverImageKey: `blog/${'k'.repeat(260)}`})))
            })
        })

        describe('the content', () => {
            it('accepts 200000 characters and rejects one more', async () => {
                expect((await posts.create({contentMarkdown: 'a'.repeat(200_000)})).contentMarkdown).toHaveLength(200_000)
                expectValidationError(await create(postBody({contentMarkdown: 'a'.repeat(200_001)})))
            })

            it('keeps the Markdown exactly as written, even with raw HTML, and stores only safe HTML', async () => {
                const markdown = 'Hello <script>alert(1)</script> world'

                const post = await posts.create({contentMarkdown: markdown})

                expect(post.contentMarkdown).toBe(markdown)
                expect(post.contentHtml).not.toMatch(/<script/i)
            })
        })

        const valid = () => postBody()
        it.each([
            ['a missing title', () => omit(valid(), 'title')],
            ['a blank title', () => ({...valid(), title: '   '})],
            ['a title over 200 characters', () => ({...valid(), title: 't'.repeat(201)})],
            ['a numeric title', () => ({...valid(), title: 12})],
            ['non-string content', () => ({...valid(), contentMarkdown: 12})],
            ['a metaTitle over 70 characters', () => ({...valid(), metaTitle: 'm'.repeat(71)})],
            ['an empty metaTitle', () => ({...valid(), metaTitle: ''})],
            ['a metaDescription over 300 characters', () => ({...valid(), metaDescription: 'd'.repeat(301)})],
            ['an empty body', () => ({})],
        ])('rejects %s', async (_label, build) => {
            expectValidationError(await create(build()))
        })

        it('accepts the maximum lengths of title and meta fields', async () => {
            const post = await posts.create({title: 't'.repeat(200), slug: 'max-lengths', metaTitle: 'm'.repeat(70), metaDescription: 'd'.repeat(300)})

            expect([post.title.length, post.metaTitle.length, post.metaDescription.length]).toEqual([200, 70, 300])
        })
    })

    describe('PATCH /admin/blog/posts/:id', () => {
        it('edits fields independently and records who and when', async () => {
            const post = await posts.create({title: 'Original', tags: ['a'], metaTitle: 'Meta'})
            await sleep(10)

            const res = await edit(post.id, {title: 'Renamed', tags: ['b', 'c'], keywords: ['k1'], metaDescription: 'Description'})

            expectOk(res, 200, 'BLOG_EDIT_SUCCESS')
            expect(res.json().data).toMatchObject({
                id: post.id, title: 'Renamed', slug: post.slug, tags: ['b', 'c'], keywords: ['k1'], metaTitle: 'Meta',
                metaDescription: 'Description', status: 'draft', createdAt: post.createdAt, createdBy: adminSession.userId, updatedBy: adminSession.userId,
            })
            expect(new Date(res.json().data.updatedAt).getTime()).toBeGreaterThan(new Date(post.updatedAt).getTime())
            expect(await adminPost(admin, post.id)).toEqual(res.json().data)
        })

        it('replaces a list as a whole and clears it with an empty list', async () => {
            const post = await posts.create({tags: ['a', 'b'], keywords: ['k']})

            expect((await edit(post.id, {tags: ['c']})).json().data.tags).toEqual(['c'])
            expect((await edit(post.id, {tags: [], keywords: []})).json().data).toMatchObject({tags: [], keywords: []})
        })

        it('clears metaTitle, metaDescription and the cover with null', async () => {
            const cover = await uploadBlogImage(admin)
            const post = await posts.create({metaTitle: 'T', metaDescription: 'D', coverImageKey: cover.key})

            const res = await edit(post.id, {metaTitle: null, metaDescription: null, coverImageKey: null})

            expect(res.json().data).toMatchObject({metaTitle: null, metaDescription: null, coverImageKey: null, coverImageUrl: null})
        })

        it('renders the new content and recalculates excerpt and reading time, but keeps title and slug', async () => {
            const post = await posts.create({title: 'Stable', contentMarkdown: 'short'})
            expect(post).toMatchObject({excerpt: 'short', readingMinutes: 1})

            const res = await edit(post.id, {contentMarkdown: `# New\n\n${words(401)}`})

            expect(res.json().data).toMatchObject({title: 'Stable', slug: post.slug, readingMinutes: 3})
            expect(res.json().data.contentHtml).toContain('<h1>New</h1>')
            expect(res.json().data.excerpt.startsWith('New word word')).toBe(true)
        })

        it('does not render again when the content is not part of the edit', async () => {
            const post = await posts.create({contentMarkdown: '**kept**'})

            const res = await edit(post.id, {title: 'Only a title'})

            expect(res.json().data).toMatchObject({contentMarkdown: '**kept**', contentHtml: post.contentHtml, excerpt: post.excerpt})
        })

        it('does not change the status or the publish date of a published post', async () => {
            const post = await posts.published({title: 'Live'})

            const res = await edit(post.id, {title: 'Live, edited'})

            expect(res.json().data).toMatchObject({status: 'published', publishedAt: post.publishedAt})
        })

        describe('the slug', () => {
            it('can be changed, and the old one is free again', async () => {
                const post = await posts.create({slug: 'old-slug'})

                expect((await edit(post.id, {slug: 'New-Slug'})).json().data.slug).toBe('new-slug')
                expect((await posts.create({slug: 'old-slug'})).slug).toBe('old-slug')
            })

            it('accepts the slug the post already has', async () => {
                const post = await posts.create({slug: 'same-slug'})

                expect((await edit(post.id, {slug: 'same-slug', title: 'Same slug, new title'})).statusCode).toBe(200)
            })

            it('rejects a slug used by another post and changes nothing', async () => {
                const [a, b] = [await posts.create({slug: 'slug-a'}), await posts.create({slug: 'slug-b'})]

                expectError(await edit(b.id, {slug: 'slug-a', title: 'Nope'}), 409, 'BLOG_SLUG_TAKEN')

                expect(await adminPost(admin, b.id)).toMatchObject({slug: 'slug-b', title: b.title})
                expect((await adminPost(admin, a.id)).slug).toBe('slug-a')
            })

            it.each([['has space'], ['under_score'], ['-lead'], ['a'.repeat(121)]])('rejects the slug %p', async (slug) => {
                const post = await posts.create()

                expectValidationError(await edit(post.id, {slug}))
            })
        })

        describe('the cover', () => {
            it('replaces the cover, checks the new one and deletes the old file', async () => {
                const [first, second] = [await uploadBlogImage(admin), await uploadBlogImage(admin)]
                const post = await posts.create({coverImageKey: first.key})

                const res = await edit(post.id, {coverImageKey: second.key})

                expect(res.json().data).toMatchObject({coverImageKey: second.key, coverImageUrl: second.publicUrl})
                expect(exists(first.key)).toBe(false)
                expect(exists(second.key)).toBe(true)
            })

            it('deletes the file when the cover is cleared', async () => {
                const cover = await uploadBlogImage(admin)
                const post = await posts.create({coverImageKey: cover.key})

                await edit(post.id, {coverImageKey: null})

                expect(exists(cover.key)).toBe(false)
            })

            it('does not check the same cover again, and keeps the file', async () => {
                const cover = await uploadBlogImage(admin)
                const post = await posts.create({coverImageKey: cover.key})
                fakeFileStorage.objects.delete(cover.key) // gone from the bucket

                const res = await edit(post.id, {coverImageKey: cover.key, title: 'Same cover'})

                expect(res.statusCode).toBe(200)
            })

            it('keeps the old cover when the new one is rejected', async () => {
                const cover = await uploadBlogImage(admin)
                const post = await posts.create({coverImageKey: cover.key})

                expectError(await edit(post.id, {coverImageKey: 'blog/2030/01/missing.png', title: 'Nope'}), 404, 'FILE_NOT_FOUND')

                expect(exists(cover.key)).toBe(true)
                expect(await adminPost(admin, post.id)).toMatchObject({coverImageKey: cover.key, title: post.title})
            })

            it('keeps the edit even when the old file cannot be deleted', async () => {
                const [first, second] = [await uploadBlogImage(admin), await uploadBlogImage(admin)]
                const post = await posts.create({coverImageKey: first.key})
                fakeFileStorage.failDeletes = new Error('storage down')

                const res = await edit(post.id, {coverImageKey: second.key})

                expect(res.statusCode).toBe(200)
                expect((await adminPost(admin, post.id)).coverImageKey).toBe(second.key)
                expect(exists(first.key)).toBe(true) // left behind, only logged
            })
        })

        it('rejects content over 200000 characters', async () => {
            const post = await posts.create()

            expectValidationError(await edit(post.id, {contentMarkdown: 'a'.repeat(200_001)}))
        })

        it.each([
            ['an empty body', {}],
            ['only unknown fields', {foo: 1}],
            ['a blank title', {title: ' '}],
            ['a title over 200 characters', {title: 't'.repeat(201)}],
            ['11 tags', {tags: Array.from({length: 11}, (_, i) => `t${i}`)}],
            ['16 keywords', {keywords: Array.from({length: 16}, (_, i) => `k${i}`)}],
            ['a metaTitle over 70 characters', {metaTitle: 'm'.repeat(71)}],
            ['an empty metaDescription', {metaDescription: ''}],
            ['an empty cover key', {coverImageKey: ''}],
        ])('rejects %s and changes nothing', async (_label, body) => {
            const post = await posts.create({tags: ['keep']})

            expectValidationError(await edit(post.id, body))

            expect(await adminPost(admin, post.id)).toEqual(post)
        })

        it('answers 404 for an unknown post and 400 for a malformed id', async () => {
            expectError(await edit(randomId(), {title: 'x'}), 404, 'BLOG_POST_NOT_FOUND')
            expectValidationError(await edit('not-a-uuid', {title: 'x'}))
        })
    })

    describe('publishing', () => {
        it('publishes now by default and shows it publicly', async () => {
            const post = await posts.create({title: 'Going live'})
            const before = Date.now()

            const res = await publishPost(admin, post.id)

            expectOk(res, 200, 'BLOG_PUBLISH_SUCCESS')
            expect(res.json().data).toMatchObject({status: 'published', updatedBy: adminSession.userId})
            expect(new Date(res.json().data.publishedAt).getTime()).toBeGreaterThanOrEqual(before - 1000)
            expect((await anonymous.get(`/blog/posts/${post.slug}`)).statusCode).toBe(200)
        })

        it('uses a given date, converted to UTC, also a date in the past', async () => {
            const post = await posts.create()

            expect((await publishOk(admin, post.id, '2020-01-01T00:00:00+03:30')).publishedAt).toBe('2019-12-31T20:30:00.000Z')
        })

        it('schedules a post for a future date: published for admins, hidden from readers until then', async () => {
            const post = await posts.create({title: 'Scheduled'})

            const published = await publishOk(admin, post.id, iso(2 * HOUR))

            expect(published.status).toBe('published')
            expect((await adminPost(admin, post.id)).status).toBe('published')
            expect((await anonymous.get(`/blog/posts/${post.slug}`)).statusCode).toBe(404)
            expect((await anonymous.get('/blog/posts')).json().data.items).toEqual([])
        })

        it('can publish again with a new date', async () => {
            const post = await posts.create()
            await publishOk(admin, post.id, iso(-3 * HOUR))

            const again = await publishOk(admin, post.id, iso(-HOUR))

            expect(new Date(again.publishedAt).getTime()).toBeGreaterThan(Date.now() - 2 * HOUR)
        })

        it.each([[''], ['   '], ['\n\n']])('refuses to publish a post whose content is %p', async (contentMarkdown) => {
            const post = await posts.create({contentMarkdown})

            expectError(await publishPost(admin, post.id), 409, 'BLOG_POST_NOT_PUBLISHABLE')

            expect((await adminPost(admin, post.id)).status).toBe('draft')
        })

        it.each([
            ['a date without a time', '2030-01-01'],
            ['a date without an offset', '2030-01-01T00:00:00'],
            ['text', 'tomorrow'],
        ])('rejects %s as the publish date', async (_label, publishedAt) => {
            const post = await posts.create()

            expectValidationError(await admin.post(`/admin/blog/posts/${post.id}/publish`, {publishedAt}))
        })

        it('unpublishes: back to a draft with no date, gone from the public site', async () => {
            const post = await posts.published({title: 'Taken down'})

            const res = await admin.post(`/admin/blog/posts/${post.id}/unpublish`)

            expectOk(res, 200, 'BLOG_UNPUBLISH_SUCCESS')
            expect(res.json().data).toMatchObject({status: 'draft', publishedAt: null})
            expect((await anonymous.get(`/blog/posts/${post.slug}`)).statusCode).toBe(404)
        })

        it('can unpublish a draft or a scheduled post, and publish again afterwards', async () => {
            const draft = await posts.create()
            expect((await admin.post(`/admin/blog/posts/${draft.id}/unpublish`)).json().data.status).toBe('draft')

            await publishOk(admin, draft.id, iso(2 * HOUR))
            expect((await admin.post(`/admin/blog/posts/${draft.id}/unpublish`)).json().data.publishedAt).toBeNull()
            expect((await publishPost(admin, draft.id)).statusCode).toBe(200)
        })

        it('answers 404 for an unknown post and 400 for a malformed id', async () => {
            expectError(await publishPost(admin, randomId()), 404, 'BLOG_POST_NOT_FOUND')
            expectError(await admin.post(`/admin/blog/posts/${randomId()}/unpublish`), 404, 'BLOG_POST_NOT_FOUND')
            expectValidationError(await publishPost(admin, 'not-a-uuid'))
        })
    })

    describe('DELETE /admin/blog/posts/:id', () => {
        it('deletes the post, its cover and the images used in its content', async () => {
            const [cover, inText, inText2] = [await uploadBlogImage(admin), await uploadBlogImage(admin), await uploadBlogImage(admin)]
            const markdown = `![a](${cdnUrl(inText.key)})\n\n![b](${cdnUrl(inText2.key)}?w=100)\n\n![again](${cdnUrl(inText.key)})`
            const post = await createPost(admin, {coverImageKey: cover.key, contentMarkdown: markdown, title: 'With images'})

            const res = await admin.delete(`/admin/blog/posts/${post.id}`)

            expectOk(res, 200, 'BLOG_DELETE_SUCCESS')
            expect(res.json().data).toBeNull()
            expect([exists(cover.key), exists(inText.key), exists(inText2.key)]).toEqual([false, false, false])
            expectError(await admin.get(`/admin/blog/posts/${post.id}`), 404, 'BLOG_POST_NOT_FOUND')
            expect((await anonymous.get(`/blog/posts/${post.slug}`)).statusCode).toBe(404)
        })

        it('leaves uploaded images that the post does not use, and never touches foreign images', async () => {
            const unused = await uploadBlogImage(admin)
            const post = await createPost(admin, {contentMarkdown: '![x](https://evil.example/a.png)'})

            await admin.delete(`/admin/blog/posts/${post.id}`)

            expect(exists(unused.key)).toBe(true)
        })

        it('does not delete images of other posts', async () => {
            const [shared, other] = [await uploadBlogImage(admin), await uploadBlogImage(admin)]
            const keep = await posts.create({coverImageKey: other.key})
            const gone = await createPost(admin, {contentMarkdown: `![x](${cdnUrl(shared.key)})`})

            await admin.delete(`/admin/blog/posts/${gone.id}`)

            expect(exists(other.key)).toBe(true)
            expect((await adminPost(admin, keep.id)).coverImageKey).toBe(other.key)
        })

        it('keeps the deletion even when the files cannot be deleted', async () => {
            const cover = await uploadBlogImage(admin)
            const post = await createPost(admin, {coverImageKey: cover.key})
            fakeFileStorage.failDeletes = new Error('storage down')

            expect((await admin.delete(`/admin/blog/posts/${post.id}`)).statusCode).toBe(200)

            expectError(await admin.get(`/admin/blog/posts/${post.id}`), 404, 'BLOG_POST_NOT_FOUND')
            expect(exists(cover.key)).toBe(true)
        })

        it('does not delete an image that was removed from the text earlier (it stays in storage)', async () => {
            const image = await uploadBlogImage(admin)
            const post = await createPost(admin, {contentMarkdown: `![x](${cdnUrl(image.key)})`})
            await edit(post.id, {contentMarkdown: 'No image any more'})

            await admin.delete(`/admin/blog/posts/${post.id}`)

            expect(exists(image.key)).toBe(true)
        })

        it('works for published and scheduled posts, and answers 404 when deleting twice', async () => {
            const post = await createPost(admin)
            await publishOk(admin, post.id, iso(2 * HOUR))

            expect((await admin.delete(`/admin/blog/posts/${post.id}`)).statusCode).toBe(200)
            expectError(await admin.delete(`/admin/blog/posts/${post.id}`), 404, 'BLOG_POST_NOT_FOUND')
            expectValidationError(await admin.delete('/admin/blog/posts/not-a-uuid'))
        })
    })

    describe('GET /admin/blog/posts/:id and the admin list', () => {
        const list = async (params: Record<string, any> = {}) => {
            const res = await admin.get(`/admin/blog/posts${qs({pageSize: 50, ...params})}`)
            expectOk(res, 200, 'BLOG_ADMIN_LIST_SUCCESS')
            return res.json().data.items as any[]
        }

        it('returns one post with everything, whatever its status', async () => {
            const post = await posts.create({tags: ['a']})

            const res = await admin.get(`/admin/blog/posts/${post.id}`)

            expectOk(res, 200, 'BLOG_ADMIN_GET_SUCCESS')
            expect(res.json().data).toEqual(post)
        })

        it('answers 404 for an unknown post and 400 for a malformed id', async () => {
            expectError(await admin.get(`/admin/blog/posts/${randomId()}`), 404, 'BLOG_POST_NOT_FOUND')
            expectValidationError(await admin.get('/admin/blog/posts/not-a-uuid'))
        })

        it('lists drafts, scheduled and published posts as light items (no content), most recently edited first', async () => {
            const draft = await posts.create({title: 'a draft'})
            await sleep(10)
            const live = await posts.published({title: 'b live'})
            await sleep(10)
            const scheduled = await posts.create({title: 'c scheduled'})
            await publishOk(admin, scheduled.id, iso(3 * HOUR))

            const items = await list()

            expect(items.map((i) => i.id)).toEqual([scheduled.id, live.id, draft.id])
            expect(items.map((i) => i.status)).toEqual(['published', 'published', 'draft'])
            expect(items[2]).toEqual({
                id: draft.id, title: 'a draft', slug: draft.slug, excerpt: draft.excerpt, readingMinutes: 1, coverImageUrl: null,
                tags: [], status: 'draft', publishedAt: null, createdAt: draft.createdAt, updatedAt: draft.updatedAt,
            })
            for (const item of items) {
                expect(item).not.toHaveProperty('contentMarkdown')
                expect(item).not.toHaveProperty('contentHtml')
            }
        })

        it('moves an edited post to the top', async () => {
            const [first, second] = [await posts.create({title: 'first'}), await posts.create({title: 'second'})]
            await sleep(10)

            await edit(first.id, {title: 'first, edited'})

            expect((await list()).map((i) => i.id)).toEqual([first.id, second.id])
        })

        it('filters by status, tag and search text (title or excerpt), all combined with AND', async () => {
            const a = await posts.create({title: 'Leather care', tags: ['care'], contentMarkdown: 'Polish your boots weekly.'})
            const b = await posts.published({title: 'Boot guide', tags: ['guide', 'care'], contentMarkdown: 'Choosing leather boots.'})
            const c = await posts.create({title: 'Unrelated', tags: ['other'], contentMarkdown: 'Nothing to see.'})

            expect((await list({status: 'draft'})).map((i) => i.id).sort()).toEqual([a.id, c.id].sort())
            expect((await list({status: 'published'})).map((i) => i.id)).toEqual([b.id])
            expect((await list({tag: 'care'})).map((i) => i.id).sort()).toEqual([a.id, b.id].sort())
            expect((await list({q: 'LEATHER'})).map((i) => i.id).sort()).toEqual([a.id, b.id].sort()) // title of a, excerpt of b
            expect((await list({q: 'leather', tag: 'care', status: 'draft'})).map((i) => i.id)).toEqual([a.id])
        })

        it('treats %, _ and \\ in the search text literally', async () => {
            const sale = await posts.create({title: '100% cotton'})
            const under = await posts.create({title: 'under_score post'})
            await posts.create({title: 'under score post'})

            expect((await list({q: '100%'})).map((i) => i.id)).toEqual([sale.id])
            expect((await list({q: 'der_sc'})).map((i) => i.id)).toEqual([under.id])
            expect(await list({q: '%%'})).toEqual([])
        })

        it('uses a default page size of 12', async () => {
            for (let i = 0; i < 13; i++) await posts.create()

            const res = await admin.get('/admin/blog/posts')

            expect(res.json().data.items).toHaveLength(12)
            expect(res.json().data.nextCursor).toEqual(expect.any(String))
        })

        it('walks pages without gaps or duplicates, also for posts changed in the same millisecond', async () => {
            const created = await Promise.all(Array.from({length: 7}, () => createPost(admin)))
            const full = (await list()).map((i) => i.id)

            const pages = await walkPages(admin, '/admin/blog/posts', {pageSize: 3}, 20)

            const walked = pages.flatMap((p) => p.items.map((i: any) => i.id))
            expect(walked).toEqual(full)
            expect(new Set(walked).size).toBe(7)
            expect(pages[pages.length - 1].nextCursor).toBeNull()
            for (const post of created) await admin.delete(`/admin/blog/posts/${post.id}`)
        })

        it.each([
            ['status=archived', {status: 'archived'}],
            ['pageSize=0', {pageSize: 0}],
            ['pageSize=51', {pageSize: 51}],
            ['pageSize=abc', {pageSize: 'abc'}],
            ['a tag over 30 characters', {tag: 't'.repeat(31)}],
            ['a search text over 100 characters', {q: 'q'.repeat(101)}],
            ['a cursor over 200 characters', {nextCursor: 'x'.repeat(201)}],
        ])('rejects %s', async (_label, params) => {
            expectValidationError(await admin.get(`/admin/blog/posts${qs(params as any)}`))
        })

        it('answers 400 BLOG_POST_INVALID for a cursor that cannot be decoded', async () => {
            expectError(await admin.get(`/admin/blog/posts${qs({nextCursor: Buffer.from('x|y').toString('base64url')})}`), 400, 'BLOG_POST_INVALID')
        })
    })

    describe('POST /admin/blog/preview', () => {
        it('returns the same HTML that saving the content would store, without saving anything', async () => {
            const markdown = '# Title\n\n**bold** and a [link](https://example.com)'

            const res = await admin.post('/admin/blog/preview', {contentMarkdown: markdown})
            const post = await posts.create({contentMarkdown: markdown})

            expectOk(res, 200, 'BLOG_PREVIEW_SUCCESS')
            expect(res.json().data).toEqual({html: post.contentHtml})
            expect((await admin.get('/admin/blog/posts')).json().data.items).toHaveLength(1)
        })

        it('accepts empty content and 200000 characters, and rejects more', async () => {
            expect((await admin.post('/admin/blog/preview', {contentMarkdown: ''})).json().data).toEqual({html: ''})
            expect((await admin.post('/admin/blog/preview', {contentMarkdown: 'a'.repeat(200_000)})).statusCode).toBe(200)
            expectValidationError(await admin.post('/admin/blog/preview', {contentMarkdown: 'a'.repeat(200_001)}))
        })

        it.each([['a missing field', {}], ['a null field', {contentMarkdown: null}], ['a number', {contentMarkdown: 5}]])('rejects %s', async (_label, body) => {
            expectValidationError(await admin.post('/admin/blog/preview', body))
        })
    })

    describe('access control', () => {
        it('needs an admin for every admin route, and the CSRF header for writes', async () => {
            const shopper = (await createUserSession(ctx)).api
            const noCsrf = apiWithoutCsrf(ctx.app, adminSession.session)
            const post = await posts.create({title: 'Protected'})
            const calls: ['GET' | 'POST' | 'PATCH' | 'DELETE', string, unknown?][] = [
                ['GET', '/admin/blog/posts'],
                ['GET', `/admin/blog/posts/${post.id}`],
                ['POST', '/admin/blog/posts', postBody()],
                ['PATCH', `/admin/blog/posts/${post.id}`, {title: 'Hacked'}],
                ['POST', `/admin/blog/posts/${post.id}/publish`, {}],
                ['POST', `/admin/blog/posts/${post.id}/unpublish`, {}],
                ['DELETE', `/admin/blog/posts/${post.id}`],
                ['POST', '/admin/blog/preview', {contentMarkdown: 'x'}],
                ['POST', UPLOAD_URL, {contentType: 'image/png', sizeBytes: 10}],
            ]

            for (const [method, url, body] of calls) {
                expect([401, 403]).toContain((await anonymous.request(method, url, body)).statusCode)
                expect((await shopper.request(method, url, body)).statusCode).toBe(403)
                if (method !== 'GET') expect([401, 403]).toContain((await noCsrf.request(method, url, body)).statusCode)
            }

            expect(await adminPost(admin, post.id)).toEqual(post) // nothing changed
            expect((await admin.get('/admin/blog/posts')).json().data.items).toHaveLength(1) // nothing was created
        })

        it('authorises before validating the body', async () => {
            expect([401, 403]).toContain((await anonymous.post('/admin/blog/posts', {})).statusCode)
            expect((await (await createUserSession(ctx)).api.post('/admin/blog/posts', {})).statusCode).toBe(403)
            expectValidationError(await admin.post('/admin/blog/posts', {}))
        })
    })
})
