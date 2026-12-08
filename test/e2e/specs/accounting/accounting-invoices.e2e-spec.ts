import {afterAll, beforeAll, beforeEach, describe, expect, it} from '@jest/globals'

import {IGetOrderInvoiceSnapshot, IListPaidOrderRefs} from '@api/order/application'
import {UserRole} from '@api/users/domain'
import {ENQUEUE_INVOICE_JOBS, GET_ORDER_INVOICE_SNAPSHOT, LIST_PAID_ORDER_REFS} from '@common/di'

import {TestContext, testContextE2e} from '../test-context.e2e'
import {
    Api,
    createUserSession,
    expectError,
    expectValidationError,
    randomId,
    uid,
    UserSession,
    withNowPlus
} from '../..//util/test.util'
import {
    createCategory,
    createProduct,
    createPublishedManualProduct,
    publishProduct,
    setGallery,
    upsertUseCase,
    variantRepository
} from '../product/product-test.util'
import {createCoupon, discountTracker, scope} from '../discount/discount-test.util'
import {ensureShippingMethods, methodTracker, rateFor} from '../shipping/shipping-test.util'
import {adminStatus, createCustomer, Customer, fillCart, orderSystemUseCases, placeOk} from '../order/order-test.util'
import {
    adminJob,
    adminJobs,
    auditOf,
    claim,
    createAgent,
    DAY,
    drainJobs,
    externalId,
    TestAgent,
    withEnv
} from './accounting-test.util'

const PROVIDER = `inv${uid()}`
const rial = (toman: number) => toman * 10

// text the website writes into the invoice (Persian, as escapes)
const ORDER_NOTE = '\u0633\u0641\u0627\u0631\u0634 \u0627\u06CC\u0646\u062A\u0631\u0646\u062A\u06CC \u0634\u0645\u0627\u0631\u0647' // سفارش اینترنتی شماره
const OFF_INVOICE = '\u062E\u0627\u0631\u062C \u0627\u0632 \u0641\u0627\u06A9\u062A\u0648\u0631' // خارج از فاکتور
const DELIVERY_ADDRESS = '\u0622\u062F\u0631\u0633 \u062A\u062D\u0648\u06CC\u0644' // آدرس تحویل
const SITE_ADDRESS = '\u0622\u062F\u0631\u0633 \u0633\u0627\u06CC\u062A' // آدرس سایت

const CONFIG = {
    ACCOUNTING_PROVIDER: PROVIDER,
    ACCOUNTING_INVOICING_ENABLED: 'true',
    ACCOUNTING_SALE_TYPE: '2',
    ACCOUNTING_SALE_STOCK_ID: '7',
}

