import {afterEach, beforeAll, describe, expect, it, jest} from '@jest/globals'

import {IReleaseClosedOrderStock} from '@api/order/application'
import {ReleaseClosedOrderStockJob} from '@api/order/infrastructure'
import {IReserveVariantStock} from '@api/product/application'
import {UserRole} from '@api/users/domain'
import {RELEASE_CLOSED_ORDER_STOCK, RESERVE_VARIANT_STOCK} from '@common/di'

import {TestContext, testContextE2e} from '../test-context.e2e'
import {Api, createUserSession, withNowPlus} from '../../util/test.util'
import {createPublishedManualProduct, createPublishedProduct, editVariant, stockOf, variantBySku} from '../product/product-test.util'
import {createCoupon} from '../discount/discount-test.util'
import {ensureShippingMethods} from '../shipping/shipping-test.util'
import {
    PAYMENT_WINDOW_MS,
    adminStatus,
    createCustomer,
    fillCart,
    getAdminOrder,
    orderSystemUseCases,
    placeOk,
    statusesOf,
} from './order-test.util'

describe('Orders: stock on expiry, late payment and recovery (e2e)', () => {
    let ctx: TestContext
    let admin: Api
    let sys: ReturnType<typeof orderSystemUseCases>
    let recover: IReleaseClosedOrderStock
    let reserve: IReserveVariantStock

    beforeAll(async () => {
        ctx = await testContextE2e()
        admin = (await createUserSession(ctx, UserRole.ADMIN)).api
        sys = orderSystemUseCases(ctx.app)
        recover = ctx.app.get<IReleaseClosedOrderStock>(RELEASE_CLOSED_ORDER_STOCK, {strict: false})
        reserve = ctx.app.get<IReserveVariantStock>(RESERVE_VARIANT_STOCK, {strict: false})
        await ensureShippingMethods(admin)
    })

    afterEach(async () => jest.restoreAllMocks())

    const manual = (stock: number) => createPublishedManualProduct(admin, [{stock}])
    const stock = (p: {id: string; variantIds: string[]}) => stockOf(admin, p.id, p.variantIds[0])
    const buy = async (variantId: string, quantity: number) => {
        const customer = await createCustomer(ctx)
        await fillCart(customer.api, [{variantId, quantity}])
        return {customer, order: await placeOk(customer)}
    }
    const expireAll = () => withNowPlus(PAYMENT_WINDOW_MS + 60_000, () => sys.expireUnpaid.execute())
    const statusOf = async (id: string) => (await getAdminOrder(admin, id)).status as string

    describe('an order that expires unpaid', () => {
        it('gives its stock back, and only once', async () => {
            const p = await manual(10)
            const {order} = await buy(p.variantIds[0], 4)
            expect(await stock(p)).toBe(6)

            await expireAll()
            expect(await statusOf(order.id)).toBe('expired')
            expect(await stock(p)).toBe(10)

            await expireAll()
            expect(await stock(p)).toBe(10)
        })

        it('gives back every line and the coupon together', async () => {
            const p = await createPublishedManualProduct(admin, [{stock: 10}, {stock: 10}])
            const coupon = await createCoupon(admin, {value: 10, usageLimitTotal: 1})
            const customer = await createCustomer(ctx)
            await fillCart(customer.api, [{variantId: p.variantIds[0], quantity: 2}, {variantId: p.variantIds[1], quantity: 3}])
            await customer.api.put('/cart/coupon', {code: coupon.code})
            await placeOk(customer)

            await expireAll()

            expect([await stockOf(admin, p.id, p.variantIds[0]), await stockOf(admin, p.id, p.variantIds[1])]).toEqual([10, 10])
            expect((await admin.get(`/admin/coupons/${coupon.id}/usage`)).json().data).toMatchObject({reserved: 0, released: 1})
        })

        it('does not touch the stock of paid orders or of normal synced variants', async () => {
            const p = await manual(10)
            const synced = await createPublishedProduct(ctx.app, admin, {variants: [{stock: 10}]})
            const {order: paidOrder} = await buy(p.variantIds[0], 3)
            await sys.markPaid.execute(paidOrder.id)
            await buy(synced.variantIds[0], 2)

            await expireAll()

            expect(await stock(p)).toBe(7)
            expect(await stockOf(admin, synced.id, synced.variantIds[0])).toBe(10)
        })

        it('lets another shopper buy what was held', async () => {
            const p = await manual(2)
            await buy(p.variantIds[0], 2)
            const waiting = await createCustomer(ctx)
            expect((await waiting.api.post('/cart/items', {variantId: p.variantIds[0], quantity: 1})).statusCode).toBe(409)

            await expireAll()

            expect((await waiting.api.post('/cart/items', {variantId: p.variantIds[0], quantity: 2})).statusCode).toBe(200)
        })
    })

    describe('a payment that arrives after the order expired', () => {
        it('takes the stock again when it is still there', async () => {
            const p = await manual(10)
            const {order} = await buy(p.variantIds[0], 3)
            await expireAll()
            expect(await stock(p)).toBe(10)

            await sys.markPaid.execute(order.id)

            expect(await statusOf(order.id)).toBe('paid')
            expect(await stock(p)).toBe(7)
        })

        it('takes what is left when another order took the stock meanwhile, never going below zero', async () => {
            const p = await manual(5)
            const {order: late} = await buy(p.variantIds[0], 3)
            await expireAll()
            await buy(p.variantIds[0], 4) // another shopper: stock 1 left

            await sys.markPaid.execute(late.id) // lenient: money is already taken

            expect(await statusOf(late.id)).toBe('paid')
            expect(await stock(p)).toBe(0)
            expect(statusesOf((await getAdminOrder(admin, late.id)).timeline)).toEqual(['pending_payment', 'paid','expired'])
        })

        it('restores exactly what the late payment took when the order is cancelled afterwards', async () => {
            const p = await manual(5)
            const {order: late} = await buy(p.variantIds[0], 3)
            await expireAll()
            await buy(p.variantIds[0], 4)
            await sys.markPaid.execute(late.id) // took 1 of the 3
            expect(await stock(p)).toBe(0)

            await adminStatus(admin, late.id, {action: 'cancel'})

            expect(await stock(p)).toBe(1)
        })

        it('takes the stock only once when the late payment is reported twice', async () => {
            const p = await manual(10)
            const {order} = await buy(p.variantIds[0], 3)
            await expireAll()

            await sys.markPaid.execute(order.id)
            await sys.markPaid.execute(order.id)

            expect(await stock(p)).toBe(7)
        })

        it('does not touch normal synced variants', async () => {
            const synced = await createPublishedProduct(ctx.app, admin, {variants: [{stock: 10}]})
            const {order} = await buy(synced.variantIds[0], 3)
            await expireAll()

            await sys.markPaid.execute(order.id)

            expect(await stockOf(admin, synced.id, synced.variantIds[0])).toBe(10)
        })
    })

    describe('the safety net (ReleaseClosedOrderStock)', () => {
        const strandedOrder = async (qty = 3) => {
            const p = await manual(10)
            const {customer, order} = await buy(p.variantIds[0], qty)
            await customer.api.post(`/orders/${order.id}/cancel`)
            expect(await stock(p)).toBe(10)
            await reserve.execute({orderId: order.id, items: [{variantId: p.variantIds[0], quantity: qty}]})
            expect(await stock(p)).toBe(10 - qty)
            return {p, order}
        }

        it('puts back stock that a closed order still holds', async () => {
            const {p} = await strandedOrder(3)

            const result = await recover.execute()

            expect(result.released).toBeGreaterThanOrEqual(1)
            expect(await stock(p)).toBe(10)
        })

        it('also recovers expired orders', async () => {
            const p = await manual(10)
            const {order} = await buy(p.variantIds[0], 2)
            await expireAll()
            await reserve.execute({orderId: order.id, items: [{variantId: p.variantIds[0], quantity: 2}]})

            await recover.execute()

            expect(await stock(p)).toBe(10)
        })

        it('is idempotent and leaves open orders alone', async () => {
            const open = await manual(10)
            await buy(open.variantIds[0], 4)
            const {p} = await strandedOrder(2)

            await recover.execute()
            const again = await recover.execute()

            expect(again.released).toBe(0)
            expect(await stock(p)).toBe(10)
            expect(await stock(open)).toBe(6)
        })

        it('does not touch paid orders', async () => {
            const p = await manual(10)
            const {order} = await buy(p.variantIds[0], 3)
            await sys.markPaid.execute(order.id)

            await recover.execute()

            expect(await stock(p)).toBe(7)
        })

        it('is run by the job, which never throws', async () => {
            const {p} = await strandedOrder(2)
            const job = ctx.app.get(ReleaseClosedOrderStockJob, {strict: false})

            await job.run()
            expect(await stock(p)).toBe(10)

            jest.spyOn(recover, 'execute').mockRejectedValueOnce(new Error('boom'))
            await expect(job.run()).resolves.toBeUndefined()
        })
    })

    describe('held variants', () => {
        it('give their stock back on expiry like manual ones', async () => {
            const synced = await createPublishedProduct(ctx.app, admin, {variants: [{stock: 10}]})
            const id = (await variantBySku(admin, synced.variants[0].sku)).id
            await editVariant(admin, id, {stock: 10})
            const {order} = await buy(synced.variantIds[0], 4)
            expect(await stockOf(admin, synced.id, synced.variantIds[0])).toBe(6)

            await expireAll()

            expect(await statusOf(order.id)).toBe('expired')
            expect(await stockOf(admin, synced.id, synced.variantIds[0])).toBe(10)
        })
    })
})
