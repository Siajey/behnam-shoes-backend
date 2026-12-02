import {beforeAll, describe, expect, it} from '@jest/globals'

import {UserRole} from '@api/users/domain'

import {TestContext, testContextE2e} from '../test-context.e2e'
import {Api, anonymousApi, createUserSession, expectError, expectValidationError} from '../../util/test.util'
import {
    createPublishedManualProduct,
    createPublishedProduct,
    editVariant,
    stockOf,
    variantBySku,
} from '../product/product-test.util'
import {getCart, putInCart} from '../cart/cart-test.util'
import {createCoupon} from '../discount/discount-test.util'
import {ensureShippingMethods} from '../shipping/shipping-test.util'
import {
    Customer,
    adminStatus,
    createCustomer,
    fillCart,
    getAdminOrder,
    newKey,
    orderSystemUseCases,
    placeOk,
    placeOrder,
} from './order-test.util'

describe('Orders: stock of manual and held variants (e2e)', () => {
    let ctx: TestContext
    let admin: Api
    let anonymous: Api
    let sys: ReturnType<typeof orderSystemUseCases>

    beforeAll(async () => {
        ctx = await testContextE2e()
        admin = (await createUserSession(ctx, UserRole.ADMIN)).api
        anonymous = anonymousApi(ctx.app)
        sys = orderSystemUseCases(ctx.app)
        await ensureShippingMethods(admin)
    })

    const manual = (...stocks: number[]) => createPublishedManualProduct(admin, stocks.map((stock) => ({stock})))
    const stock = (product: {id: string; variantIds: string[]}, i = 0) => stockOf(admin, product.id, product.variantIds[i])
    const shopper = async (variantId: string, quantity: number): Promise<Customer> => {
        const customer = await createCustomer(ctx)
        await fillCart(customer.api, [{variantId, quantity}])
        return customer
    }
    const buy = async (product: {variantIds: string[]}, quantity: number) => {
        const customer = await shopper(product.variantIds[0], quantity)
        return {customer, order: await placeOk(customer)}
    }
    const paid = async (orderId: string) => sys.markPaid.execute(orderId)
    const publicVariant = async (productId: string, variantId: string) =>
        ((await anonymous.get(`/products/${productId}`)).json().data.variants as any[]).find((v) => v.id === variantId)

    describe('placing an order', () => {
        it('takes the stock of a manual variant', async () => {
            const p = await manual(10)

            await buy(p, 3)

            expect(await stock(p)).toBe(7)
        })

        it('adds up over several orders', async () => {
            const p = await manual(10)

            await buy(p, 3)
            await buy(p, 4)

            expect(await stock(p)).toBe(3)
        })

        it('takes every line of an order, from several variants and products', async () => {
            const [a, b] = [await manual(10, 10), await manual(10)]
            const customer = await createCustomer(ctx)
            await fillCart(customer.api, [{variantId: a.variantIds[0], quantity: 2}, {variantId: a.variantIds[1], quantity: 3}, {variantId: b.variantIds[0], quantity: 1}])

            await placeOk(customer)

            expect([await stock(a, 0), await stock(a, 1), await stock(b)]).toEqual([8, 7, 9])
        })

        it('leaves the stock of normal synced variants alone (accounting owns it)', async () => {
            const synced = await createPublishedProduct(ctx.app, admin, {variants: [{stock: 10}]})
            const customer = await shopper(synced.variantIds[0], 4)

            await placeOk(customer)

            expect(await stockOf(admin, synced.id, synced.variantIds[0])).toBe(10)
        })

        it('treats a synced variant that an admin edited (held) like a manual one', async () => {
            const synced = await createPublishedProduct(ctx.app, admin, {variants: [{stock: 10}]})
            const id = (await variantBySku(admin, synced.variants[0].sku)).id
            await editVariant(admin, id, {stock: 10})
            const customer = await shopper(synced.variantIds[0], 4)

            await placeOk(customer)

            expect(await stockOf(admin, synced.id, synced.variantIds[0])).toBe(6)
        })

        it('takes stock only for the manual lines of a mixed order', async () => {
            const [m, s] = [await manual(10), await createPublishedProduct(ctx.app, admin, {variants: [{stock: 10}]})]
            const customer = await createCustomer(ctx)
            await fillCart(customer.api, [{variantId: m.variantIds[0], quantity: 2}, {variantId: s.variantIds[0], quantity: 2}])

            await placeOk(customer)

            expect([await stock(m), await stockOf(admin, s.id, s.variantIds[0])]).toEqual([8, 10])
        })

        it('keeps the cart and shows the manual variant in the admin order lines', async () => {
            const p = await manual(10)
            const {customer, order} = await buy(p, 2)

            expect((await getCart(customer.api)).items).toHaveLength(1)
            const line = (await getAdminOrder(admin, order.id)).lines[0]
            expect(line).toMatchObject({variantId: p.variantIds[0], sku: p.skus[0], externalSource: 'manual'})
        })

        it('shows a sold-out variant as unavailable and lets others add it again once stock returns', async () => {
            const p = await manual(3)
            const {customer, order} = await buy(p, 3)

            expect(await stock(p)).toBe(0)
            expect(await publicVariant(p.id, p.variantIds[0])).toMatchObject({isAvailable: false})
            expect((await anonymous.get(`/products/${p.id}`)).json().data.inStock).toBe(false)
            const other = await createCustomer(ctx)
            expectError(await other.api.post('/cart/items', {variantId: p.variantIds[0], quantity: 1}), 409, 'CART_VARIANT_UNAVAILABLE')

            await customer.api.post(`/orders/${order.id}/cancel`)

            expect(await publicVariant(p.id, p.variantIds[0])).toMatchObject({isAvailable: true})
            expect((await other.api.post('/cart/items', {variantId: p.variantIds[0], quantity: 1})).statusCode).toBe(200)
        })

        it('does not take stock again when the order is paid, or paid twice', async () => {
            const p = await manual(10)
            const {order} = await buy(p, 3)

            await paid(order.id)
            await paid(order.id)

            expect(await stock(p)).toBe(7)
        })
    })

    describe('competing for the last units', () => {
        it('gives the last unit to exactly one of two parallel orders', async () => {
            const p = await manual(1)
            const [one, two] = [await shopper(p.variantIds[0], 1), await shopper(p.variantIds[0], 1)]

            const results = await Promise.all([placeOrder(one), placeOrder(two)])

            expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409])
            const failed = results.find((r) => r.statusCode === 409)!
            expect(['VARIANT_INSUFFICIENT_STOCK', 'CART_CHECKOUT_BLOCKED']).toContain(failed.json().code)
            expect(await stock(p)).toBe(0)
            const orders = [one, two].map((c) => c.api.get('/orders'))
            expect((await Promise.all(orders)).flatMap((r) => r.json().data.items)).toHaveLength(1)
        })

        it('names the short variants when the race is lost at the stock step', async () => {
            const p = await manual(1)
            const [one, two] = [await shopper(p.variantIds[0], 1), await shopper(p.variantIds[0], 1)]

            const results = await Promise.all([placeOrder(one), placeOrder(two)])

            const failed = results.find((r) => r.statusCode === 409)!.json()
            if (failed.code === 'VARIANT_INSUFFICIENT_STOCK') expect(failed.details.variantIds).toEqual([p.variantIds[0]])
        })

        it('blocks a later shopper at checkout when the stock is already gone (the cart sees live stock)', async () => {
            const p = await manual(3)
            const [first, second] = [await shopper(p.variantIds[0], 2), await shopper(p.variantIds[0], 2)]
            await placeOk(first)

            expectError(await placeOrder(second), 409, 'CART_CHECKOUT_BLOCKED')

            expect(await stock(p)).toBe(1)
        })

        it('does not leak stock when a placement fails after taking it (coupon limit race)', async () => {
            const p = await manual(10)
            const coupon = await createCoupon(admin, {value: 10, usageLimitTotal: 1})
            const [one, two] = [await shopper(p.variantIds[0], 1), await shopper(p.variantIds[0], 1)]
            for (const c of [one, two]) expect((await c.api.put('/cart/coupon', {code: coupon.code})).statusCode).toBe(200)

            const results = await Promise.all([placeOrder(one), placeOrder(two)])

            expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409])
            expect(await stock(p)).toBe(9) // only the winner holds stock
        })

        it('takes the stock once for parallel requests with the same idempotency key', async () => {
            const p = await manual(10)
            const customer = await shopper(p.variantIds[0], 3)
            const key = newKey()

            const results = await Promise.all([placeOrder(customer, {}, key), placeOrder(customer, {}, key)])

            expect(results.map((r) => r.statusCode)).toEqual([201, 201])
            expect(results[0].json().data.id).toBe(results[1].json().data.id)
            expect(await stock(p)).toBe(7)
        })

        it('takes the stock once when the same key is replayed later', async () => {
            const p = await manual(10)
            const customer = await shopper(p.variantIds[0], 3)
            const key = newKey()
            await placeOk(customer, {}, key)

            expect((await placeOrder(customer, {}, key)).statusCode).toBe(201)

            expect(await stock(p)).toBe(7)
        })
    })

    describe('placements that fail do not take stock', () => {
        it.each([
            ['a stale expectedTotal', {expectedTotal: 1}, 409, 'ORDER_PRICE_CHANGED'],
            ['an unknown shipping method', {shippingMethod: 'no_such_method'}, 404, 'SHIPPING_METHOD_NOT_FOUND'],
        ])('%s', async (_label, body, status, code) => {
            const p = await manual(10)
            const customer = await shopper(p.variantIds[0], 3)

            expectError(await placeOrder(customer, body), status, code)

            expect(await stock(p)).toBe(10)
        })

        it('an invalid body and an empty cart', async () => {
            const p = await manual(10)
            const customer = await createCustomer(ctx)

            expectValidationError(await placeOrder(customer, {addressId: 'nope'}))
            expectError(await placeOrder(customer), 409, 'CART_CHECKOUT_BLOCKED')

            expect(await stock(p)).toBe(10)
        })
    })

    describe('restoring stock', () => {
        it('puts the stock back when the shopper cancels, once', async () => {
            const p = await manual(10)
            const {customer, order} = await buy(p, 4)
            expect(await stock(p)).toBe(6)

            expect((await customer.api.post(`/orders/${order.id}/cancel`)).statusCode).toBe(200)
            expect(await stock(p)).toBe(10)

            expectError(await customer.api.post(`/orders/${order.id}/cancel`), 409, 'ORDER_INVALID_STATUS_TRANSITION')
            expect(await stock(p)).toBe(10)
        })

        it('puts every line back', async () => {
            const p = await manual(10, 10)
            const customer = await createCustomer(ctx)
            await fillCart(customer.api, [{variantId: p.variantIds[0], quantity: 2}, {variantId: p.variantIds[1], quantity: 5}])
            const order = await placeOk(customer)

            await customer.api.post(`/orders/${order.id}/cancel`)

            expect([await stock(p, 0), await stock(p, 1)]).toEqual([10, 10])
        })

        it.each(['paid', 'processing'])('puts the stock back when an admin cancels a %s order', async (state) => {
            const p = await manual(10)
            const {order} = await buy(p, 3)
            await paid(order.id)
            if (state === 'processing') await adminStatus(admin, order.id, {action: 'startProcessing'})

            expect((await adminStatus(admin, order.id, {action: 'cancel'})).statusCode).toBe(200)

            expect(await stock(p)).toBe(10)
        })

        it('keeps the stock reduced for an order that cannot be cancelled any more', async () => {
            const p = await manual(10)
            const {customer, order} = await buy(p, 3)
            await paid(order.id)

            expectError(await customer.api.post(`/orders/${order.id}/cancel`), 409, 'ORDER_INVALID_STATUS_TRANSITION') // the shopper may only cancel unpaid orders
            await adminStatus(admin, order.id, {action: 'startProcessing'})
            await adminStatus(admin, order.id, {action: 'ship'})
            expectError(await adminStatus(admin, order.id, {action: 'cancel'}), 409, 'ORDER_INVALID_STATUS_TRANSITION')

            expect(await stock(p)).toBe(7)
        })

        it('keeps the stock reduced for delivered orders', async () => {
            const p = await manual(10)
            const {order} = await buy(p, 3)
            await paid(order.id)
            for (const action of ['startProcessing', 'ship', 'deliver']) await adminStatus(admin, order.id, {action})

            expect(await stock(p)).toBe(7)
        })

        it('adds back to the stock an admin set in the meantime (the number is "available now")', async () => {
            const p = await manual(10)
            const {customer, order} = await buy(p, 3)
            await editVariant(admin, p.variantIds[0], {stock: 20})

            await customer.api.post(`/orders/${order.id}/cancel`)

            expect(await stock(p)).toBe(23)
        })

        it('does not add stock for normal synced variants', async () => {
            const synced = await createPublishedProduct(ctx.app, admin, {variants: [{stock: 10}]})
            const customer = await shopper(synced.variantIds[0], 3)
            const order = await placeOk(customer)

            await customer.api.post(`/orders/${order.id}/cancel`)

            expect(await stockOf(admin, synced.id, synced.variantIds[0])).toBe(10)
        })

        it('releases the coupon and the stock together', async () => {
            const p = await manual(10)
            const coupon = await createCoupon(admin, {value: 10, usageLimitTotal: 1})
            const customer = await shopper(p.variantIds[0], 2)
            await customer.api.put('/cart/coupon', {code: coupon.code})
            const order = await placeOk(customer)
            expect((await admin.get(`/admin/coupons/${coupon.id}/usage`)).json().data.reserved).toBe(1)

            await customer.api.post(`/orders/${order.id}/cancel`)

            expect(await stock(p)).toBe(10)
            expect((await admin.get(`/admin/coupons/${coupon.id}/usage`)).json().data).toMatchObject({reserved: 0, released: 1})
        })

        it('still restores what a held variant took after it was handed back to accounting', async () => {
            const synced = await createPublishedProduct(ctx.app, admin, {variants: [{stock: 10}]})
            const id = (await variantBySku(admin, synced.variants[0].sku)).id
            await editVariant(admin, id, {stock: 10})
            const customer = await shopper(synced.variantIds[0], 3)
            const order = await placeOk(customer)
            await admin.post(`/admin/variants/${id}/release-override`)

            await customer.api.post(`/orders/${order.id}/cancel`)

            expect(await stockOf(admin, synced.id, synced.variantIds[0])).toBe(10)
        })

        it('lets a cancelled shopper order again', async () => {
            const p = await manual(3)
            const {customer, order} = await buy(p, 3)
            await customer.api.post(`/orders/${order.id}/cancel`)

            expect((await putInCart(customer.api, p.variantIds[0], 3)).items[0].quantity).toBe(3)
            expect((await placeOrder(customer)).statusCode).toBe(201)
            expect(await stock(p)).toBe(0)
        })
    })
})
