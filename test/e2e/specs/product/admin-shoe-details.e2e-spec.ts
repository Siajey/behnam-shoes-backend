import {beforeAll, describe, expect, it} from '@jest/globals'

import {UserRole} from '@api/users/domain'

import {TestContext, testContextE2e} from '../test-context.e2e'
import {AR_NAME, Api, FA_NAME, anonymousApi, createUserSession, expectError, expectOk, expectValidationError, omit, sleep} from '../../util/test.util'
import {
    createCategory,
    createDraftProduct,
    createProduct,
    createPublishedProduct,
    getAdminProduct,
    publishProduct,
    seedVariants,
    setGallery,
    shoeBody,
    shoeDetails,
    unpublishProduct,
} from './product-test.util'

const ALL = {
    upperMaterial: 'natural leather',
    soleMaterial: 'rubber',
    usage: 'daily',
    countryOfOrigin: 'Iran',
    closureType: 'laces',
    weightGrams: 650,
}
const TEXT_LIMITS: [string, number][] = [
    ['upperMaterial', 100],
    ['soleMaterial', 100],
    ['usage', 100],
    ['countryOfOrigin', 60],
    ['closureType', 60],
]
const TEXT_FIELDS = TEXT_LIMITS.map(([field]) => field)

describe('Admin products: shoe details (e2e)', () => {
    let ctx: TestContext
    let admin: Api
    let anonymous: Api

    beforeAll(async () => {
        ctx = await testContextE2e()
        admin = (await createUserSession(ctx, UserRole.ADMIN)).api
        anonymous = anonymousApi(ctx.app)
    })

    const create = (overrides: Record<string, unknown> = {}) => admin.post('/admin/products', shoeBody(overrides))
    const patchShoe = (id: string, shoe: Record<string, unknown>) => admin.patch(`/admin/products/${id}`, {shoe})
    const detailsOf = async (id: string) => (await getAdminProduct(admin, id)).details

    describe('POST /admin/products', () => {
        it('stores all six fields and returns them next to the gender', async () => {
            const res = await create({gender: 'men', ...ALL})

            expectOk(res, 201, 'PRODUCT_CREATE_SUCCESS')
            expect(res.json().data.details).toEqual(shoeDetails('men', ALL))
            expect(await detailsOf(res.json().data.id)).toEqual(shoeDetails('men', ALL))
        })

        it('keeps every extra field null when only the gender is sent', async () => {
            const res = await create()

            expect(res.json().data.details).toEqual(shoeDetails('unisex'))
        })

        it.each([...TEXT_FIELDS, 'weightGrams'])('accepts %s alone and leaves the others empty', async (field) => {
            const res = await create({[field]: (ALL as any)[field]})

            expect(res.statusCode).toBe(201)
            expect(res.json().data.details).toEqual(shoeDetails('unisex', {[field]: (ALL as any)[field]}))
        })

        it('treats an explicit null as not set', async () => {
            const res = await create(Object.fromEntries(Object.keys(ALL).map((k) => [k, null])))

            expect(res.statusCode).toBe(201)
            expect(res.json().data.details).toEqual(shoeDetails('unisex'))
        })

        it('trims the text fields and normalises Arabic letters to Persian', async () => {
            const res = await create(Object.fromEntries(TEXT_FIELDS.map((f) => [f, `  ${AR_NAME}  `])))

            for (const field of TEXT_FIELDS) expect(res.json().data.details[field]).toBe(FA_NAME)
        })

        it.each(TEXT_LIMITS)('accepts %s of exactly %d characters and rejects one more', async (field, limit) => {
            expect((await create({[field]: 'x'.repeat(limit)})).statusCode).toBe(201)
            expectValidationError(await create({[field]: 'x'.repeat(limit + 1)}))
        })

        it.each(TEXT_FIELDS)('rejects an empty or blank %s (use null to leave it out)', async (field) => {
            expectValidationError(await create({[field]: ''}))
            expectValidationError(await create({[field]: '   '}))
        })

        it.each([[1], [650], [10_000]])('accepts a weight of %d grams', async (weightGrams) => {
            expect((await create({weightGrams})).json().data.details.weightGrams).toBe(weightGrams)
        })

        it.each([[0], [-1], [10_001], [1.5], ['650'], [true]])('rejects the weight %p', async (weightGrams) => {
            expectValidationError(await create({weightGrams}))
        })

        it.each(TEXT_FIELDS)('rejects a non-text %s', async (field) => {
            expectValidationError(await create({[field]: 12}))
        })

        it('still requires the gender', async () => {
            expectValidationError(await admin.post('/admin/products', omit(shoeBody(ALL), 'gender')))
        })

        it('ignores the old `material` field: it is neither stored nor returned', async () => {
            const res = await create({material: 'leather'})

            expect(res.statusCode).toBe(201)
            expect(res.json().data.details).toEqual(shoeDetails('unisex'))
            expect(res.json().data.details).not.toHaveProperty('material')
            expect(await detailsOf(res.json().data.id)).not.toHaveProperty('material')
        })

        it('lets a new product be created together with its variants and details', async () => {
            const {variants} = await seedVariants(ctx.app, [{size: '40'}, {size: '41'}])

            const res = await create({...ALL, variantIds: variants.map((v) => v.id)})

            expect(res.statusCode).toBe(201)
            expect(res.json().data.details).toEqual(shoeDetails('unisex', ALL))
            expect(res.json().data.variants).toHaveLength(2)
        })
    })

    describe('PATCH /admin/products/:id (shoe)', () => {
        it('sets the new fields one by one and keeps the others', async () => {
            const product = await createProduct(admin, {gender: 'women'})
            let expected = shoeDetails('women')

            for (const [field, value] of Object.entries(ALL)) {
                const res = await patchShoe(product.id, {[field]: value})

                expectOk(res, 200, 'PRODUCT_UPDATE_SUCCESS')
                expected = {...expected, [field]: value}
                expect(res.json().data.details).toEqual(expected)
            }
            expect(await detailsOf(product.id)).toEqual(shoeDetails('women', ALL))
        })

        it('changes several fields at once, and a missing field means unchanged', async () => {
            const product = await createProduct(admin, {gender: 'men', ...ALL})

            const res = await patchShoe(product.id, {usage: 'running', weightGrams: 700})

            expect(res.json().data.details).toEqual(shoeDetails('men', {...ALL, usage: 'running', weightGrams: 700}))
        })

        it('changes the gender without touching the new fields, and the new fields without touching the gender', async () => {
            const product = await createProduct(admin, {gender: 'men', ...ALL})

            expect((await patchShoe(product.id, {gender: 'kids'})).json().data.details).toEqual(shoeDetails('kids', ALL))
            expect((await patchShoe(product.id, {closureType: 'velcro'})).json().data.details).toEqual(shoeDetails('kids', {...ALL, closureType: 'velcro'}))
        })

        it.each([...TEXT_FIELDS, 'weightGrams'])('clears %s with null and keeps the others', async (field) => {
            const product = await createProduct(admin, {gender: 'men', ...ALL})

            const res = await patchShoe(product.id, {[field]: null})

            expect(res.json().data.details).toEqual(shoeDetails('men', {...ALL, [field]: null}))
        })

        it('clears every extra field at once', async () => {
            const product = await createProduct(admin, {gender: 'men', ...ALL})

            const res = await patchShoe(product.id, Object.fromEntries(Object.keys(ALL).map((k) => [k, null])))

            expect(res.json().data.details).toEqual(shoeDetails('men'))
        })

        it('trims and normalises text, and advances updatedAt', async () => {
            const product = await createProduct(admin)
            await sleep(10)

            const res = await patchShoe(product.id, {soleMaterial: `  ${AR_NAME}  `})

            expect(res.json().data.details.soleMaterial).toBe(FA_NAME)
            expect(new Date(res.json().data.updatedAt).getTime()).toBeGreaterThan(new Date(product.updatedAt).getTime())
        })

        it.each(TEXT_LIMITS)('accepts %s of exactly %d characters and rejects one more, changing nothing', async (field, limit) => {
            const product = await createProduct(admin, {gender: 'men', ...ALL})

            expect((await patchShoe(product.id, {[field]: 'y'.repeat(limit)})).statusCode).toBe(200)
            expectValidationError(await patchShoe(product.id, {[field]: 'y'.repeat(limit + 1)}))
            expect((await detailsOf(product.id))[field]).toBe('y'.repeat(limit))
        })

        it.each([[0], [10_001], [1.5], ['650']])('rejects the weight %p and changes nothing', async (weightGrams) => {
            const product = await createProduct(admin, {gender: 'men', ...ALL})

            expectValidationError(await patchShoe(product.id, {weightGrams}))

            expect(await detailsOf(product.id)).toEqual(shoeDetails('men', ALL))
        })

        it('rejects an empty text and leaves a valid change in the same request unapplied', async () => {
            const product = await createProduct(admin, {gender: 'men', ...ALL})

            expectValidationError(await patchShoe(product.id, {usage: '', weightGrams: 999}))

            expect(await detailsOf(product.id)).toEqual(shoeDetails('men', ALL))
        })

        it('can be combined with other product fields in one request', async () => {
            const product = await createProduct(admin)

            const res = await admin.patch(`/admin/products/${product.id}`, {name: 'Renamed', shoe: {weightGrams: 800}})

            expect(res.json().data).toMatchObject({name: 'Renamed', details: shoeDetails('unisex', {weightGrams: 800})})
        })
    })

    describe('the details survive other changes to the product', () => {
        it('through a rename, publish, unpublish and attaching variants', async () => {
            const category = await createCategory(admin)
            const product = await createProduct(admin, {categoryId: category.id, gender: 'men', ...ALL})
            const {variants} = await seedVariants(ctx.app, [{size: '40'}])
            expect((await admin.post(`/admin/products/${product.id}/variants`, {variantIds: variants.map((v) => v.id)})).statusCode).toBe(200)
            await setGallery(admin, product.id, 1)

            await admin.patch(`/admin/products/${product.id}`, {name: 'New name'})
            await publishProduct(admin, product.id)
            await unpublishProduct(admin, product.id)

            expect(await detailsOf(product.id)).toEqual(shoeDetails('men', ALL))
        })
    })

    describe('what shoppers see', () => {
        let published: Awaited<ReturnType<typeof createPublishedProduct>>
        let bare: Awaited<ReturnType<typeof createPublishedProduct>>

        beforeAll(async () => {
            const category = await createCategory(admin)
            published = await createPublishedProduct(ctx.app, admin, {categoryId: category.id, gender: 'women', shoeDetails: ALL, name: `Details ${Date.now()}`})
            bare = await createPublishedProduct(ctx.app, admin, {categoryId: category.id})
        })

        it('shows the six fields in the public detail, by id and by slug', async () => {
            const byId = (await anonymous.get(`/products/${published.id}`)).json().data
            const bySlug = (await anonymous.get(`/products/slug/${published.slug}`)).json().data

            expect(byId.details).toEqual(shoeDetails('women', ALL))
            expect(bySlug.details).toEqual(shoeDetails('women', ALL))
        })

        it('shows them in the public list and in the search results', async () => {
            const listed = (await anonymous.get('/products?pageSize=100')).json().data.items.find((i: any) => i.id === published.id)
            const found = (await anonymous.get(`/products/search?q=${encodeURIComponent(published.name)}`)).json().data.items[0]

            expect(listed.details).toEqual(shoeDetails('women', ALL))
            expect(found.details).toEqual(shoeDetails('women', ALL))
        })

        it('shows nulls for a product without details, and no `material` key anywhere', async () => {
            const detail = (await anonymous.get(`/products/${bare.id}`)).json().data

            expect(detail.details).toEqual(shoeDetails('unisex'))
            expect(JSON.stringify(detail)).not.toContain('"material"')
        })

        it('follows an admin edit at once, and a cleared field shows as null', async () => {
            await patchShoe(published.id, {usage: 'hiking', soleMaterial: null})

            const detail = (await anonymous.get(`/products/${published.id}`)).json().data

            expect(detail.details).toEqual(shoeDetails('women', {...ALL, usage: 'hiking', soleMaterial: null}))
        })
    })

    describe('POST /admin/products/:id/split (the new product takes the details too)', () => {
        it('creates the split-off product with the six fields', async () => {
            const category = await createCategory(admin)
            const source = await createDraftProduct(ctx.app, admin, [{size: '40'}, {size: '41'}], {categoryId: category.id})
            const {type, name, slug, description, gender} = shoeBody()

            const res = await admin.post(`/admin/products/${source.id}/split`, {
                variantIds: [source.variants[1].id],
                newProduct: {type, name, slug, description, gender, ...ALL},
            })

            expectOk(res, 201, 'PRODUCT_SPLIT_SUCCESS')
            expect(res.json().data.created.details).toEqual(shoeDetails(gender, ALL))
        })
    })
})