describe('Accounting: invoices (e2e)', () => {
    let ctx: TestContext
    let adminSession: UserSession
    let admin: Api
    let agent: TestAgent
    let enqueue: { execute(): Promise<{ queued: number }> }
    let snapshot: IGetOrderInvoiceSnapshot
    let paidRefs: IListPaidOrderRefs
    let discounts: ReturnType<typeof discountTracker>
    let categoryId: string
    const saved: Record<string, string | undefined> = {}

    beforeAll(async () => {
        for (const k of Object.keys(CONFIG)) saved[k] = process.env[k]
        Object.assign(process.env, CONFIG)
        ctx = await testContextE2e()
        adminSession = await createUserSession(ctx, UserRole.ADMIN)
        admin = adminSession.api
        agent = await createAgent(ctx, admin, {provider: PROVIDER})
        enqueue = ctx.app.get(ENQUEUE_INVOICE_JOBS, {strict: false})
        snapshot = ctx.app.get<IGetOrderInvoiceSnapshot>(GET_ORDER_INVOICE_SNAPSHOT, {strict: false})
        paidRefs = ctx.app.get<IListPaidOrderRefs>(LIST_PAID_ORDER_REFS, {strict: false})
        discounts = discountTracker(admin)
        categoryId = (await createCategory(admin)).id
        await ensureShippingMethods(admin)
    })

    afterAll(() => {
        for (const [k, v] of Object.entries(saved)) (v === undefined ? delete process.env[k] : (process.env[k] = v))
    })

    beforeEach(async () => {
        await discounts.cleanup()
        await drainJobs(agent)
    })

    const accountingProduct = async (prices: number[] = [1000], source = PROVIDER) => {
        const items = prices.map((price, i) => ({
            externalId: externalId(),
            title: `Item ${uid()}`,
            sku: `ACC-${uid().toUpperCase()}`,
            price,
            stock: 1000,
            isActive: true,
            attributes: [{name: 'size', value: String(40 + i)}, {name: 'color', value: 'black'}],
        }))
        await upsertUseCase(ctx.app).execute({source, items})
        const stored = await variantRepository(ctx.app).findByExternalIds(source, items.map((i) => i.externalId))
        const variants = items.map((item) => stored.find((v) => v.externalId === item.externalId)!)
        const product = await createProduct(admin, {categoryId, variantIds: variants.map((v) => v.id)})
        await setGallery(admin, product.id, 1)
        await publishProduct(admin, product.id)
        return {items, variantIds: variants.map((v) => v.id)}
    }

    const pay = async (
        lines: { variantId: string; quantity?: number }[],
        options: {
            customer?: Customer;
            coupon?: string;
            addressId?: string;
            state?: 'paid' | 'processing' | 'shipped' | 'delivered'
        } = {},
    ) => {
        const customer = options.customer ?? (await createCustomer(ctx))
        await customer.api.delete('/cart')
        await fillCart(customer.api, lines)
        if (options.coupon) expect((await customer.api.put('/cart/coupon', {code: options.coupon})).statusCode).toBe(200)
        const order = await placeOk(customer, options.addressId ? {addressId: options.addressId} : {})
        await orderSystemUseCases(ctx.app).markPaid.execute(order.id)
        const flow = ['processing', 'shipped', 'delivered']
        const target = options.state ?? 'paid'
        const actions: Record<string, string> = {processing: 'startProcessing', shipped: 'ship', delivered: 'deliver'}
        for (const step of flow.slice(0, target === 'paid' ? 0 : flow.indexOf(target) + 1)) {
            expect((await adminStatus(admin, order.id, {action: actions[step]})).statusCode).toBe(200)
        }
        return {customer, order}
    }

    const jobFor = async (orderId: string) => (await adminJobs(admin, `?orderId=${orderId}`)).items[0]
    const queueAndClaim = async (orderId: string) => {
        await enqueue.execute()
        const jobs = await claim(agent, ['invoice.create'])
        return jobs.find((j) => j.payload.orderId === orderId)!
    }

    describe('the order contracts accounting reads', () => {
        it('gives a snapshot of a paid order with everything an invoice needs', async () => {
            const {items, variantIds} = await accountingProduct([1000])
            const {customer, order} = await pay([{variantId: variantIds[0], quantity: 2}])

            const s = (await snapshot.execute(order.id))!

            expect(s).toMatchObject({
                orderId: order.id,
                orderNumber: order.orderNumber,
                userId: customer.userId,
                shippingFee: rateFor('post', 2),
                total: order.total,
                recipient: {firstName: 'Sara', lastName: 'Ahmadi', phoneNumber: expect.any(String)},
                address: {
                    province: 'Tehran',
                    city: 'Tehran',
                    postalCode: '1234567899',
                    text: expect.stringContaining('Valiasr St 12')
                },
            })
            expect(s.paidAt).toBeInstanceOf(Date)
            expect(s.lines).toEqual([
                {
                    productName: expect.any(String),
                    sku: expect.any(String),
                    quantity: 2,
                    originalUnitPrice: 1000,
                    unitPrice: 1000,
                    couponAllocation: 0,
                    externalSource: PROVIDER,
                    externalId: items[0].externalId,
                },
            ])
        })

        it.each([['paid'], ['processing'], ['shipped'], ['delivered']] as const)('can be billed when the order is %s', async (state) => {
            const {variantIds} = await accountingProduct()
            const {order} = await pay([{variantId: variantIds[0]}], {state})

            expect(await snapshot.execute(order.id)).not.toBeNull()
        })

        it('is null for orders that cannot be billed: unpaid, cancelled, expired, unknown', async () => {
            const {variantIds} = await accountingProduct()
            const customer = await createCustomer(ctx)
            await fillCart(customer.api, [{variantId: variantIds[0]}])
            const unpaid = await placeOk(customer)
            const cancelled = await placeOk(customer)
            await customer.api.post(`/orders/${cancelled.id}/cancel`)
            const paidThenCancelled = (await pay([{variantId: variantIds[0]}])).order
            await adminStatus(admin, paidThenCancelled.id, {action: 'cancel'})

            for (const id of [unpaid.id, cancelled.id, paidThenCancelled.id, randomId()]) expect(await snapshot.execute(id)).toBeNull()
        })

        it('lists paid orders since a date, oldest payment first, with a limit', async () => {
            const {variantIds} = await accountingProduct()
            const [first, second, third] = [(await pay([{variantId: variantIds[0]}])).order, (await pay([{variantId: variantIds[0]}])).order, (await pay([{variantId: variantIds[0]}])).order]

            const refs = await paidRefs.execute(new Date(Date.now() - DAY), 1000)
            const ours = refs.filter((r) => [first.id, second.id, third.id].includes(r.orderId))

            expect(ours.map((r) => r.orderId)).toEqual([first.id, second.id, third.id])
            expect(ours[0].paidAt).toBeInstanceOf(Date)
            expect((await paidRefs.execute(new Date(Date.now() - DAY), 1)).length).toBe(1)
            expect((await paidRefs.execute(new Date(Date.now() + DAY), 1000)).map((r) => r.orderId)).not.toContain(first.id)
        })
    })

    describe('queueing', () => {
        it('does nothing while invoicing is off, or while the sale type or stock is missing', async () => {
            const {variantIds} = await accountingProduct()
            const {order} = await pay([{variantId: variantIds[0]}])

            for (const env of [{ACCOUNTING_INVOICING_ENABLED: undefined}, {ACCOUNTING_INVOICING_ENABLED: 'false'}, {ACCOUNTING_SALE_TYPE: undefined}, {ACCOUNTING_SALE_STOCK_ID: undefined}, {ACCOUNTING_SALE_STOCK_ID: 'abc'}]) {
                expect(await withEnv(env, () => enqueue.execute())).toEqual({queued: 0})
            }
            expect(await jobFor(order.id)).toBeUndefined()
        })

        it('queues one job per paid order, and only once', async () => {
            const {variantIds} = await accountingProduct()
            const {order} = await pay([{variantId: variantIds[0]}])
            const first = await enqueue.execute()
            const again = await enqueue.execute()

            expect(first.queued).toBeGreaterThanOrEqual(1)
            expect(again).toEqual({queued: 0})

            const jobs = (await adminJobs(admin, `?orderId=${order.id}`)).items
            expect(jobs).toHaveLength(1)
            expect(jobs[0]).toMatchObject({
                type: 'invoice.create',
                status: 'pending',
                orderId: order.id,
                attempts: 0,
                maxAttempts: 8,
                payload: {orderId: order.id}
            })
        })

        it('does not queue unpaid or cancelled orders', async () => {
            const {variantIds} = await accountingProduct()
            const customer = await createCustomer(ctx)
            await fillCart(customer.api, [{variantId: variantIds[0]}])
            const unpaid = await placeOk(customer)
            const cancelled = (await pay([{variantId: variantIds[0]}])).order
            await adminStatus(admin, cancelled.id, {action: 'cancel'})

            await enqueue.execute()

            expect(await jobFor(unpaid.id)).toBeUndefined()
            expect(await jobFor(cancelled.id)).toBeUndefined()
        })

        it.each([['processing'], ['shipped'], ['delivered']] as const)('queues an order that is already %s', async (state) => {
            const {variantIds} = await accountingProduct()
            const {order} = await pay([{variantId: variantIds[0]}], {state})

            await enqueue.execute()

            expect(await jobFor(order.id)).toBeDefined()
        })

        it('looks back only the configured number of days (default 7)', async () => {
            const {variantIds} = await accountingProduct()
            const {order} = await pay([{variantId: variantIds[0]}])

            await withNowPlus(8 * DAY, () => enqueue.execute())
            expect(await jobFor(order.id)).toBeUndefined()

            await withEnv({ACCOUNTING_INVOICE_LOOKBACK_DAYS: '30'}, () => withNowPlus(8 * DAY, () => enqueue.execute()))
            expect(await jobFor(order.id)).toBeDefined()
        })

        describe('orders that cannot be sent automatically', () => {
            it('leaves an order with a manual variant for a person, naming the SKU, and writes it to the timeline', async () => {
                const manual = await createPublishedManualProduct(admin, [{stock: 10}])
                const {order} = await pay([{variantId: manual.variantIds[0]}])

                await enqueue.execute()

                const job = await jobFor(order.id)
                expect(job).toMatchObject({
                    status: 'needs_attention',
                    payload: {orderId: order.id, problem: expect.stringContaining(manual.skus[0])}
                })
                expect(job.lastError).toContain('manual variants')
                expect((await auditOf(admin, '&event=job.needs_attention')).items.some((e) => e.data?.orderId === order.id && e.level === 'warn')).toBe(true)
                expect((await claim(agent, ['invoice.create'])).some((j) => j.id === job.id)).toBe(false)
            })

            it.each([
                ['another accounting system', async () => (await accountingProduct([1000], `other${uid()}`)).variantIds],
            ])('leaves an order with a variant from %s for a person', async (_label, make) => {
                const variantIds = await make()
                const {order} = await pay([{variantId: variantIds[0]}])

                await enqueue.execute()

                expect(await jobFor(order.id)).toMatchObject({status: 'needs_attention'})
            })

            it('names only the lines that cannot be sent, and holds the whole order', async () => {
                const [good, manual] = [await accountingProduct([1000]), await createPublishedManualProduct(admin, [{stock: 10}])]
                const {order} = await pay([{variantId: good.variantIds[0]}, {variantId: manual.variantIds[0]}])

                await enqueue.execute()

                const job = await jobFor(order.id)
                expect(job.status).toBe('needs_attention')
                expect(job.lastError).toContain(manual.skus[0])
                expect(job.lastError).not.toContain(good.items[0].sku)
            })

            it('can be settled by hand', async () => {
                const manual = await createPublishedManualProduct(admin, [{stock: 10}])
                const {order} = await pay([{variantId: manual.variantIds[0]}])
                await enqueue.execute()
                const job = await jobFor(order.id)

                const res = await admin.post(`/admin/accounting/jobs/${job.id}/resolve`, {note: 'entered by hand'})

                expect(res.json().data.status).toBe('completed')
            })
        })

        it('drops an order that was cancelled after its job was queued, instead of handing it to the agent', async () => {
            const {variantIds} = await accountingProduct()
            const {order} = await pay([{variantId: variantIds[0]}])
            await enqueue.execute()
            await adminStatus(admin, order.id, {action: 'cancel'})

            const jobs = await claim(agent, ['invoice.create'])

            expect(jobs.some((j) => j.payload.orderId === order.id)).toBe(false)
            expect(await jobFor(order.id)).toMatchObject({
                status: 'needs_attention',
                lastError: 'the order was cancelled or can no longer be billed'
            })
            expect((await auditOf(admin, '&event=job.needs_attention')).items[0].summary).toContain('can no longer be billed')
        })

        it('can be found through the orderId filter of the jobs list', async () => {
            const {variantIds} = await accountingProduct()
            const [a, b] = [(await pay([{variantId: variantIds[0]}])).order, (await pay([{variantId: variantIds[0]}])).order]
            await enqueue.execute()

            expect((await adminJobs(admin, `?orderId=${a.id}`)).items.map((j) => j.orderId)).toEqual([a.id])
            expect((await adminJobs(admin, `?orderId=${b.id}&type=invoice.create`)).total).toBe(1)
            expect((await adminJobs(admin, `?orderId=${randomId()}`)).total).toBe(0)
        })
    })


    describe('what the agent receives', () => {
        it('gets a complete recipe for a first order: a new customer, the lines in Rial, and the invoice fields', async () => {
            const {items, variantIds} = await accountingProduct([1000])
            const {customer, order} = await pay([{variantId: variantIds[0], quantity: 2}])

            const job = await queueAndClaim(order.id)

            expect(job.type).toBe('invoice.create')
            expect(job.payload).toEqual({
                orderId: order.id,
                orderNumber: order.orderNumber,
                customer: {
                    guid: customer.userId,
                    knownCustomerId: null,
                    knownAddressId: null,
                    addressFingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
                    phoneNumber: expect.any(String),
                    name: 'Sara',
                    lastName: 'Ahmadi',
                    customerType: 1,
                    address: {
                        title: SITE_ADDRESS, text: expect.stringContaining('Valiasr St 12'), zipCode: '1234567899',
                        guid: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
                        province: 'Tehran', city: 'Tehran', fallbackCityRef: null,
                    },
                },
                invoice: {
                    guid: order.id, saleType: 2, stockRef: 7, sellerPartyRef: null, attachAddress: true,
                    description: expect.stringContaining(`${ORDER_NOTE} ${order.orderNumber}`),
                    searchFrom: expect.any(String),
                    items: [{
                        rowNumber: 1,
                        itemId: Number(items[0].externalId),
                        quantity: 2,
                        fee: rial(1000),
                        price: rial(2000),
                        discount: 0,
                        description: null
                    }],
                    expectedNetPrice: rial(2000),
                },
            })
            expect(job.attempts).toBe(1)
        })

        it('searches for an existing invoice from a day before payment', async () => {
            const {variantIds} = await accountingProduct()
            const {order} = await pay([{variantId: variantIds[0]}])
            const paidAt = (await snapshot.execute(order.id))!.paidAt!

            const {invoice} = (await queueAndClaim(order.id)).payload

            expect(new Date(invoice.searchFrom).getTime()).toBe(paidAt.getTime() - DAY)
        })

        it('uses the order id as the invoice GUID and the user id as the customer GUID, for the same address every time', async () => {
            const {variantIds} = await accountingProduct()
            const customer = await createCustomer(ctx)

            const first = (await pay([{variantId: variantIds[0]}], {customer})).order
            const second = (await pay([{variantId: variantIds[0]}], {customer})).order

            await enqueue.execute()

            const jobs = await claim(agent, ['invoice.create'])
            const a = jobs.find((job) => job.payload.orderId === first.id)?.payload
            const b = jobs.find((job) => job.payload.orderId === second.id)?.payload

            expect(a).toBeDefined()
            expect(b).toBeDefined()

            expect([a.invoice.guid, b.invoice.guid]).toEqual([first.id, second.id])
            expect(a.customer.guid).toBe(customer.userId)
            expect(b.customer.address.guid).toBe(a.customer.address.guid)
            expect(b.customer.addressFingerprint).toBe(a.customer.addressFingerprint)
        })

        it('writes the discount of each line: the product discount plus its share of the coupon, in Rial', async () => {
            const {items, variantIds} = await accountingProduct([1000])
            await discounts.create({value: 20, scope: scope('variant', variantIds[0])}) // 1000 -> 800
            const coupon = await createCoupon(admin, {
                kind: 'fixed',
                value: 100,
                applyToDiscountedItems: true,
            })
            const {order} = await pay([{variantId: variantIds[0], quantity: 2}], {coupon: coupon.code})

            const {invoice} = (await queueAndClaim(order.id)).payload

            expect(order.totals).toMatchObject({subtotal: 2000, productDiscountTotal: 400, couponDiscount: 100})
            expect(invoice.items).toEqual([
                {
                    rowNumber: 1,
                    itemId: Number(items[0].externalId),
                    quantity: 2,
                    fee: rial(1000),
                    price: rial(2000),
                    discount: rial(400 + 100),
                    description: null
                },
            ])
            expect(invoice.expectedNetPrice).toBe(rial(2000 - 400 - 100))
        })

        it('spreads the coupon over several lines so that the shares add up', async () => {
            const {variantIds} = await accountingProduct([1000, 3000])
            const coupon = await createCoupon(admin, {kind: 'fixed', value: 400})
            const {order} = await pay([{variantId: variantIds[0], quantity: 1}, {
                variantId: variantIds[1],
                quantity: 1
            }], {coupon: coupon.code})

            const {invoice} = (await queueAndClaim(order.id)).payload

            expect(invoice.items.map((i: any) => i.rowNumber)).toEqual([1, 2])
            expect(invoice.items.reduce((sum: number, i: any) => sum + i.discount, 0)).toBe(rial(400))
            expect(invoice.items.reduce((sum: number, i: any) => sum + i.price, 0)).toBe(rial(4000))
            expect(invoice.expectedNetPrice).toBe(rial(4000 - 400))
        })

        it('sends amounts as they are when the accounting system works in Toman', async () => {
            const {variantIds} = await accountingProduct([1000])
            const {order} = await pay([{variantId: variantIds[0], quantity: 2}])
            await withEnv({ACCOUNTING_PRICE_UNIT: 'toman'}, () => enqueue.execute())

            const claimed = (await claim(agent, ['invoice.create'])).find((j) => j.payload.orderId === order.id)!

            expect(claimed.payload.invoice.items[0]).toMatchObject({fee: 1000, price: 2000})
            expect(claimed.payload.invoice.expectedNetPrice).toBe(2000)
        })

        describe('shipping', () => {
            it('adds a shipping line when a shipping item is configured', async () => {
                const {variantIds} = await accountingProduct([1000])
                const {order} = await pay([{variantId: variantIds[0], quantity: 2}])
                await withEnv({ACCOUNTING_SHIPPING_ITEM_ID: '555'}, () => enqueue.execute())

                const {invoice} = (await claim(agent, ['invoice.create'])).find((j) => j.payload.orderId === order.id)!.payload

                const fee = rial(rateFor('post', 2))
                expect(invoice.items[1]).toEqual({
                    rowNumber: 2,
                    itemId: 555,
                    quantity: 1,
                    fee,
                    price: fee,
                    discount: 0,
                    description: null
                })
                expect(invoice.expectedNetPrice).toBe(rial(2000) + fee)
                expect(invoice.description).not.toContain(OFF_INVOICE)
            })

            it('keeps shipping off the invoice but mentions it in the description without a shipping item', async () => {
                const {variantIds} = await accountingProduct([1000])
                const {order} = await pay([{variantId: variantIds[0], quantity: 2}])

                const {invoice} = (await queueAndClaim(order.id)).payload

                expect(invoice.items).toHaveLength(1)
                expect(invoice.description).toContain(`${rateFor('post', 2)}`)
                expect(invoice.description).toContain(OFF_INVOICE)
            })

            it('does not mention or add shipping when it is free', async () => {
                const {variantIds} = await accountingProduct([1000])
                const free = await methodTracker(admin).create({
                    code: `free_${uid().slice(0, 6)}`,
                    service: 'post',
                    freeThreshold: 1000
                })
                const customer = await createCustomer(ctx)
                await fillCart(customer.api, [{variantId: variantIds[0], quantity: 2}])
                const order = await placeOk(customer, {shippingMethod: free.code})
                await orderSystemUseCases(ctx.app).markPaid.execute(order.id)
                await withEnv({ACCOUNTING_SHIPPING_ITEM_ID: '555'}, () => enqueue.execute())

                const {invoice} = (await claim(agent, ['invoice.create'])).find((j) => j.payload.orderId === order.id)!.payload

                expect(order.totals.shippingFee).toBe(0)
                expect(invoice.items).toHaveLength(1)
                expect(invoice.description).not.toContain(OFF_INVOICE)
            })
        })

        it.each([
            ['the seller', {ACCOUNTING_SELLER_PARTY_ID: '31'}, (p: any) => p.invoice.sellerPartyRef, 31],
            ['the customer type', {ACCOUNTING_CUSTOMER_TYPE: '4'}, (p: any) => p.customer.customerType, 4],
            ['the fallback city', {ACCOUNTING_DEFAULT_CITY_REF: '123'}, (p: any) => p.customer.address.fallbackCityRef, 123],
            ['the sale type', {ACCOUNTING_SALE_TYPE: '5'}, (p: any) => p.invoice.saleType, 5],
            ['the stock', {ACCOUNTING_SALE_STOCK_ID: '9'}, (p: any) => p.invoice.stockRef, 9],
        ])('uses the configured %s', async (_label, env, read, expected) => {
            const {variantIds} = await accountingProduct()
            const {order} = await pay([{variantId: variantIds[0]}])
            await withEnv(env, () => enqueue.execute())

            const job = (await claim(agent, ['invoice.create'])).find((j) => j.payload.orderId === order.id)!

            expect(read(job.payload)).toBe(expected)
        })

        describe('a returning customer', () => {
            const finish = (jobId: string, payload: any, extra: Record<string, unknown> = {}) =>
                agent.post(`/jobs/${jobId}/complete`, {
                    result: {
                        invoiceId: 1,
                        invoiceNumber: 4001,
                        customerId: 777,
                        addressId: 888,
                        createdCustomer: true,
                        recovered: false,
                        totalNetPrice: payload.invoice.expectedNetPrice,
                        netPriceMatches: true, ...extra
                    },
                })

            it('is sent with the Dasht customer id, and the known address when it is the same address', async () => {
                const {variantIds} = await accountingProduct()
                const customer = await createCustomer(ctx)
                const first = (await pay([{variantId: variantIds[0]}], {customer})).order
                const firstJob = await queueAndClaim(first.id)
                await finish(firstJob.id, firstJob.payload)

                const second = (await pay([{variantId: variantIds[0]}], {customer})).order
                const {customer: c, invoice} = (await queueAndClaim(second.id)).payload

                expect(c).toMatchObject({knownCustomerId: 777, knownAddressId: 888, guid: customer.userId})
                expect(invoice.attachAddress).toBe(true)
            })

            it('goes without an address when the delivery address is a different one, and says where to deliver in the description', async () => {
                const {variantIds} = await accountingProduct()
                const customer = await createCustomer(ctx)
                const first = (await pay([{variantId: variantIds[0]}], {customer})).order
                const firstJob = await queueAndClaim(first.id)
                await finish(firstJob.id, firstJob.payload)
                const other = await customer.api.post('/users/me/addresses', {
                    street: 'Another St 5',
                    city: 'Tehran',
                    province: 'Tehran',
                    postalCode: '9876543210'
                })
                expect(other.statusCode).toBe(201)

                const second = (await pay([{variantId: variantIds[0]}], {
                    customer,
                    addressId: other.json().data.id
                })).order
                const {customer: c, invoice} = (await queueAndClaim(second.id)).payload

                expect(c).toMatchObject({knownCustomerId: 777, knownAddressId: null})
                expect(invoice.attachAddress).toBe(false)
                expect(invoice.description).toContain(DELIVERY_ADDRESS)
                expect(invoice.description).toContain('Another St 5')
                expect(invoice.description).toContain('9876543210')
            })

            it('does not remember a customer from a job that did not create one', async () => {
                const {variantIds} = await accountingProduct()
                const customer = await createCustomer(ctx)
                const first = (await pay([{variantId: variantIds[0]}], {customer})).order
                const firstJob = await queueAndClaim(first.id)
                await finish(firstJob.id, firstJob.payload, {createdCustomer: false})

                const second = (await pay([{variantId: variantIds[0]}], {customer})).order
                const {customer: c} = (await queueAndClaim(second.id)).payload

                expect(c.knownCustomerId).toBeNull()
            })

            it('keeps one customer per user and provider: a later result replaces the earlier link', async () => {
                const {variantIds} = await accountingProduct()
                const customer = await createCustomer(ctx)
                const first = (await pay([{variantId: variantIds[0]}], {customer})).order
                const firstJob = await queueAndClaim(first.id)
                await finish(firstJob.id, firstJob.payload, {customerId: 100, addressId: 101})
                const second = (await pay([{variantId: variantIds[0]}], {customer})).order
                const secondJob = await queueAndClaim(second.id)
                await finish(secondJob.id, secondJob.payload, {customerId: 200, addressId: 201})

                const third = (await pay([{variantId: variantIds[0]}], {customer})).order

                expect((await queueAndClaim(third.id)).payload.customer).toMatchObject({
                    knownCustomerId: 200,
                    knownAddressId: 201
                })
            })
        })
    })

    describe('what the agent reports', () => {
        const result = (payload: any, extra: Record<string, unknown> = {}) => ({
            invoiceId: 9001,
            invoiceNumber: 4001,
            customerId: 777,
            addressId: 888,
            createdCustomer: true,
            recovered: false,
            totalNetPrice: payload.invoice.expectedNetPrice,
            netPriceMatches: true, ...extra,
        })

        it('closes the job and writes the invoice number to the timeline', async () => {
            const {variantIds} = await accountingProduct()
            const {order} = await pay([{variantId: variantIds[0]}])
            const job = await queueAndClaim(order.id)

            const res = await agent.post(`/jobs/${job.id}/complete`, {result: result(job.payload)})

            expect(res.statusCode).toBe(200)
            expect(await adminJob(admin, job.id)).toMatchObject({
                status: 'completed',
                result: {invoiceNumber: 4001, invoiceId: 9001}
            })
            const entry = (await auditOf(admin, '&event=job.completed')).items[0]
            expect(entry).toMatchObject({level: 'info', summary: `Invoice #4001 for order #${order.orderNumber}`})
        })

        it('mentions an invoice that already existed (a retry after a lost answer)', async () => {
            const {variantIds} = await accountingProduct()
            const {order} = await pay([{variantId: variantIds[0]}])
            const job = await queueAndClaim(order.id)

            await agent.post(`/jobs/${job.id}/complete`, {
                result: result(job.payload, {
                    recovered: true,
                    createdCustomer: false
                })
            })

            expect((await auditOf(admin, '&event=job.completed')).items[0].summary).toBe(`Invoice #4001 for order #${order.orderNumber} (it already existed)`)
        })

        it('warns when the total in the accounting system differs from the order', async () => {
            const {variantIds} = await accountingProduct()
            const {order} = await pay([{variantId: variantIds[0]}])
            const job = await queueAndClaim(order.id)

            await agent.post(`/jobs/${job.id}/complete`, {
                result: result(job.payload, {
                    netPriceMatches: false,
                    totalNetPrice: 1
                })
            })

            const entry = (await auditOf(admin, '&event=job.completed')).items[0]
            expect(entry.level).toBe('warn')
            expect(entry.summary).toContain('its total differs from the order')
        })

        it('is safe to repeat: the second report neither changes the job nor writes again', async () => {
            const {variantIds} = await accountingProduct()
            const {order} = await pay([{variantId: variantIds[0]}])
            const job = await queueAndClaim(order.id)
            await agent.post(`/jobs/${job.id}/complete`, {result: result(job.payload)})
            const entries = (await auditOf(admin, '&event=job.completed')).total

            await agent.post(`/jobs/${job.id}/complete`, {result: result(job.payload, {invoiceNumber: 9999})})

            expect((await adminJob(admin, job.id)).result.invoiceNumber).toBe(4001)
            expect((await auditOf(admin, '&event=job.completed')).total).toBe(entries)
        })

        it('keeps a refusal from the accounting system readable for a person, and the job can be retried after the cause is fixed', async () => {
            const {variantIds} = await accountingProduct()
            const {order} = await pay([{variantId: variantIds[0]}])
            const job = await queueAndClaim(order.id)

            await agent.post(`/jobs/${job.id}/fail`, {
                code: 'city_not_found',
                message: 'No location matches "Rasht" (Gilan) in the accounting system',
                retryable: false
            })

            expect(await adminJob(admin, job.id)).toMatchObject({
                status: 'needs_attention',
                lastError: expect.stringContaining('city_not_found')
            })
            expect((await admin.post(`/admin/accounting/jobs/${job.id}/retry`)).json().data.status).toBe('pending')
            const again = (await claim(agent, ['invoice.create'])).find((j) => j.id === job.id)!
            expect(again.payload.orderId).toBe(order.id)
        })

        it('retries a temporary failure with a wait, and the payload stays the same', async () => {
            const {variantIds} = await accountingProduct()
            const {order} = await pay([{variantId: variantIds[0]}])
            const job = await queueAndClaim(order.id)
            await agent.post(`/jobs/${job.id}/fail`, {
                code: 'agent_error',
                message: 'Dasht stopped answering',
                retryable: true
            })

            const later = (await withNowPlus(3 * 60_000, () => claim(agent, ['invoice.create']))).find((j) => j.id === job.id)!

            expect(later.attempts).toBe(2)
            expect(later.payload).toEqual(job.payload)
        })
    })

    describe('access control', () => {
        it('never hands invoice jobs to an agent that asks only for other types', async () => {
            const {variantIds} = await accountingProduct()
            const {order} = await pay([{variantId: variantIds[0]}])
            await enqueue.execute()

            expect((await claim(agent, ['ping', 'reference-data'])).some((j) => j.payload?.orderId === order.id)).toBe(false)
            expect((await claim(agent, ['invoice.create'])).some((j) => j.payload.orderId === order.id)).toBe(true)
        })

        it('rejects a claim without a valid key', async () => {
            expectError(await agent.postAs('/jobs/claim', {types: ['invoice.create']}, null), 401, 'ACCOUNTING_AGENT_UNAUTHORIZED')
            expectValidationError(await agent.post('/jobs/claim', {types: ['invoice.delete']}))
        })
    })
})
