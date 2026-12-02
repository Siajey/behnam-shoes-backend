import {beforeAll, describe, expect, it} from '@jest/globals'

import {IReleaseVariantStock, IReserveVariantStock} from '@api/product/application'
import {UserRole} from '@api/users/domain'
import {RELEASE_VARIANT_STOCK, RESERVE_VARIANT_STOCK} from '@common/di'

import {TestContext, testContextE2e} from '../test-context.e2e'
import {Api, createUserSession, randomId} from '../../util/test.util'
import {createManualVariant, editVariant, seedVariants, stockOfSku, variantBySku} from './product-test.util'

describe('Stock reservations: reserve and release (e2e)', () => {
    let ctx: TestContext
    let admin: Api
    let reserve: IReserveVariantStock
    let release: IReleaseVariantStock

    beforeAll(async () => {
        ctx = await testContextE2e()
        admin = (await createUserSession(ctx, UserRole.ADMIN)).api
        reserve = ctx.app.get<IReserveVariantStock>(RESERVE_VARIANT_STOCK, {strict: false})
        release = ctx.app.get<IReleaseVariantStock>(RELEASE_VARIANT_STOCK, {strict: false})
    })

    const manual = (stock: number) => createManualVariant(admin, {stock})
    const take = (orderId: string, items: {variantId: string; quantity: number}[], allowShortfall = false) =>
        reserve.execute({orderId, items, allowShortfall})
    const short = (variantIds: string[]) => ({code: 'VARIANT_INSUFFICIENT_STOCK', status: 409, details: {variantIds}})

    describe('reserve (strict)', () => {
        it('takes the stock of a manual variant', async () => {
            const v = await manual(10)

            const result = await take(randomId(), [{variantId: v.id, quantity: 3}])

            expect(result).toEqual({shortages: []})
            expect(await stockOfSku(admin, v.sku)).toBe(7)
        })

        it('can take everything and exactly the last unit', async () => {
            const v = await manual(2)

            await take(randomId(), [{variantId: v.id, quantity: 2}])

            expect(await stockOfSku(admin, v.sku)).toBe(0)
        })

        it('takes from several variants and sums repeated entries of one variant', async () => {
            const [a, b] = [await manual(10), await manual(10)]

            await take(randomId(), [{variantId: a.id, quantity: 2}, {variantId: b.id, quantity: 4}, {variantId: a.id, quantity: 3}])

            expect([await stockOfSku(admin, a.sku), await stockOfSku(admin, b.sku)]).toEqual([5, 6])
        })

        it('is all or nothing: a shortage takes nothing and names the short variants', async () => {
            const [ok, low] = [await manual(10), await manual(1)]
            const orderId = randomId()

            await expect(take(orderId, [{variantId: ok.id, quantity: 4}, {variantId: low.id, quantity: 2}])).rejects.toMatchObject(short([low.id]))

            expect(await stockOfSku(admin, ok.sku)).toBe(10)
            expect(await stockOfSku(admin, low.sku)).toBe(1)
            expect((await release.execute(orderId)).released).toBe(0) // nothing was recorded
        })

        it('names every short variant', async () => {
            const [a, b] = [await manual(1), await manual(1)]

            const error = await take(randomId(), [{variantId: a.id, quantity: 5}, {variantId: b.id, quantity: 5}]).catch((e) => e)

            expect(error.details.variantIds.sort()).toEqual([a.id, b.id].sort())
        })

        it('rejects a variant that is out of stock', async () => {
            const v = await manual(0)

            await expect(take(randomId(), [{variantId: v.id, quantity: 1}])).rejects.toMatchObject(short([v.id]))
        })

        it('does nothing for an empty list, unknown variants, and variants accounting controls', async () => {
            const synced = await seedVariants(ctx.app, [{stock: 2}])
            const syncedId = (await variantBySku(admin, synced.items[0].sku)).id

            expect(await take(randomId(), [])).toEqual({shortages: []})
            expect(await take(randomId(), [{variantId: randomId(), quantity: 5}])).toEqual({shortages: []})
            // a synced variant is never reserved, even when more is asked than there is in stock
            expect(await take(randomId(), [{variantId: syncedId, quantity: 50}])).toEqual({shortages: []})
            expect(await stockOfSku(admin, synced.items[0].sku)).toBe(2)
        })

        it('treats a held (edited) synced variant like a manual one', async () => {
            const synced = await seedVariants(ctx.app, [{stock: 5}])
            const id = (await variantBySku(admin, synced.items[0].sku)).id
            await editVariant(admin, id, {stock: 5}) // holds it

            await take(randomId(), [{variantId: id, quantity: 2}])
            expect(await stockOfSku(admin, synced.items[0].sku)).toBe(3)
            await expect(take(randomId(), [{variantId: id, quantity: 9}])).rejects.toMatchObject(short([id]))

            await admin.post(`/admin/variants/${id}/release-override`) // handed back: no longer reserved
            await take(randomId(), [{variantId: id, quantity: 2}])
            expect(await stockOfSku(admin, synced.items[0].sku)).toBe(3)
        })

        it('is idempotent per order: asking again for the same order takes nothing more', async () => {
            const v = await manual(10)
            const orderId = randomId()
            await take(orderId, [{variantId: v.id, quantity: 3}])

            expect(await take(orderId, [{variantId: v.id, quantity: 3}])).toEqual({shortages: []})
            expect(await take(orderId, [{variantId: v.id, quantity: 9}])).toEqual({shortages: []}) // even with other items

            expect(await stockOfSku(admin, v.sku)).toBe(7)
        })

        it('keeps orders independent', async () => {
            const v = await manual(10)

            await take(randomId(), [{variantId: v.id, quantity: 3}])
            await take(randomId(), [{variantId: v.id, quantity: 4}])

            expect(await stockOfSku(admin, v.sku)).toBe(3)
        })
    })

    describe('reserve (lenient, for a late payment)', () => {
        it('takes what is there and reports what is missing', async () => {
            const v = await manual(2)

            const result = await take(randomId(), [{variantId: v.id, quantity: 5}], true)

            expect(result.shortages).toEqual([{variantId: v.id, requested: 5, reserved: 2}])
            expect(await stockOfSku(admin, v.sku)).toBe(0) // never negative
        })

        it('reports a variant with no stock and records nothing for it', async () => {
            const [empty, ok] = [await manual(0), await manual(5)]
            const orderId = randomId()

            const result = await take(orderId, [{variantId: empty.id, quantity: 1}, {variantId: ok.id, quantity: 2}], true)

            expect(result.shortages).toEqual([{variantId: empty.id, requested: 1, reserved: 0}])
            expect(await stockOfSku(admin, ok.sku)).toBe(3)
            expect((await release.execute(orderId)).released).toBe(1) // only the variant that took something
        })

        it('has no shortage when there is enough', async () => {
            const v = await manual(5)

            expect((await take(randomId(), [{variantId: v.id, quantity: 5}], true)).shortages).toEqual([])
        })
    })

    describe('release', () => {
        it('puts back exactly what the order took, once', async () => {
            const [a, b] = [await manual(10), await manual(10)]
            const orderId = randomId()
            await take(orderId, [{variantId: a.id, quantity: 3}, {variantId: b.id, quantity: 4}])

            expect(await release.execute(orderId)).toEqual({released: 2})
            expect([await stockOfSku(admin, a.sku), await stockOfSku(admin, b.sku)]).toEqual([10, 10])

            expect(await release.execute(orderId)).toEqual({released: 0})
            expect([await stockOfSku(admin, a.sku), await stockOfSku(admin, b.sku)]).toEqual([10, 10])
        })

        it('does nothing for an order that took no stock', async () => {
            expect(await release.execute(randomId())).toEqual({released: 0})
        })

        it('restores only what was really taken after a partial (lenient) reservation', async () => {
            const v = await manual(2)
            const orderId = randomId()
            await take(orderId, [{variantId: v.id, quantity: 5}], true)

            await release.execute(orderId)

            expect(await stockOfSku(admin, v.sku)).toBe(2)
        })

        it('adds to the current stock when an admin changed it in the meantime', async () => {
            const v = await manual(10)
            const orderId = randomId()
            await take(orderId, [{variantId: v.id, quantity: 3}])
            await editVariant(admin, v.id, {stock: 20})

            await release.execute(orderId)

            expect(await stockOfSku(admin, v.sku)).toBe(23)
        })

        it('does not touch the stock of other orders', async () => {
            const v = await manual(10)
            const [one, two] = [randomId(), randomId()]
            await take(one, [{variantId: v.id, quantity: 2}])
            await take(two, [{variantId: v.id, quantity: 3}])

            await release.execute(one)

            expect(await stockOfSku(admin, v.sku)).toBe(7)
        })

        it('allows reserving the same order again after it was released', async () => {
            const v = await manual(10)
            const orderId = randomId()
            await take(orderId, [{variantId: v.id, quantity: 3}])
            await release.execute(orderId)

            await take(orderId, [{variantId: v.id, quantity: 3}])

            expect(await stockOfSku(admin, v.sku)).toBe(7)
        })
    })

    describe('concurrency', () => {
        it('lets exactly one of two parallel orders take the last unit', async () => {
            const v = await manual(1)

            const results = await Promise.allSettled([take(randomId(), [{variantId: v.id, quantity: 1}]), take(randomId(), [{variantId: v.id, quantity: 1}])])

            expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
            const rejected = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')!
            expect(rejected.reason).toMatchObject(short([v.id]))
            expect(await stockOfSku(admin, v.sku)).toBe(0)
        })

        it('never oversells under many parallel orders', async () => {
            const v = await manual(3)

            const results = await Promise.allSettled(Array.from({length: 8}, () => take(randomId(), [{variantId: v.id, quantity: 1}])))

            expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3)
            expect(await stockOfSku(admin, v.sku)).toBe(0)
        })

        it('does not deadlock when two orders take the same variants in opposite order', async () => {
            const [a, b] = [await manual(10), await manual(10)]

            const results = await Promise.allSettled([
                take(randomId(), [{variantId: a.id, quantity: 1}, {variantId: b.id, quantity: 1}]),
                take(randomId(), [{variantId: b.id, quantity: 1}, {variantId: a.id, quantity: 1}]),
            ])

            expect(results.every((r) => r.status === 'fulfilled')).toBe(true)
            expect([await stockOfSku(admin, a.sku), await stockOfSku(admin, b.sku)]).toEqual([8, 8])
        })

        it('releases an order once even when released in parallel', async () => {
            const v = await manual(10)
            const orderId = randomId()
            await take(orderId, [{variantId: v.id, quantity: 4}])

            const results = await Promise.all([release.execute(orderId), release.execute(orderId), release.execute(orderId)])

            expect(results.reduce((sum, r) => sum + r.released, 0)).toBe(1)
            expect(await stockOfSku(admin, v.sku)).toBe(10)
        })
    })
})
