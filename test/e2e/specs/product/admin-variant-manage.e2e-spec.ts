import {beforeAll, describe, expect, it} from '@jest/globals'

import {UserRole} from '@api/users/domain'

import {TestContext, testContextE2e} from '../test-context.e2e'
import {
    anonymousApi,
    Api,
    apiWithoutCsrf,
    createUserSession,
    expectError,
    expectOk,
    expectValidationError,
    omit,
    PERSIAN_FORTY_TWO,
    qs,
    randomId,
    sleep,
    uid,
    UserSession,
    walkPages,
} from '../../util/test.util'
import {
    archiveProduct,
    createCategory,
    createDraftProduct,
    createManualVariant,
    createProduct,
    createPublishedProduct,
    deactivateUseCase,
    editVariant,
    getAdminProduct,
    manualVariantBody,
    seedVariants,
    upsertUseCase,
    variantBySku,
} from './product-test.util'

describe('Admin variants: manual variants and emergency edits (e2e)', () => {
    let ctx: TestContext
    let adminSession: UserSession
    let admin: Api
    let anonymous: Api

    beforeAll(async () => {
        ctx = await testContextE2e()
        adminSession = await createUserSession(ctx, UserRole.ADMIN)
        admin = adminSession.api
        anonymous = anonymousApi(ctx.app)
    })

    const sold = async (productId: string) => (await anonymous.get(`/products/${productId}`)).statusCode
    const list = async (params: Record<string, any> = {}) => {
        const res = await admin.get(`/admin/variants${qs({pageSize: 100, ...params})}`)
        expectOk(res, 200, 'VARIANT_LIST_SUCCESS')
        return res.json().data.items as any[]
    }

    describe('POST /admin/variants', () => {
        it('creates a manual variant with the admin shape', async () => {
            const body = manualVariantBody({price: 2500, stock: 7})

            const res = await admin.post('/admin/variants', body)

            expectOk(res, 201, 'VARIANT_CREATE_SUCCESS')
            expect(res.json().data).toEqual({
                id: expect.any(String),
                productId: null,
                source: 'manual',
                externalId: expect.stringMatching(/^[0-9a-f-]{36}$/),
                sku: body.sku,
                title: body.title,
                price: 2500,
                stock: 7,
                isActive: true,
                attributes: expect.arrayContaining([{name: 'size', value: '42'}, {name: 'color', value: 'black'}]),
                createdAt: expect.any(String),
                updatedAt: expect.any(String),
                isManual: true,
                override: null,
            })
        })

        it('defaults to active with no attributes, and accepts an inactive variant and zero price and stock', async () => {
            const bare = await admin.post('/admin/variants', {sku: `B-${uid()}`, title: 'Bare', price: 0, stock: 0})
            const inactive = await createManualVariant(admin, {isActive: false})

            expect(bare.statusCode).toBe(201)
            expect(bare.json().data).toMatchObject({isActive: true, attributes: [], price: 0, stock: 0})
            expect(inactive.isActive).toBe(false)
        })

        it('trims text and normalises the attributes (lower case, Persian digits)', async () => {
            const res = await admin.post(
                '/admin/variants',
                manualVariantBody({
                    sku: `  T-${uid()}  `,
                    title: '  Spaced title  ',
                    attributes: [{name: ' Size ', value: ` ${PERSIAN_FORTY_TWO} `}, {name: 'COLOR', value: 'Black'}]
                }),
            )

            expect(res.json().data.sku).toMatch(/^T-/)
            expect(res.json().data.title).toBe('Spaced title')
            expect(res.json().data.attributes).toEqual(expect.arrayContaining([{
                name: 'size',
                value: '42'
            }, {name: 'color', value: 'black'}]))
        })

        it('is listed as an unassigned manual variant', async () => {
            const variant = await createManualVariant(admin)

            expect((await variantBySku(admin, variant.sku))).toMatchObject({
                id: variant.id,
                source: 'manual',
                productId: null,
                isManual: true
            })
        })

        it('rejects a SKU that already exists, also one that belongs to a synced variant', async () => {
            const manual = await createManualVariant(admin)
            const synced = await seedVariants(ctx.app, [{}])

            expectError(await admin.post('/admin/variants', manualVariantBody({sku: manual.sku})), 409, 'VARIANT_SKU_ALREADY_EXISTS')
            expectError(await admin.post('/admin/variants', manualVariantBody({sku: synced.items[0].sku})), 409, 'VARIANT_SKU_ALREADY_EXISTS')
            expectError(await admin.post('/admin/variants', manualVariantBody({sku: `  ${manual.sku}  `})), 409, 'VARIANT_SKU_ALREADY_EXISTS')
        })

        describe('attaching at once (productId)', () => {
            it('attaches to the product, which then shows it (and a published product shows it publicly)', async () => {
                const category = await createCategory(admin)
                const published = await createPublishedProduct(ctx.app, admin, {
                    categoryId: category.id,
                    variants: [{price: 1000}]
                })

                const variant = await createManualVariant(admin, {
                    productId: published.id,
                    price: 4000,
                    attributes: [{name: 'size', value: '44'}, {name: 'color', value: 'red'}]
                })

                expect(variant.productId).toBe(published.id)
                expect((await getAdminProduct(admin, published.id)).variants.map((v: any) => v.id)).toContain(variant.id)
                const detail = (await anonymous.get(`/products/${published.id}`)).json().data
                expect(detail.variants.some((v: any) => v.id === variant.id && v.price === 4000)).toBe(true)
                expect(detail.maxPrice).toBe(4000)
            })

            it('applies the product attribute rules and rejects bad variants without creating them', async () => {
                const product = await createProduct(admin)
                const sku = `BAD-${uid()}`

                expectError(await admin.post('/admin/variants', manualVariantBody({
                    sku,
                    productId: product.id,
                    attributes: [{name: 'size', value: '99'}, {name: 'color', value: 'x'}]
                })), 400, 'VARIANT_INVALID_ATTRIBUTES')
                expectError(await admin.post('/admin/variants', manualVariantBody({
                    sku,
                    productId: product.id,
                    attributes: [{name: 'size', value: '42'}]
                })), 400, 'VARIANT_INVALID_ATTRIBUTES')

                expect(await variantBySku(admin, sku)).toBeUndefined()
            })

            it('answers 404 for an unknown product and 409 for an archived one', async () => {
                const archived = await createProduct(admin)
                await archiveProduct(admin, archived.id)

                expectError(await admin.post('/admin/variants', manualVariantBody({productId: randomId()})), 404, 'PRODUCT_NOT_FOUND')
                expectError(await admin.post('/admin/variants', manualVariantBody({productId: archived.id})), 409, 'PRODUCT_ARCHIVED')
            })

            it('does not check the shoe rules for a variant that is not attached', async () => {
                const res = await admin.post('/admin/variants', manualVariantBody({
                    attributes: [{
                        name: 'size',
                        value: '99'
                    }]
                }))

                expect(res.statusCode).toBe(201)
            })
        })

        it('can be attached later with the existing endpoint, and stays manual', async () => {
            const variant = await createManualVariant(admin)
            const product = await createProduct(admin)

            const res = await admin.post(`/admin/products/${product.id}/variants`, {variantIds: [variant.id]})

            expect(res.statusCode).toBe(200)
            expect(res.json().data.variants[0]).toMatchObject({id: variant.id, source: 'manual', isManual: true})
        })

        const base = () => manualVariantBody()
        it.each([
            ['a missing sku', () => omit(base(), 'sku')],
            ['a blank sku', () => ({...base(), sku: '   '})],
            ['a sku over 100 characters', () => ({...base(), sku: 's'.repeat(101)})],
            ['a missing title', () => omit(base(), 'title')],
            ['a title over 255 characters', () => ({...base(), title: 't'.repeat(256)})],
            ['a missing price', () => omit(base(), 'price')],
            ['a negative price', () => ({...base(), price: -1})],
            ['a fractional price', () => ({...base(), price: 10.5})],
            ['a string price', () => ({...base(), price: '10'})],
            ['a missing stock', () => omit(base(), 'stock')],
            ['a negative stock', () => ({...base(), stock: -1})],
            ['a fractional stock', () => ({...base(), stock: 1.5})],
            ['a non-boolean isActive', () => ({...base(), isActive: 'yes'})],
            ['more than 20 attributes', () => ({
                ...base(),
                attributes: Array.from({length: 21}, (_, i) => ({name: `a${i}`, value: 'v'}))
            })],
            ['an attribute without a value', () => ({...base(), attributes: [{name: 'size'}]})],
            ['an attribute name over 50 characters', () => ({
                ...base(),
                attributes: [{name: 'n'.repeat(51), value: 'v'}]
            })],
            ['an attribute value over 100 characters', () => ({
                ...base(),
                attributes: [{name: 'n', value: 'v'.repeat(101)}]
            })],
            ['a malformed productId', () => ({...base(), productId: 'nope'})],
        ])('rejects %s', async (_label, build) => {
            expectValidationError(await admin.post('/admin/variants', build()))
        })
    })

    describe('GET /admin/variants', () => {
        const tag = uid().toUpperCase()
        let manualActive: any
        let manualInactive: any
        let manualAssigned: any
        let synced: Awaited<ReturnType<typeof seedVariants>>
        let held: any

        beforeAll(async () => {
            manualActive = await createManualVariant(admin, {sku: `T${tag}-A`, title: `T${tag} Alpha shoe`})
            await sleep(15)
            manualInactive = await createManualVariant(admin, {
                sku: `T${tag}-B`,
                title: `T${tag} Beta Shoe`,
                isActive: false
            })
            await sleep(15)
            const product = await createProduct(admin)
            manualAssigned = await createManualVariant(admin, {
                sku: `T${tag}-C`,
                title: `T${tag} 100% cotton`,
                productId: product.id
            })
            await sleep(15)
            synced = await seedVariants(ctx.app, [{}, {size: '41'}])
            held = (await editVariant(admin, (await variantBySku(admin, synced.items[1].sku)).id, {stock: 3})).json().data.variant
        })

        it('lists newest first with the full admin shape, including the hold of an edited synced variant', async () => {
            const items = await list({source: synced.source})

            expect(items.map((i) => i.sku)).toEqual([
                synced.items[0].sku,
                synced.items[1].sku,
            ])
            expect(items[0]).toMatchObject({
                isManual: false,
                override: null,
            })

            expect(items[1]).toMatchObject({
                isManual: false,
                override: {
                    by: adminSession.userId,
                    at: expect.any(String),
                },
            })
        })

        it('searches the SKU and the title case-insensitively', async () => {
            expect((await list({q: `t${tag.toLowerCase()}-a`})).map((i) => i.id)).toEqual([manualActive.id])
            expect((await list({q: `${tag} beta`})).map((i) => i.id)).toEqual([manualInactive.id])
            expect((await list({q: `T${tag}`})).map((i) => i.id)).toEqual([manualAssigned.id, manualInactive.id, manualActive.id])
        })

        it('treats %, _ and \\ in the search term literally', async () => {
            const specialTag = `S${uid().toUpperCase()}`

            await createManualVariant(admin, {sku: `T${specialTag}-U1`, title: `T${specialTag} under_score`})
            await createManualVariant(admin, {sku: `T${specialTag}-U2`, title: `T${specialTag} underXscore`})

            expect((await list({q: 'der_sc'})).map((i) => i.sku)).toEqual([`T${specialTag}-U1`])
            expect((await list({q: '100%'})).map((i) => i.id)).toEqual([manualAssigned.id])
            expect(await list({q: '%%'})).toEqual([])
        })

        it.each([
            ['source=manual', (t: any) => ({source: 'manual', q: `T${t.tag}`}), 3],
            ['isActive=false', (t: any) => ({isActive: 'false', q: `T${t.tag}`}), 1],
            ['isActive=true', (t: any) => ({isActive: 'true', q: `T${t.tag}`}), 2],
            ['assigned=true', (t: any) => ({assigned: 'true', q: `T${t.tag}`}), 1],
            ['assigned=false', (t: any) => ({assigned: 'false', q: `T${t.tag}`}), 2],
        ])('filters by %s', async (_label, params, expected) => {
            expect(await list(params({tag}))).toHaveLength(expected)
        })

        it('filters by product and by overridden', async () => {
            expect((await list({productId: manualAssigned.productId})).map((i) => i.id)).toEqual([manualAssigned.id])
            const overridden = await list({overridden: 'true', source: synced.source})
            expect(overridden.map((i) => i.id)).toEqual([held.id])
            expect((await list({overridden: 'false', source: synced.source})).map((i) => i.id)).not.toContain(held.id)
        })

        it('combines filters with AND', async () => {
            expect((await list({
                q: `T${tag}`,
                source: 'manual',
                isActive: 'true',
                assigned: 'false'
            })).map((i) => i.id)).toEqual([manualActive.id])
        })

        it('walks pages without gaps or duplicates', async () => {
            const full = (await list({q: `T${tag}`})).map((i) => i.id)

            const pages = await walkPages(admin, '/admin/variants', {q: `T${tag}`, pageSize: 2}, 20)

            expect(pages.flatMap((p) => p.items.map((i: any) => i.id))).toEqual(full)
            expect(pages[pages.length - 1].nextCursor).toBeNull()
        })

        it.each([
            ['isActive=maybe', {isActive: 'maybe'}],
            ['assigned=1', {assigned: '1'}],
            ['productId=nope', {productId: 'nope'}],
            ['pageSize=0', {pageSize: 0}],
            ['pageSize=101', {pageSize: 101}],
            ['q over 100 characters', {q: 'q'.repeat(101)}],
            ['a cursor over 200 characters', {nextCursor: 'x'.repeat(201)}],
        ])('rejects %s', async (_label, params) => {
            expectValidationError(await admin.get(`/admin/variants${qs(params as any)}`))
        })

        it('answers 400 VARIANT_INVALID_FIELD for a cursor that cannot be decoded', async () => {
            expectError(await admin.get(`/admin/variants${qs({nextCursor: Buffer.from('x|y').toString('base64url')})}`), 400, 'VARIANT_INVALID_FIELD')
        })
    })

    describe('PATCH /admin/variants/:id', () => {
        it('edits a manual variant without holding it', async () => {
            const variant = await createManualVariant(admin)
            await sleep(10)

            const res = await editVariant(admin, variant.id, {price: 1500, stock: 3, title: 'Renamed', isActive: false})

            expectOk(res, 200, 'VARIANT_EDIT_SUCCESS')
            expect(res.json().data.variant).toMatchObject({
                price: 1500,
                stock: 3,
                title: 'Renamed',
                isActive: false,
                isManual: true,
                override: null,
                createdAt: variant.createdAt
            })
            expect(new Date(res.json().data.variant.updatedAt).getTime()).toBeGreaterThan(new Date(variant.updatedAt).getTime())
            expect(res.json().data.unpublishedProductIds).toEqual([])
        })

        it('edits a synced variant and holds it (who and when)', async () => {
            const seeded = await seedVariants(ctx.app, [{price: 1000, stock: 5}])
            const id = (await variantBySku(admin, seeded.items[0].sku)).id

            const res = await editVariant(admin, id, {price: 2000})

            expect(res.json().data.variant).toMatchObject({
                price: 2000,
                stock: 5,
                isManual: false,
                override: {by: adminSession.userId, at: expect.any(String)}
            })
            expect((await variantBySku(admin, seeded.items[0].sku)).override).toEqual(res.json().data.variant.override)
        })

        it('changes the SKU, rejecting one used by another variant but accepting its own', async () => {
            const [a, b] = [await createManualVariant(admin), await createManualVariant(admin)]
            const fresh = `NEW-${uid()}`

            expectError(await editVariant(admin, a.id, {sku: b.sku}), 409, 'VARIANT_SKU_ALREADY_EXISTS')
            expect((await editVariant(admin, a.id, {sku: a.sku, title: 'Same sku'})).statusCode).toBe(200)
            expect((await editVariant(admin, a.id, {sku: fresh})).json().data.variant.sku).toBe(fresh)
            expect((await admin.post('/admin/variants', manualVariantBody({sku: a.sku}))).statusCode).toBe(201) // the old sku is free
        })

        it('replaces the attributes (normalised), and keeps the product rules for an attached variant', async () => {
            const category = await createCategory(admin)
            const published = await createPublishedProduct(ctx.app, admin, {
                categoryId: category.id,
                variants: [{size: '40'}]
            })
            const attached = await createManualVariant(admin, {
                productId: published.id,
                attributes: [{name: 'size', value: '41'}, {name: 'color', value: 'red'}]
            })
            const loose = await createManualVariant(admin)

            const ok = await editVariant(admin, attached.id, {
                attributes: [{
                    name: ' Size ',
                    value: '43'
                }, {name: 'COLOR', value: 'Blue'}]
            })
            expect(ok.json().data.variant.attributes).toEqual(expect.arrayContaining([{
                name: 'size',
                value: '43'
            }, {name: 'color', value: 'blue'}]))

            expectError(await editVariant(admin, attached.id, {
                attributes: [{name: 'size', value: '99'}, {
                    name: 'color',
                    value: 'x'
                }]
            }), 400, 'VARIANT_INVALID_ATTRIBUTES')
            expect((await editVariant(admin, loose.id, {
                attributes: [{
                    name: 'size',
                    value: '99'
                }]
            })).statusCode).toBe(200) // not attached: free
        })

        describe('deactivating a variant of a published product', () => {
            it('unpublishes the product when it was the last active variant, reporting it', async () => {
                const manual = await createPublishedProduct(ctx.app, admin, {variants: [{}]})
                const id = (await variantBySku(admin, (await seedVariantSku(manual)))).id

                const res = await editVariant(admin, id, {isActive: false})

                expect(res.json().data.unpublishedProductIds).toEqual([manual.id])
                expect((await getAdminProduct(admin, manual.id)).status).toBe('draft')
                expect(await sold(manual.id)).toBe(404)
            })

            it('keeps the product published while another active variant remains', async () => {
                const product = await createPublishedProduct(ctx.app, admin, {variants: [{size: '40'}, {size: '41'}]})
                const [first] = (await getAdminProduct(admin, product.id)).variants

                const res = await editVariant(admin, first.id, {isActive: false})

                expect(res.json().data.unpublishedProductIds).toEqual([])
                expect((await getAdminProduct(admin, product.id)).status).toBe('published')
            })

            it('does not unpublish drafts, and reactivating does not publish again', async () => {
                const draft = await createDraftProduct(ctx.app, admin, [{}])
                expect((await editVariant(admin, draft.variants[0].id, {isActive: false})).json().data.unpublishedProductIds).toEqual([])

                const published = await createPublishedProduct(ctx.app, admin, {variants: [{}]})
                const vid = (await getAdminProduct(admin, published.id)).variants[0].id
                await editVariant(admin, vid, {isActive: false})
                await editVariant(admin, vid, {isActive: true})
                expect((await getAdminProduct(admin, published.id)).status).toBe('draft')
            })
        })

        it('shows price and stock changes publicly at once', async () => {
            const product = await createPublishedProduct(ctx.app, admin, {variants: [{price: 1000, stock: 5}]})
            const vid = (await getAdminProduct(admin, product.id)).variants[0].id

            await editVariant(admin, vid, {price: 3500, stock: 0})

            const detail = (await anonymous.get(`/products/${product.id}`)).json().data
            expect(detail).toMatchObject({minPrice: 3500, inStock: false})
            expect(detail.variants[0]).toMatchObject({price: 3500, isAvailable: false})
        })

        it.each([
            ['an empty body', {}],
            ['only unknown fields', {foo: 1}],
            ['a blank sku', {sku: ' '}],
            ['a sku over 100 characters', {sku: 's'.repeat(101)}],
            ['a blank title', {title: ' '}],
            ['a negative price', {price: -1}],
            ['a fractional price', {price: 1.5}],
            ['a negative stock', {stock: -1}],
            ['a non-boolean isActive', {isActive: 1}],
            ['more than 20 attributes', {
                attributes: Array.from({length: 21}, (_, i) => ({
                    name: `a${i}`,
                    value: 'v'
                }))
            }],
        ])('rejects %s and changes nothing', async (_label, body) => {
            const variant = await createManualVariant(admin)

            expectValidationError(await editVariant(admin, variant.id, body))

            expect(await variantBySku(admin, variant.sku)).toMatchObject({price: 1000, stock: 10, title: variant.title})
        })

        it('answers 404 for an unknown variant and 400 for a malformed id', async () => {
            expectError(await editVariant(admin, randomId(), {price: 1}), 404, 'VARIANT_NOT_FOUND')
            expectValidationError(await editVariant(admin, 'not-a-uuid', {price: 1}))
        })
    })

    describe('PATCH /admin/variants/:id with productId (attach)', () => {
        const attach = (variantId: string, productId: string, extra: Record<string, unknown> = {}) => editVariant(admin, variantId, {productId, ...extra})
        const variantsOf = async (productId: string) => ((await getAdminProduct(admin, productId)).variants as any[]).map((v) => v.id)
        const syncedVariant = async (stock = 5) => {
            const seeded = await seedVariants(ctx.app, [{price: 1000, stock}])
            return {seeded, id: (await variantBySku(admin, seeded.items[0].sku)).id as string}
        }

        it('attaches an unassigned manual variant, and the product shows it', async () => {
            const [variant, product] = [await createManualVariant(admin), await createProduct(admin)]

            const res = await attach(variant.id, product.id)

            expectOk(res, 200, 'VARIANT_EDIT_SUCCESS')
            expect(res.json().data.variant).toMatchObject({id: variant.id, productId: product.id, isManual: true, override: null})
            expect(res.json().data.unpublishedProductIds).toEqual([])
            expect(await variantsOf(product.id)).toEqual([variant.id])
        })

        it('attaches an unassigned synced variant without holding it, so the sync still updates it', async () => {
            const {seeded, id} = await syncedVariant()
            const product = await createProduct(admin)

            const res = await attach(id, product.id)

            expect(res.json().data.variant).toMatchObject({productId: product.id, isManual: false, override: null})
            const sync = await upsertUseCase(ctx.app).execute({source: seeded.source, items: [{...seeded.items[0], price: 777}]})
            expect(sync).toMatchObject({updated: 1, overridden: 0})
            expect((await variantBySku(admin, seeded.items[0].sku)).price).toBe(777)
        })

        it('holds a synced variant only when its data changes in the same request', async () => {
            const {id} = await syncedVariant()
            const product = await createProduct(admin)

            const res = await attach(id, product.id, {price: 5555})

            expect(res.json().data.variant).toMatchObject({productId: product.id, price: 5555, override: {by: adminSession.userId, at: expect.any(String)}})
        })

        it('validates the attributes as they will be saved: fixing them and attaching in one request works', async () => {
            const [variant, product] = [await createManualVariant(admin, {attributes: [{name: 'size', value: '99'}, {name: 'color', value: 'black'}]}), await createProduct(admin)]

            expectError(await attach(variant.id, product.id), 400, 'VARIANT_INVALID_ATTRIBUTES')
            const fixed = await attach(variant.id, product.id, {attributes: [{name: 'size', value: '42'}, {name: 'color', value: 'black'}]})

            expect(fixed.statusCode).toBe(200)
            expect(fixed.json().data.variant.productId).toBe(product.id)
        })

        it('rejects a variant that breaks the product rules, leaving it unassigned and unchanged', async () => {
            const [variant, product] = [await createManualVariant(admin, {price: 1000, attributes: [{name: 'size', value: '99'}, {name: 'color', value: 'black'}]}), await createProduct(admin)]

            expectError(await attach(variant.id, product.id, {price: 9999}), 400, 'VARIANT_INVALID_ATTRIBUTES')

            expect(await variantBySku(admin, variant.sku)).toMatchObject({productId: null, price: 1000})
            expect(await variantsOf(product.id)).toEqual([])
        })

        it('also checks the product rules when the variant is attached to a published product', async () => {
            const category = await createCategory(admin)
            const live = await createPublishedProduct(ctx.app, admin, {categoryId: category.id, variants: [{size: '40'}]})
            const bad = await createManualVariant(admin, {attributes: [{name: 'size', value: '99'}, {name: 'color', value: 'black'}]})
            const good = await createManualVariant(admin, {price: 4200, attributes: [{name: 'size', value: '43'}, {name: 'color', value: 'red'}]})

            expectError(await attach(bad.id, live.id), 400, 'VARIANT_INVALID_ATTRIBUTES')
            expect((await attach(good.id, live.id)).statusCode).toBe(200)

            const detail = (await anonymous.get(`/products/${live.id}`)).json().data
            expect(detail.variants.some((v: any) => v.id === good.id && v.price === 4200)).toBe(true)
            expect(detail.variants.some((v: any) => v.id === bad.id)).toBe(false)
            expect((await getAdminProduct(admin, live.id)).status).toBe('published')
        })

        it('keeps a published product published when an inactive variant is attached (readers do not see it)', async () => {
            const live = await createPublishedProduct(ctx.app, admin, {variants: [{size: '40'}]})
            const inactive = await createManualVariant(admin, {isActive: false, attributes: [{name: 'size', value: '41'}, {name: 'color', value: 'red'}]})

            const res = await attach(inactive.id, live.id)

            expect(res.json().data.unpublishedProductIds).toEqual([])
            expect((await anonymous.get(`/products/${live.id}`)).json().data.variants.some((v: any) => v.id === inactive.id)).toBe(false)
        })

        it('does nothing for the product the variant is already on', async () => {
            const product = await createProduct(admin)
            const variant = await createManualVariant(admin, {productId: product.id})
            const {id} = await syncedVariant()
            await attach(id, product.id)

            for (const variantId of [variant.id, id]) {
                const res = await attach(variantId, product.id)

                expect(res.statusCode).toBe(200)
                expect(res.json().data.variant).toMatchObject({productId: product.id, override: null})
            }
            expect((await variantsOf(product.id)).sort()).toEqual([variant.id, id].sort())
        })

        it('refuses a variant that is on another product (use Move), leaving everything unchanged', async () => {
            const [first, second] = [await createProduct(admin), await createProduct(admin)]
            const variant = await createManualVariant(admin, {price: 1000, productId: first.id})

            expectError(await attach(variant.id, second.id), 409, 'VARIANT_ALREADY_ASSIGNED')
            expectError(await attach(variant.id, second.id, {price: 9999}), 409, 'VARIANT_ALREADY_ASSIGNED')

            expect(await variantsOf(first.id)).toEqual([variant.id])
            expect(await variantsOf(second.id)).toEqual([])
            expect(await variantBySku(admin, variant.sku)).toMatchObject({price: 1000, productId: first.id})
        })

        it('leaves the Move endpoint working for an attached variant', async () => {
            const [first, second] = [await createProduct(admin), await createProduct(admin)]
            const variant = await createManualVariant(admin)
            await attach(variant.id, first.id)

            const res = await admin.post(`/admin/products/${second.id}/variants/move`, {variantIds: [variant.id]})

            expect(res.statusCode).toBe(200)
            expect(await variantsOf(second.id)).toEqual([variant.id])
            expect(await variantsOf(first.id)).toEqual([])
        })

        it('answers 404 for an unknown product and 409 for an archived one, leaving the variant unassigned', async () => {
            const variant = await createManualVariant(admin)
            const archived = await createProduct(admin)
            await archiveProduct(admin, archived.id)

            expectError(await attach(variant.id, randomId()), 404, 'PRODUCT_NOT_FOUND')
            expectError(await attach(variant.id, archived.id), 409, 'PRODUCT_ARCHIVED')

            expect(await variantBySku(admin, variant.sku)).toMatchObject({productId: null})
        })

        it.each([
            ['a malformed productId', {productId: 'nope'}],
            ['a null productId', {productId: null}],
            ['a numeric productId', {productId: 12}],
        ])('rejects %s', async (_label, body) => {
            const variant = await createManualVariant(admin)

            expectValidationError(await editVariant(admin, variant.id, body))
        })

        it('can attach a variant by productId alone (the body is not empty)', async () => {
            const [variant, product] = [await createManualVariant(admin), await createProduct(admin)]

            expect((await editVariant(admin, variant.id, {productId: product.id})).statusCode).toBe(200)
        })

        it('still answers 404 for an unknown variant', async () => {
            const product = await createProduct(admin)

            expectError(await attach(randomId(), product.id), 404, 'VARIANT_NOT_FOUND')
        })

        it('does not count as an edit of the variant data: the list shows no hold for an attached synced variant', async () => {
            const {seeded, id} = await syncedVariant()
            const product = await createProduct(admin)
            await attach(id, product.id)

            const held = (await admin.get(`/admin/variants${qs({overridden: 'true', source: seeded.source})}`)).json().data.items

            expect(held).toEqual([])
        })
    })

    describe('the sync and held variants', () => {
        const syncItem = (seeded: Awaited<ReturnType<typeof seedVariants>>, i: number, over: Record<string, unknown> = {}) => ({...seeded.items[i], ...over})

        it('skips a held variant (and counts it), but still updates the others in the same batch', async () => {
            const seeded = await seedVariants(ctx.app, [{price: 1000, stock: 5}, {price: 1000, stock: 5}])
            const heldId = (await variantBySku(admin, seeded.items[0].sku)).id
            await editVariant(admin, heldId, {price: 4000})

            const result = await upsertUseCase(ctx.app).execute({
                source: seeded.source,
                items: [syncItem(seeded, 0, {price: 9999}), syncItem(seeded, 1, {price: 9999})],
            })

            expect(result).toMatchObject({updated: 1, overridden: 1, created: 0, unchanged: 0})
            expect((await variantBySku(admin, seeded.items[0].sku)).price).toBe(4000)
            expect((await variantBySku(admin, seeded.items[1].sku)).price).toBe(9999)
        })

        it('does not let the sync deactivate a held variant or unpublish its product', async () => {
            const product = await createPublishedProduct(ctx.app, admin, {variants: [{stock: 5}]})
            const sku = product.variants[0].sku
            await editVariant(admin, (await variantBySku(admin, sku)).id, {stock: 8})

            const result = await upsertUseCase(ctx.app).execute({
                source: product.source,
                items: [{
                    externalId: product.variants[0].externalId,
                    title: 'x',
                    sku,
                    price: 1000,
                    stock: 5,
                    isActive: false,
                    attributes: [{name: 'size', value: '42'}, {name: 'color', value: 'black'}]
                }],
            })

            expect(result).toMatchObject({overridden: 1, unpublishedProductIds: []})
            expect(await variantBySku(admin, sku)).toMatchObject({isActive: true, stock: 8})
            expect((await getAdminProduct(admin, product.id)).status).toBe('published')
        })

        it('does not deactivate a held variant for being missing, and leaves manual variants alone', async () => {
            const seeded = await seedVariants(ctx.app, [{}, {}, {}])
            const heldId = (await variantBySku(admin, seeded.items[0].sku)).id
            await editVariant(admin, heldId, {title: 'Held'})
            const manual = await createManualVariant(admin)

            const result = await deactivateUseCase(ctx.app).execute({
                source: seeded.source,
                presentExternalIds: [seeded.items[2].externalId]
            })

            expect(result.deactivated).toBe(1) // only the second, normal one
            expect((await variantBySku(admin, seeded.items[0].sku)).isActive).toBe(true)
            expect((await variantBySku(admin, seeded.items[1].sku)).isActive).toBe(false)
            expect((await variantBySku(admin, manual.sku)).isActive).toBe(true)
        })
    })

    describe('POST /admin/variants/:id/release-override', () => {
        it('hands the variant back: the next sync overwrites it', async () => {
            const seeded = await seedVariants(ctx.app, [{price: 1000, stock: 5}])
            const id = (await variantBySku(admin, seeded.items[0].sku)).id
            await editVariant(admin, id, {price: 4000})

            const res = await admin.post(`/admin/variants/${id}/release-override`)

            expectOk(res, 200, 'VARIANT_RELEASE_OVERRIDE_SUCCESS')
            expect(res.json().data).toMatchObject({id, override: null, price: 4000})
            const result = await upsertUseCase(ctx.app).execute({
                source: seeded.source,
                items: [{...seeded.items[0], price: 1234}]
            })
            expect(result).toMatchObject({updated: 1, overridden: 0})
            expect((await variantBySku(admin, seeded.items[0].sku)).price).toBe(1234)
        })

        it('answers 409 VARIANT_NOT_OVERRIDDEN for a variant that is not held, and for a manual variant', async () => {
            const [seeded, manual] = [await seedVariants(ctx.app, [{}]), await createManualVariant(admin)]
            const syncedId = (await variantBySku(admin, seeded.items[0].sku)).id

            expectError(await admin.post(`/admin/variants/${syncedId}/release-override`), 409, 'VARIANT_NOT_OVERRIDDEN')
            await editVariant(admin, manual.id, {price: 5})
            expectError(await admin.post(`/admin/variants/${manual.id}/release-override`), 409, 'VARIANT_NOT_OVERRIDDEN')
        })

        it('can be repeated edit, release, edit', async () => {
            const seeded = await seedVariants(ctx.app, [{}])
            const id = (await variantBySku(admin, seeded.items[0].sku)).id
            await editVariant(admin, id, {stock: 1})
            await admin.post(`/admin/variants/${id}/release-override`)

            const again = await editVariant(admin, id, {stock: 2})

            expect(again.json().data.variant.override).not.toBeNull()
        })

        it('answers 404 for an unknown variant and 400 for a malformed id', async () => {
            expectError(await admin.post(`/admin/variants/${randomId()}/release-override`), 404, 'VARIANT_NOT_FOUND')
            expectValidationError(await admin.post('/admin/variants/not-a-uuid/release-override'))
        })
    })

    describe('DELETE /admin/variants/:id', () => {
        it('deletes a manual variant that is not on a product and frees its SKU', async () => {
            const variant = await createManualVariant(admin)

            const res = await admin.delete(`/admin/variants/${variant.id}`)

            expectOk(res, 200, 'VARIANT_DELETE_SUCCESS')
            expect(res.json().data).toBeNull()
            expect(await variantBySku(admin, variant.sku)).toBeUndefined()
            expect((await admin.post('/admin/variants', manualVariantBody({sku: variant.sku}))).statusCode).toBe(201)
        })

        it('refuses a manual variant that is on a product, a synced variant and a held one', async () => {
            const product = await createProduct(admin)
            const attached = await createManualVariant(admin, {productId: product.id})
            const seeded = await seedVariants(ctx.app, [{}, {}])
            const [syncedId, heldId] = await Promise.all(seeded.items.map(async (i) => (await variantBySku(admin, i.sku)).id))
            await editVariant(admin, heldId, {stock: 1})

            for (const id of [attached.id, syncedId, heldId]) {
                expectError(await admin.delete(`/admin/variants/${id}`), 409, 'VARIANT_NOT_DELETABLE')
            }
            expect(await variantBySku(admin, attached.sku)).toBeDefined()
        })

        it('answers 404 when deleting twice and 400 for a malformed id', async () => {
            const variant = await createManualVariant(admin)
            await admin.delete(`/admin/variants/${variant.id}`)

            expectError(await admin.delete(`/admin/variants/${variant.id}`), 404, 'VARIANT_NOT_FOUND')
            expectValidationError(await admin.delete('/admin/variants/not-a-uuid'))
        })
    })

    describe('access control', () => {
        it('is admin only, and writes also need the CSRF header', async () => {
            const shopper = (await createUserSession(ctx)).api
            const noCsrf = apiWithoutCsrf(ctx.app, adminSession.session)
            const variant = await createManualVariant(admin)
            const calls: ['GET' | 'POST' | 'PATCH' | 'DELETE', string, unknown?][] = [
                ['GET', '/admin/variants'],
                ['POST', '/admin/variants', manualVariantBody()],
                ['PATCH', `/admin/variants/${variant.id}`, {price: 1}],
                ['POST', `/admin/variants/${variant.id}/release-override`, {}],
                ['DELETE', `/admin/variants/${variant.id}`],
            ]

            for (const [method, url, body] of calls) {
                expect([401, 403]).toContain((await anonymous.request(method, url, body)).statusCode)
                expect((await shopper.request(method, url, body)).statusCode).toBe(403)
                if (method !== 'GET') expect([401, 403]).toContain((await noCsrf.request(method, url, body)).statusCode)
            }
            expect(await variantBySku(admin, variant.sku)).toMatchObject({price: 1000}) // untouched
        })
    })
})

async function seedVariantSku(product: { variants: { sku: string }[] }) {
    return product.variants[0].sku
}
