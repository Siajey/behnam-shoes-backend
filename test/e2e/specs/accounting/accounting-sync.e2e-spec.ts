import {afterEach, beforeAll, describe, expect, it} from '@jest/globals'

import {UserRole} from '@api/users/domain'
import {PURGE_ACCOUNTING_DATA, WATCH_AGENTS} from '@common/di'

import {TestContext, testContextE2e} from '../test-context.e2e'
import {
    Api,
    createUserSession,
    expectError,
    expectOk,
    expectValidationError,
    randomId,
    UserSession,
    withNowPlus
} from '../../util/test.util'
import {createManualVariant, editVariant, variantBySku} from '../product/product-test.util'
import {
    adminStatusOf,
    adminSync,
    agentItem,
    auditOf,
    closeOpenSyncs,
    completeBody,
    createAgent,
    DAY,
    externalId,
    MIN,
    runSync,
    sendItems,
    startSync,
    TestAgent,
    variantByExternalId,
    variantsOf,
    withEnv,
} from './accounting-test.util'

describe('Accounting: the sync (e2e)', () => {
    let ctx: TestContext
    let adminSession: UserSession
    let admin: Api
    let agent: TestAgent

    beforeAll(async () => {
        ctx = await testContextE2e()
        adminSession = await createUserSession(ctx, UserRole.ADMIN)
        admin = adminSession.api
    })

    afterEach(async () => {
        await closeOpenSyncs()
    })

    const fresh = () => createAgent(ctx, admin)
    const received = (id: string) => adminSync(admin, id).then((d) => d.sync)

    describe('starting a sync', () => {
        it('opens a running sync and records it in the timeline', async () => {
            agent = await fresh()

            const id = await startSync(agent, 'manual')

            const sync = await received(id)
            expect(sync).toEqual({
                id,
                agentId: agent.id,
                provider: agent.provider,
                trigger: 'manual',
                status: 'running',
                startedAt: expect.any(String),
                lastBatchAt: null,
                finishedAt: null,
                itemsReceived: 0,
                created: 0,
                updated: 0,
                unchanged: 0,
                overridden: 0,
                rejected: 0,
                deactivated: 0,
                changesStored: 0,
                changesTruncated: false,
                error: null,
            })
            expect((await auditOf(admin, '&event=sync.started')).items[0]).toMatchObject({
                agentId: agent.id,
                data: {syncId: id}
            })
        })

        it('allows only one running sync at a time, whoever asks', async () => {
            const [a, b] = [await fresh(), await fresh()]
            await startSync(a)

            expectError(await a.post('/sync/start', {trigger: 'scheduled'}), 409, 'ACCOUNTING_SYNC_IN_PROGRESS')
            expectError(await b.post('/sync/start', {trigger: 'manual'}), 409, 'ACCOUNTING_SYNC_IN_PROGRESS')
        })

        it('lets exactly one of two parallel starts through', async () => {
            const [a, b] = [await fresh(), await fresh()]

            const results = await Promise.all([a.post('/sync/start', {trigger: 'scheduled'}), b.post('/sync/start', {trigger: 'scheduled'})])

            expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409])
            const winner = results.find((r) => r.statusCode === 200)!
            await (results[0] === winner ? a : b).post(`/sync/${winner.json().data.syncId}/fail`, {error: 'cleanup'})
        })

        it('allows a new sync after the last one was closed (completed or failed)', async () => {
            const a = await fresh()
            await runSync(a, [agentItem()])
            const id = await startSync(a)
            await a.post(`/sync/${id}/fail`, {error: 'x'})

            await startSync(a)
        })

        it.each([['missing', {}], ['unknown', {trigger: 'nightly'}], ['upper-case', {trigger: 'MANUAL'}]])('rejects a %s trigger', async (_label, body) => {
            expectValidationError(await (await fresh()).post('/sync/start', body))
        })

        describe('a sync that stopped making progress', () => {
            it('is abandoned by the next start (after 15 minutes), freeing the slot', async () => {
                const [a, b] = [await fresh(), await fresh()]
                const stuck = await startSync(a)

                const early = await withNowPlus(10 * MIN, () => b.post('/sync/start', {trigger: 'scheduled'}))
                expectError(early, 409, 'ACCOUNTING_SYNC_IN_PROGRESS')

                const late = await withNowPlus(16 * MIN, () => b.post('/sync/start', {trigger: 'scheduled'}))

                expect(late.statusCode).toBe(200)
                await b.post(`/sync/${late.json().data.syncId}/fail`, {error: 'cleanup'})
                expect(await received(stuck)).toMatchObject({
                    status: 'abandoned',
                    error: 'no progress, given up',
                    finishedAt: expect.any(String)
                })
                expect((await auditOf(admin, '&event=sync.abandoned')).items[0]).toMatchObject({
                    level: 'warn',
                    agentId: a.id
                })
            })

            it('counts the time since the last batch, not since the start', async () => {
                const [a, b] = [await fresh(), await fresh()]
                const id = await startSync(a)

                await withNowPlus(12 * MIN, () => a.post(`/sync/${id}/items`, {items: [agentItem()]}))

                expectError(await withNowPlus(20 * MIN, () => b.post('/sync/start', {trigger: 'scheduled'})), 409, 'ACCOUNTING_SYNC_IN_PROGRESS')
            })

            it('is also abandoned by the watcher, which deactivates nothing', async () => {
                const a = await fresh()
                const keep = agentItem()
                await runSync(a, [keep])
                const id = await startSync(a)
                await sendItems(a, id, [agentItem()])

                await withNowPlus(16 * MIN, () => ctx.app.get<{
                    execute(): Promise<void>
                }>(WATCH_AGENTS, {strict: false}).execute())

                expect(await received(id)).toMatchObject({status: 'abandoned'})
                expect((await variantByExternalId(admin, a.provider, keep.externalId)).isActive).toBe(true)
            })
        })
    })

    describe('uploading items and what the website makes of them', () => {
        const upload = async (
            items: Record<string, unknown>[],
            env: Record<string, string | undefined> = {}
        ) => {
            const a = await fresh()

            await withEnv(env, async () => {
                const id = await startSync(a)
                await sendItems(a, id, items)

                const res = await a.post(`/sync/${id}/complete`, completeBody(items as { externalId: string }[]))
                expect(res.statusCode).toBe(200)
            })

            return a
        }

        it('creates a variant from an item: price in Toman, stock, attributes and active flag', async () => {
            const item = agentItem({
                title: 'Black shoe',
                prices: {DefaultPrice: 123_450},
                stocks: [{stockId: 1, quantity: 4}, {stockId: 2, quantity: 3}]
            })

            const a = await upload([item])

            expect(await variantByExternalId(admin, a.provider, item.externalId)).toMatchObject({
                source: a.provider,
                sku: item.code,
                title: 'Black shoe',
                price: 12_345,
                stock: 7,
                isActive: true,
                isManual: false,
                productId: null,
                override: null,
                attributes: expect.arrayContaining([{name: 'size', value: '42'}, {name: 'color', value: 'black'}]),
            })
        })

        it.each([
            [12_345, 1_235], // 1234.5 rounds up
            [12_344, 1_234],
            [5, 1],
            [100, 10],
        ])('converts %d Rial to %d Toman', async (rial, toman) => {
            const item = agentItem({prices: {DefaultPrice: rial}})

            const a = await upload([item])

            expect((await variantByExternalId(admin, a.provider, item.externalId)).price).toBe(toman)
        })

        it.each([
            ['a missing price', {}],
            ['a zero price', {DefaultPrice: 0}],
            ['a price that rounds to zero', {DefaultPrice: 4}],
            ['only another price field', {Price2: 50_000}],
        ])('makes a variant with %s inactive (never sell without a price)', async (_label, prices) => {
            const item = agentItem({prices})

            const a = await upload([item])

            expect(await variantByExternalId(admin, a.provider, item.externalId)).toMatchObject({isActive: false})
        })

        it('keeps an item that the accounting system deactivated inactive', async () => {
            const item = agentItem({isActive: false})

            const a = await upload([item])

            expect((await variantByExternalId(admin, a.provider, item.externalId)).isActive).toBe(false)
        })

        it('uses the item id as the SKU when there is no code, and cuts the SKU at 100 characters', async () => {
            const [noCode, longCode] = [agentItem({code: null}), agentItem({code: 'c'.repeat(150)})]

            const a = await upload([noCode, longCode])

            expect((await variantByExternalId(admin, a.provider, noCode.externalId)).sku).toBe(noCode.externalId)
            expect((await variantByExternalId(admin, a.provider, longCode.externalId)).sku).toBe('c'.repeat(100))
        })

        it('sums the stock of the warehouses, rounds down, and never goes below zero', async () => {
            const [fractional, negative, none] = [
                agentItem({stocks: [{stockId: 1, quantity: 2.7}, {stockId: 2, quantity: 3}]}),
                agentItem({stocks: [{stockId: 1, quantity: -4}]}),
                agentItem({stocks: []}),
            ]

            const a = await upload([fractional, negative, none])

            expect((await variantByExternalId(admin, a.provider, fractional.externalId)).stock).toBe(5)
            expect((await variantByExternalId(admin, a.provider, negative.externalId)).stock).toBe(0)
            expect((await variantByExternalId(admin, a.provider, none.externalId)).stock).toBe(0)
        })

        it('counts only the configured warehouses (ACCOUNTING_STOCK_IDS)', async () => {
            const item = agentItem({
                stocks: [{stockId: 1, quantity: 5}, {stockId: 2, quantity: 7}, {
                    stockId: 3,
                    quantity: 11
                }]
            })

            const a = await upload([item], {ACCOUNTING_STOCK_IDS: '2, 3'})

            expect((await variantByExternalId(admin, a.provider, item.externalId)).stock).toBe(18)
        })

        it('uses the configured price field and unit', async () => {
            const item = agentItem({prices: {DefaultPrice: 1, Price2: 9_999}})

            const rial = await upload([item], {ACCOUNTING_PRICE_FIELD: 'Price2'})
            const toman = await upload([agentItem({
                externalId: item.externalId,
                prices: {Price2: 9_999.4}
            })], {ACCOUNTING_PRICE_FIELD: 'Price2', ACCOUNTING_PRICE_UNIT: 'toman'})

            expect((await variantByExternalId(admin, rial.provider, item.externalId)).price).toBe(1_000) // 9999 Rial
            expect((await variantByExternalId(admin, toman.provider, item.externalId)).price).toBe(9_999) // already Toman, rounded
        })

        it('maps only the properties named in ACCOUNTING_ATTRIBUTE_MAP, skipping empty values', async () => {
            const item = agentItem({
                properties: [{title: 'Size', value: '43'}, {title: 'Brand', value: 'Nike'}, {
                    title: 'color',
                    value: ''
                }, {title: 'COLOR', value: 'red'}],
            })

            const a = await upload([item], {ACCOUNTING_ATTRIBUTE_MAP: JSON.stringify({size: 'size', color: 'color'})})

            const attributes = (await variantByExternalId(admin, a.provider, item.externalId)).attributes
            expect(attributes).toEqual(expect.arrayContaining([{name: 'size', value: '43'}, {
                name: 'color',
                value: 'red'
            }]))
            expect(attributes.some((x: any) => x.value === 'Nike')).toBe(false)
        })

        it('updates an existing variant on a later sync and reports before and after', async () => {
            const a = await fresh()
            const item = agentItem({prices: {DefaultPrice: 10_000}, stocks: [{stockId: 1, quantity: 5}]})
            await runSync(a, [item])

            const {syncId, run} = await runSync(a, [{
                ...item,
                prices: {DefaultPrice: 20_000},
                stocks: [{stockId: 1, quantity: 2}]
            }])

            expect(run).toMatchObject({status: 'completed', created: 0, updated: 1, unchanged: 0})
            const changes = (await adminSync(admin, syncId)).changes.items
            expect(changes).toEqual([
                {
                    externalId: item.externalId, sku: item.code, kind: 'updated',
                    before: {price: 1_000, stock: 5, isActive: true, title: item.title},
                    after: {price: 2_000, stock: 2, isActive: true, title: item.title},
                },
            ])
        })

        it('counts items that did not change, and stores no change for them', async () => {
            const a = await fresh()
            const items = [agentItem(), agentItem()]
            await runSync(a, items)

            const {syncId, run} = await runSync(a, items)

            expect(run).toMatchObject({created: 0, updated: 0, unchanged: 2, changesStored: 0})
            expect((await adminSync(admin, syncId)).changes).toMatchObject({items: [], total: 0})
        })

        it('skips variants that an admin holds and counts them as overridden', async () => {
            const a = await fresh()
            const [held, normal] = [agentItem({prices: {DefaultPrice: 10_000}}), agentItem({prices: {DefaultPrice: 10_000}})]
            await runSync(a, [held, normal])
            const heldVariant = await variantByExternalId(admin, a.provider, held.externalId)
            await editVariant(admin, heldVariant.id, {price: 777})

            const {run} = await runSync(a,
                [{...held, prices: {DefaultPrice: 99_000}},
                    {...normal, prices: {DefaultPrice: 99_000}}])

            expect(run).toMatchObject({updated: 1, overridden: 1})
            expect((await variantByExternalId(admin, a.provider, held.externalId)).price).toBe(777)
            expect((await variantByExternalId(admin, a.provider, normal.externalId)).price).toBe(9_900)
        })

        it('counts an invalid item as rejected and stores it in the changes, without stopping the rest', async () => {
            // assumes an empty SKU is refused by the variant rules
            const a = await fresh()
            const [bad, good] = [agentItem({code: ''}), agentItem()]

            const {syncId, run} = await runSync(a, [bad, good])

            expect(run).toMatchObject({created: 1, rejected: 1})
            const rejected = (await adminSync(admin, syncId, '?kind=rejected')).changes.items
            expect(rejected).toEqual([{
                externalId: bad.externalId,
                sku: '',
                kind: 'rejected',
                before: null,
                after: null
            }])
            expect(await variantByExternalId(admin, a.provider, bad.externalId)).toBeUndefined()
        })

        it('sums the counters over several batches of one sync', async () => {
            const a = await fresh()
            const items = Array.from({length: 7}, () => agentItem())
            const id = await startSync(a)

            for (let i = 0; i < items.length; i += 3) await sendItems(a, id, items.slice(i, i + 3))

            expect(await received(id)).toMatchObject({
                status: 'running',
                itemsReceived: 7,
                created: 7,
                changesStored: 7,
                lastBatchAt: expect.any(String)
            })
        })

        it('answers how many items it received', async () => {
            const a = await fresh()
            const id = await startSync(a)

            const res = await a.post(`/sync/${id}/items`, {items: [agentItem(), agentItem()]})

            expectOk(res, 200, 'ACCOUNTING_SYNC_BATCH')
            expect(res.json().data).toEqual({received: 2})
        })

        describe('validation', () => {
            const valid = () => agentItem()
            const bad: [string, () => Record<string, unknown>][] = [
                ['a missing externalId', () => ({...valid(), externalId: undefined})],
                ['a blank externalId', () => ({...valid(), externalId: '  '})],
                ['an externalId over 100 characters', () => ({...valid(), externalId: 'x'.repeat(101)})],
                ['a non-boolean isActive', () => ({...valid(), isActive: 'yes'})],
                ['a code over 256 characters', () => ({...valid(), code: 'c'.repeat(256)})],
                ['a title over 255 characters', () => ({...valid(), title: 't'.repeat(256)})],
                ['more than 50 properties', () => ({
                    ...valid(),
                    properties: Array.from({length: 51}, (_, i) => ({title: `t${i}`, value: 'v'}))
                })],
                ['a property value over 200 characters', () => ({
                    ...valid(),
                    properties: [{title: 'size', value: 'v'.repeat(201)}]
                })],
                ['a negative price', () => ({...valid(), prices: {DefaultPrice: -1}})],
                ['a non-numeric price', () => ({...valid(), prices: {DefaultPrice: '10'}})],
                ['more than 100 stocks', () => ({
                    ...valid(),
                    stocks: Array.from({length: 101}, (_, i) => ({stockId: i, quantity: 1}))
                })],
                ['a fractional stockId', () => ({...valid(), stocks: [{stockId: 1.5, quantity: 1}]})],
            ]

            it.each(bad)('rejects %s', async (_label, build) => {
                const a = await fresh()
                const id = await startSync(a)

                expectValidationError(await a.post(`/sync/${id}/items`, {items: [build()]}))
            })

            it('rejects an empty batch and more than 500 items', async () => {
                const a = await fresh()
                const id = await startSync(a)

                expectValidationError(await a.post(`/sync/${id}/items`, {items: []}))
                expectValidationError(await a.post(`/sync/${id}/items`, {items: Array.from({length: 501}, () => agentItem())}))
                expect((await a.post(`/sync/${id}/items`, {items: Array.from({length: 500}, () => agentItem())})).statusCode).toBe(200)
            })

            it('rejects a bad batch as a whole: nothing from it is stored', async () => {
                const a = await fresh()
                const id = await startSync(a)
                const good = agentItem()

                expectValidationError(await a.post(`/sync/${id}/items`, {
                    items: [good, {
                        ...valid(),
                        isActive: 'maybe'
                    }]
                }))

                expect(await variantsOf(admin, a.provider)).toEqual([])
            })
        })

        describe('which syncs accept a batch', () => {
            it('answers 404 for an unknown sync and for another agent\'s sync', async () => {
                const [a, b] = [await fresh(), await fresh()]
                const id = await startSync(a)

                expectError(await a.post(`/sync/${randomId()}/items`, {items: [agentItem()]}), 404, 'ACCOUNTING_SYNC_NOT_FOUND')
                expectError(await b.post(`/sync/${id}/items`, {items: [agentItem()]}), 404, 'ACCOUNTING_SYNC_NOT_FOUND')
                expectValidationError(await a.post('/sync/not-a-uuid/items', {items: [agentItem()]}))
            })

            it('answers 409 for a sync that is already closed', async () => {
                const a = await fresh()
                const {syncId} = await runSync(a, [agentItem()])

                expectError(await a.post(`/sync/${syncId}/items`, {items: [agentItem()]}), 409, 'ACCOUNTING_SYNC_NOT_RUNNING')
            })
        })
    })

    describe('completing a sync', () => {
        it('closes the run with the totals and a timeline entry', async () => {
            const a = await fresh()
            const items = [agentItem(), agentItem(), agentItem()]

            const {syncId, run} = await runSync(a, items)

            expect(run).toMatchObject({
                id: syncId,
                status: 'completed',
                itemsReceived: 3,
                created: 3,
                deactivated: 0,
                finishedAt: expect.any(String),
                error: null
            })
            const entry = (await auditOf(admin, '&event=sync.completed')).items[0]
            expect(entry.summary).toBe('Sync completed: 3 items, 3 new, 0 changed, 0 deactivated')
        })

        it('deactivates the variants of its provider that are no longer present, and lists them', async () => {
            const a = await fresh()
            const [stays, goes] = [agentItem(), agentItem()]
            await runSync(a, [stays, goes])

            const {syncId, run} = await runSync(a, [stays])

            expect(run.deactivated).toBe(1)
            expect((await variantByExternalId(admin, a.provider, goes.externalId)).isActive).toBe(false)
            expect((await variantByExternalId(admin, a.provider, stays.externalId)).isActive).toBe(true)
            const changes = (await adminSync(admin, syncId, '?kind=deactivated')).changes.items
            expect(changes).toEqual([{
                externalId: goes.externalId,
                sku: goes.code,
                kind: 'deactivated',
                before: null,
                after: null
            }])
        })

        it('does not deactivate held variants, manual variants or variants of another provider', async () => {
            const [a, other] = [await fresh(), await fresh()]
            const [held, plain, foreign] = [agentItem(), agentItem(), agentItem()]
            await runSync(a, [held, plain])
            await runSync(other, [foreign])
            await editVariant(admin, (await variantByExternalId(admin, a.provider, held.externalId)).id, {stock: 1})
            const manual = await createManualVariant(admin)

            const {run} = await runSync(a, [agentItem()]) // none of the old ones is present any more

            expect(run.deactivated).toBe(1) // only the plain one
            expect((await variantByExternalId(admin, a.provider, held.externalId)).isActive).toBe(true)
            expect((await variantByExternalId(admin, a.provider, plain.externalId)).isActive).toBe(false)
            expect((await variantByExternalId(admin, other.provider, foreign.externalId)).isActive).toBe(true)
            expect((await variantBySku(admin, manual.sku)).isActive).toBe(true)
        })

        it('brings back a deactivated variant that reappears', async () => {
            const a = await fresh()
            const item = agentItem()
            await runSync(a, [item])
            await runSync(a, [agentItem()])
            expect((await variantByExternalId(admin, a.provider, item.externalId)).isActive).toBe(false)

            await runSync(a, [item])

            expect((await variantByExternalId(admin, a.provider, item.externalId)).isActive).toBe(true)
        })

        describe('proof that nothing was lost', () => {
            it('fails the run and deactivates nothing when the counts do not match', async () => {
                const a = await fresh()
                const [one, two] = [agentItem(), agentItem()]
                await runSync(a, [one, two])
                const id = await startSync(a)
                await sendItems(a, id, [one])

                const res = await a.post(`/sync/${id}/complete`, completeBody([one], 2)) // the agent says 2, the website got 1

                expectError(res, 409, 'ACCOUNTING_SYNC_INCOMPLETE')
                expect(await received(id)).toMatchObject({
                    status: 'failed',
                    error: 'count mismatch: part of the upload was lost',
                    deactivated: 0
                })
                expect((await variantByExternalId(admin, a.provider, two.externalId)).isActive).toBe(true)
                expect((await auditOf(admin, '&event=sync.failed')).items[0]).toMatchObject({
                    level: 'warn',
                    data: {syncId: id, received: 1, expected: 2}
                })
            })

            it('fails when the list of present ids has another length than the count', async () => {
                const a = await fresh()
                const item = agentItem()
                const id = await startSync(a)
                await sendItems(a, id, [item])

                expectError(await a.post(`/sync/${id}/complete`, {
                    expectedCount: 1,
                    presentExternalIds: [item.externalId, externalId()]
                }), 409, 'ACCOUNTING_SYNC_INCOMPLETE')
                expect((await received(id)).status).toBe('failed')
            })

            it('frees the slot after a failed completion', async () => {
                const a = await fresh()
                const id = await startSync(a)
                await a.post(`/sync/${id}/complete`, {expectedCount: 5, presentExternalIds: []})

                await startSync(a)
            })

            it('treats an upload with no items and a count of zero as an empty catalog: everything of that provider is deactivated', async () => {
                // documents the behaviour as built: the proof (0 = 0) is valid, so an empty list deactivates the provider's variants
                const a = await fresh()
                const [one, two] = [agentItem(), agentItem()]
                await runSync(a, [one, two])

                const {run} = await runSync(a, [])

                expect(run).toMatchObject({status: 'completed', itemsReceived: 0, deactivated: 2})
                expect((await variantsOf(admin, a.provider)).every((v) => !v.isActive)).toBe(true)
            })
        })

        it('answers 409 for a sync that is already closed, 404 for another agent\'s or an unknown sync', async () => {
            const [a, b] = [await fresh(), await fresh()]
            const {syncId} = await runSync(a, [agentItem()])
            const open = await startSync(b)

            expectError(await a.post(`/sync/${syncId}/complete`, completeBody([])), 409, 'ACCOUNTING_SYNC_NOT_RUNNING')
            expectError(await a.post(`/sync/${open}/complete`, completeBody([])), 404, 'ACCOUNTING_SYNC_NOT_FOUND')
            expectError(await a.post(`/sync/${randomId()}/complete`, completeBody([])), 404, 'ACCOUNTING_SYNC_NOT_FOUND')
            expectValidationError(await a.post('/sync/not-a-uuid/complete', completeBody([])))
        })

        it.each([
            ['a missing expectedCount', {presentExternalIds: []}],
            ['a negative expectedCount', {expectedCount: -1, presentExternalIds: []}],
            ['a fractional expectedCount', {expectedCount: 1.5, presentExternalIds: []}],
            ['missing ids', {expectedCount: 0}],
            ['an id over 255 characters', {expectedCount: 1, presentExternalIds: ['x'.repeat(256)]}],
        ])('rejects %s', async (_label, body) => {
            const a = await fresh()
            const id = await startSync(a)

            expectValidationError(await a.post(`/sync/${id}/complete`, body))
        })
    })

    describe('POST /accounting/agent/sync/:id/fail', () => {
        it('closes the run as failed with the reason, and deactivates nothing', async () => {
            const a = await fresh()
            const [one, two] = [agentItem(), agentItem()]
            await runSync(a, [one, two])
            const id = await startSync(a)
            await sendItems(a, id, [one])

            const res = await a.post(`/sync/${id}/fail`, {error: 'Dasht stopped answering'})

            expectOk(res, 200, 'ACCOUNTING_SYNC_FAIL')
            expect(res.json().data).toBeNull()
            expect(await received(id)).toMatchObject({
                status: 'failed',
                error: 'Dasht stopped answering',
                finishedAt: expect.any(String)
            })
            expect((await variantByExternalId(admin, a.provider, two.externalId)).isActive).toBe(true)
            expect((await auditOf(admin, '&event=sync.failed')).items[0].summary).toBe('Sync failed: Dasht stopped answering')
        })

        it('does nothing for a run that is already closed, and cuts the reason at 500 characters', async () => {
            const a = await fresh()
            const {syncId} = await runSync(a, [agentItem()])
            expect((await a.post(`/sync/${syncId}/fail`, {error: 'late'})).statusCode).toBe(200)
            expect((await received(syncId)).status).toBe('completed')

            const id = await startSync(a)
            await a.post(`/sync/${id}/fail`, {error: 'e'.repeat(500)})
            expect((await received(id)).error).toHaveLength(500)
        })

        it('answers 404 for another agent\'s or an unknown sync, and rejects a blank reason', async () => {
            const [a, b] = [await fresh(), await fresh()]
            const id = await startSync(a)

            expectError(await b.post(`/sync/${id}/fail`, {error: 'x'}), 404, 'ACCOUNTING_SYNC_NOT_FOUND')
            expectError(await a.post(`/sync/${randomId()}/fail`, {error: 'x'}), 404, 'ACCOUNTING_SYNC_NOT_FOUND')
            expectValidationError(await a.post(`/sync/${id}/fail`, {error: '  '}))
            expectValidationError(await a.post(`/sync/${id}/fail`, {error: 'e'.repeat(501)}))
        })
    })

    describe('the admin view of syncs', () => {
        it('lists syncs newest first with paging, and shows the overview figures', async () => {
            const a = await fresh()

            const first = await runSync(a, [agentItem()])
            const second = await runSync(a, [agentItem()])

            const res = await admin.get('/admin/accounting/syncs?page=1&pageSize=2')

            expect(res.statusCode).toBe(200)

            const items = res.json().data.items

            expect(items).toHaveLength(2)

            const expectedOrder = [...items].sort((a, b) => {
                const dateDifference =
                    new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()

                return dateDifference || b.id.localeCompare(a.id)
            })

            expect(items.map((item) => item.id)).toEqual(
                expectedOrder.map((item) => item.id),
            )

            expect((await adminSync(admin, first.syncId)).sync.id).toBe(first.syncId)
            expect((await adminSync(admin, second.syncId)).sync.id).toBe(second.syncId)

            const status = await adminStatusOf(admin)

            expect(status.lastCompletedSync).toBeDefined()
            expect(status.lastCompletedSync.status).toBe('completed')
        })
        it('shows a sync with its changes: paged, filtered by kind, in the order they happened', async () => {
            const a = await fresh()
            const items = [agentItem(), agentItem(), agentItem()]
            await runSync(a, items)
            const {syncId} = await runSync(a, [{...items[0], prices: {DefaultPrice: 50_000}}, items[1], agentItem()])

            const all = await adminSync(admin, syncId)
            const created = await adminSync(admin, syncId, '?kind=created')
            const paged = await adminSync(admin, syncId, '?page=2&pageSize=2')

            expect(all.sync.id).toBe(syncId)
            expect(all.changes.total).toBe(3) // updated, created, deactivated
            expect(all.changes.items.map((c) => c.kind).sort()).toEqual(['created', 'deactivated', 'updated'])
            expect(created.changes.items.map((c) => c.kind)).toEqual(['created'])
            expect(paged.changes).toMatchObject({page: 2, pageSize: 2, total: 3})
            expect(paged.changes.items).toHaveLength(1)
        })

        it.each([['kind=other'], ['page=0'], ['pageSize=101']])('rejects %s', async (query) => {
            const a = await fresh()
            const {syncId} = await runSync(a, [agentItem()])

            expectValidationError(await admin.get(`/admin/accounting/syncs/${syncId}?${query}`))
        })

        it('answers 404 for an unknown sync and 400 for a malformed id', async () => {
            expectError(await admin.get(`/admin/accounting/syncs/${randomId()}`), 404, 'ACCOUNTING_SYNC_NOT_FOUND')
            expectValidationError(await admin.get('/admin/accounting/syncs/not-a-uuid'))
        })
    })

    // keep last: it removes old history for the whole file
    describe('cleaning old history', () => {
        let purge: { execute(): Promise<void> }
        beforeAll(() => {
            purge = ctx.app.get<{ execute(): Promise<void> }>(PURGE_ACCOUNTING_DATA, {strict: false})
        })

        it('keeps history newer than its retention (30 days for the timeline, 60 for sync details)', async () => {
            const a = await fresh()
            const {syncId} = await runSync(a, [agentItem()])
            const before = (await auditOf(admin)).total

            await withNowPlus(29 * DAY, () => purge.execute())

            expect((await auditOf(admin)).total).toBeGreaterThanOrEqual(before)

            await withNowPlus(59 * DAY, () => purge.execute())

            expect((await adminSync(admin, syncId)).changes.total).toBe(1)
        })
        it('removes old timeline entries and old change details, but keeps the sync runs and their counters', async () => {
            const a = await fresh()
            const {syncId} = await runSync(a, [agentItem(), agentItem()])

            await withNowPlus(61 * DAY, () => purge.execute())

            expect((await auditOf(admin)).total).toBe(0)
            const detail = await adminSync(admin, syncId)
            expect(detail.changes).toMatchObject({items: [], total: 0})
            expect(detail.sync).toMatchObject({status: 'completed', created: 2, changesStored: 2})
        })
    })
})
