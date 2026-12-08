import {beforeAll, beforeEach, describe, expect, it} from '@jest/globals'

import {UserRole} from '@api/users/domain'

import {TestContext, testContextE2e} from '../test-context.e2e'
import {Api, UserSession, apiWithoutCsrf, createUserSession, expectError, expectOk, expectValidationError, randomId, withNowPlus, anonymousApi} from '../..//util/test.util'
import {MIN, TestAgent, adminJob, adminJobs, adminStatusOf, auditOf, claim, createAgent, drainJobs, enqueuePing} from './accounting-test.util'

describe('Accounting: the job queue (e2e)', () => {
    let ctx: TestContext
    let adminSession: UserSession
    let admin: Api
    let agent: TestAgent
    let other: TestAgent

    beforeAll(async () => {
        ctx = await testContextE2e()
        adminSession = await createUserSession(ctx, UserRole.ADMIN)
        admin = adminSession.api
        ;[agent, other] = [await createAgent(ctx, admin), await createAgent(ctx, admin)]
    })

    beforeEach(async () => {
        await withNowPlus(60 * MIN, () => drainJobs(agent))
    })

    const fail = (a: TestAgent, id: string, body: Partial<{code: string; message: string; retryable: boolean}> = {}) =>
        a.post(`/jobs/${id}/fail`, {code: 'boom', message: 'it broke', retryable: true, ...body})

    describe('diagnostic jobs (admin)', () => {
        it.each(['ping', 'reference-data'] as const)('queues a %s job with the full shape', async (type) => {
            const res = await admin.post(`/admin/accounting/jobs/${type}`)

            expectOk(res, 201, 'ACCOUNTING_DIAGNOSTIC_SUCCESS')
            expect(res.json().data).toEqual({
                id: expect.any(String), type, status: 'pending', orderId: null, attempts: 0, maxAttempts: 3,
                nextAttemptAt: expect.any(String), claimedBy: null, claimedUntil: null, lastError: null, payload: {},
                result: null, createdAt: expect.any(String), completedAt: null,
            })
            expect((await auditOf(admin, '&event=job.enqueued')).items[0]).toMatchObject({data: {jobId: res.json().data.id, by: adminSession.userId}})
        })
    })

    describe('GET /admin/accounting/jobs', () => {
        it('lists newest first, filtered by status and type, with paging', async () => {
            const [a, b] = [await enqueuePing(admin), await enqueuePing(admin, 'reference-data')]
            const [claimed] = await claim(agent, ['reference-data'], 1)
            expect(claimed.id).toBe(b.id)

            const all = await adminJobs(admin, '?pageSize=100')
            const pending = await adminJobs(admin, '?status=pending&type=ping')
            const paged = await adminJobs(admin, '?pageSize=1&page=2')

            expect(all.items.map((j) => j.id).slice(0, 2)).toEqual([b.id, a.id])
            expect(pending.items.every((j) => j.status === 'pending' && j.type === 'ping')).toBe(true)
            expect(pending.items.map((j) => j.id)).toContain(a.id)
            expect(paged).toMatchObject({page: 2, pageSize: 1, items: [expect.any(Object)]})
        })

        it('counts the jobs by status in the overview', async () => {
            const before = (await adminStatusOf(admin)).jobs
            await enqueuePing(admin)
            const second = await enqueuePing(admin)
            const [first] = await claim(agent, ['ping'], 1)
            await agent.post(`/jobs/${first.id}/complete`, {})

            const after = (await adminStatusOf(admin)).jobs

            expect(after.pending).toBe(before.pending + 1)
            expect(after.completed).toBe(before.completed + 1)
            expect(second.id).toBeDefined()
        })

        it.each([['status=waiting'], ['page=0'], ['pageSize=0'], ['pageSize=101'], ['orderId=nope'], [`type=${'t'.repeat(41)}`]])('rejects %s', async (query) => {
            expectValidationError(await admin.get(`/admin/accounting/jobs?${query}`))
        })
    })

    describe('POST /accounting/agent/jobs/claim', () => {
        it('hands out due jobs with what the agent needs, and marks them claimed for five minutes', async () => {
            const job = await enqueuePing(admin)

            const jobs = await claim(agent)

            expect(jobs).toEqual([{id: job.id, type: 'ping', payload: {}, attempts: 1}])
            const stored = await adminJob(admin, job.id)
            expect(stored).toMatchObject({status: 'claimed', attempts: 1, claimedBy: agent.id, claimedUntil: expect.any(String)})
            const lease = new Date(stored.claimedUntil).getTime() - Date.now()
            expect(lease).toBeGreaterThan(4 * MIN)
            expect(lease).toBeLessThanOrEqual(5 * MIN)
        })

        it('returns nothing when no job is due, and only the requested types', async () => {
            expect(await claim(agent)).toEqual([])
            const ping = await enqueuePing(admin)
            const reference = await enqueuePing(admin, 'reference-data')

            expect((await claim(agent, ['reference-data'])).map((j) => j.id)).toEqual([reference.id])
            expect((await claim(agent, ['ping'])).map((j) => j.id)).toEqual([ping.id])
        })

        it('takes the oldest first and respects max (default 5, between 1 and 10)', async () => {
            const jobs: any[] = []
            for (let i = 0; i < 7; i++) jobs.push(await enqueuePing(admin))

            expect((await claim(agent, ['ping'], 1)).map((j) => j.id)).toEqual([jobs[0].id])
            const byDefault = await agent.post('/jobs/claim', {types: ['ping']})
            expect(byDefault.json().data.map((j: any) => j.id)).toEqual(jobs.slice(1, 6).map((j) => j.id))
            expect((await claim(agent, ['ping'], 10)).map((j) => j.id)).toEqual([jobs[6].id])
        })

        it('never gives the same job to two agents, also when they ask at the same time', async () => {
            const jobs: any[] = []
            for (let i = 0; i < 6; i++) jobs.push(await enqueuePing(admin))

            const [a, b] = await Promise.all([claim(agent, ['ping'], 10), claim(other, ['ping'], 10)])

            const ids = [...a, ...b].map((j) => j.id)
            expect(new Set(ids).size).toBe(ids.length)
            expect(ids.sort()).toEqual(jobs.map((j) => j.id).sort())
        })

        it('does not hand out a claimed job again until its lease runs out', async () => {
            const job = await enqueuePing(admin)
            await claim(agent)

            expect(await claim(other)).toEqual([])
            expect(await withNowPlus(4 * MIN, () => claim(other))).toEqual([])
            const again = await withNowPlus(6 * MIN, () => claim(other))
            expect(again).toEqual([{id: job.id, type: 'ping', payload: {}, attempts: 2}])
            expect((await adminJob(admin, job.id)).claimedBy).toBe(other.id)
        })

        it('lets only the agent that holds the lease report on the job', async () => {
            const job = await enqueuePing(admin)
            await claim(agent)
            await withNowPlus(6 * MIN, () => claim(other)) // the lease ran out: the other agent has it now

            expectError(await agent.post(`/jobs/${job.id}/complete`, {}), 404, 'ACCOUNTING_JOB_NOT_FOUND')
            expectError(await fail(agent, job.id), 404, 'ACCOUNTING_JOB_NOT_FOUND')
            expect((await other.post(`/jobs/${job.id}/complete`, {})).statusCode).toBe(200)
        })

        it('gives up on a job whose lease ran out too many times, leaving it for a person', async () => {
            const job = await enqueuePing(admin) // three attempts allowed
            await claim(agent)
            await withNowPlus(6 * MIN, () => claim(agent))
            await withNowPlus(12 * MIN, () => claim(agent))

            expect(await withNowPlus(18 * MIN, () => claim(agent))).toEqual([])

            expect(await adminJob(admin, job.id)).toMatchObject({status: 'needs_attention', lastError: 'the agent never finished this job', claimedUntil: null})
        })

        it.each([
            ['no types', {max: 5}],
            ['an empty list of types', {types: []}],
            ['an unknown type', {types: ['shutdown']}],
            ['max 0', {types: ['ping'], max: 0}],
            ['max 11', {types: ['ping'], max: 11}],
            ['a fractional max', {types: ['ping'], max: 1.5}],
        ])('rejects %s', async (_label, body) => {
            expectValidationError(await agent.post('/jobs/claim', body))
        })
    })

    describe('POST /accounting/agent/jobs/:id/complete', () => {
        it('stores the result and closes the job, and writes to the timeline', async () => {
            const job = await enqueuePing(admin, 'reference-data')
            await claim(agent, ['reference-data'])

            const res = await agent.post(`/jobs/${job.id}/complete`, {result: {stocks: [{id: 1}], note: 'ok'}})

            expectOk(res, 200, 'ACCOUNTING_JOB_COMPLETE')
            expect(res.json().data).toBeNull()
            expect(await adminJob(admin, job.id)).toMatchObject({
                status: 'completed', result: {stocks: [{id: 1}], note: 'ok'}, lastError: null, claimedUntil: null, completedAt: expect.any(String),
            })
            const completedEvent = (await auditOf(admin, '&event=job.completed'))
                .items.find((event) => event.data?.jobId === job.id)

            expect(completedEvent).toMatchObject({
                agentId: agent.id,
                summary: 'Job reference-data completed',
            })
        })

        it('accepts a report without a result, and a repeated report changes nothing', async () => {
            const job = await enqueuePing(admin)
            await claim(agent)
            await agent.post(`/jobs/${job.id}/complete`, {result: {first: true}})
            const events = (await auditOf(admin, '&event=job.completed')).total

            expect((await agent.post(`/jobs/${job.id}/complete`, {result: {second: true}})).statusCode).toBe(200)

            expect((await adminJob(admin, job.id)).result).toEqual({first: true})
            expect((await auditOf(admin, '&event=job.completed')).total).toBe(events)
        })

        it('answers 404 for an unclaimed job, an unknown job, and another agent\'s job; 400 for a malformed id', async () => {
            const unclaimed = await enqueuePing(admin)

            expectError(await agent.post(`/jobs/${unclaimed.id}/complete`, {}), 404, 'ACCOUNTING_JOB_NOT_FOUND')
            expectError(await agent.post(`/jobs/${unclaimed.id}/fail`, {code: 'x', message: 'x', retryable: true}), 404, 'ACCOUNTING_JOB_NOT_FOUND')
            expectError(await agent.post(`/jobs/${randomId()}/complete`, {}), 404, 'ACCOUNTING_JOB_NOT_FOUND')
            await claim(other, ['ping'], 1) // clear the first job by claiming it as the other agent

            const claimedByOther = await enqueuePing(admin)
            const otherClaim = await claim(other, ['ping'], 1)
            expect(otherClaim.map((job) => job.id)).toContain(claimedByOther.id)
            expectError(await agent.post(`/jobs/${claimedByOther.id}/complete`, {}), 404, 'ACCOUNTING_JOB_NOT_FOUND')
            expectValidationError(await agent.post('/jobs/not-a-uuid/complete', {}))
        })
    })

    describe('POST /accounting/agent/jobs/:id/fail', () => {
        it('puts a job that may be tried again back in the queue with a growing wait (2, 4, 8 minutes)', async () => {
            const job = await enqueuePing(admin)
            await claim(agent)

            const res = await fail(agent, job.id, {code: 'unreachable', message: 'no answer'})

            expectOk(res, 200, 'ACCOUNTING_JOB_FAIL')
            const waiting = await adminJob(admin, job.id)
            expect(waiting).toMatchObject({status: 'pending', attempts: 1, lastError: 'unreachable: no answer', claimedUntil: null})
            const wait = new Date(waiting.nextAttemptAt).getTime() - Date.now()
            expect(wait).toBeGreaterThan(MIN)
            expect(wait).toBeLessThanOrEqual(2 * MIN)
            expect(await claim(agent)).toEqual([]) // not due yet
            expect((await withNowPlus(3 * MIN, () => claim(agent))).map((j) => j.id)).toEqual([job.id])
            await fail(agent, job.id)
            const second = await adminJob(admin, job.id)
            expect(new Date(second.nextAttemptAt).getTime() - Date.now()).toBeGreaterThan(3 * MIN) // 4 minutes after the second failure
        })

        it('sends a job that cannot succeed to "needs attention" and records it as an error', async () => {
            const job = await enqueuePing(admin)
            await claim(agent)

            await fail(agent, job.id, {code: 'invoice_rejected', message: 'the accounting system refused it', retryable: false})

            expect(await adminJob(admin, job.id)).toMatchObject({status: 'needs_attention', lastError: 'invoice_rejected: the accounting system refused it'})
            expect((await auditOf(admin, '&event=job.needs_attention')).items[0]).toMatchObject({level: 'error', data: {jobId: job.id, code: 'invoice_rejected', retryable: false}})
        })

        it('gives up after the last allowed attempt even when the failure is retryable', async () => {
            const job = await enqueuePing(admin) // maxAttempts 3
            await claim(agent)
            await fail(agent, job.id)
            await withNowPlus(3 * MIN, () => claim(agent))
            await fail(agent, job.id)
            await withNowPlus(10 * MIN, () => claim(agent))

            await fail(agent, job.id)

            expect(await adminJob(admin, job.id)).toMatchObject({status: 'needs_attention', attempts: 3})
        })

        it('ignores a failure report for a job that is already completed', async () => {
            const job = await enqueuePing(admin)
            await claim(agent)
            await agent.post(`/jobs/${job.id}/complete`, {})

            expect((await fail(agent, job.id)).statusCode).toBe(200)

            expect((await adminJob(admin, job.id)).status).toBe('completed')
        })

        it.each([
            ['a missing code', {message: 'm', retryable: true}],
            ['a blank code', {code: ' ', message: 'm', retryable: true}],
            ['a code over 60 characters', {code: 'c'.repeat(61), message: 'm', retryable: true}],
            ['a missing message', {code: 'c', retryable: true}],
            ['a message over 500 characters', {code: 'c', message: 'm'.repeat(501), retryable: true}],
            ['a missing retryable', {code: 'c', message: 'm'}],
            ['a non-boolean retryable', {code: 'c', message: 'm', retryable: 'yes'}],
        ])('rejects %s', async (_label, body) => {
            const job = await enqueuePing(admin)
            await claim(agent)

            expectValidationError(await agent.post(`/jobs/${job.id}/fail`, body))
        })

        it('answers 404 for an unknown job', async () => {
            expectError(await fail(agent, randomId()), 404, 'ACCOUNTING_JOB_NOT_FOUND')
        })
    })

    describe('retrying and settling a job by hand (admin)', () => {
        const stuck = async () => {
            const job = await enqueuePing(admin)
            await claim(agent)
            await fail(agent, job.id, {retryable: false})
            return job
        }

        it('sends a job that needs attention back to the queue with a fresh start', async () => {
            const job = await stuck()

            const res = await admin.post(`/admin/accounting/jobs/${job.id}/retry`)

            expectOk(res, 200, 'ACCOUNTING_JOB_RETRY_SUCCESS')
            expect(res.json().data).toMatchObject({id: job.id, status: 'pending', attempts: 0, lastError: null})
            expect((await claim(agent)).map((j) => j.id)).toEqual([job.id])
            expect((await auditOf(admin, '&event=job.retried')).items[0].data).toEqual({jobId: job.id, by: adminSession.userId})
        })

        it('settles a job that was handled by hand, with a note', async () => {
            const job = await stuck()

            const res = await admin.post(`/admin/accounting/jobs/${job.id}/resolve`, {note: 'entered manually in Dasht'})

            expectOk(res, 200, 'ACCOUNTING_JOB_RESOLVE_SUCCESS')
            expect(res.json().data).toMatchObject({status: 'completed', result: {resolvedManually: true, note: 'entered manually in Dasht'}, lastError: null})
            expect((await auditOf(admin, '&event=job.resolved')).items[0]).toMatchObject({data: {jobId: job.id, by: adminSession.userId}})
            expect(await claim(agent)).toEqual([])
        })

        it('cuts a long note at 300 characters and refuses a blank or too long one', async () => {
            const job = await stuck()

            expectValidationError(await admin.post(`/admin/accounting/jobs/${job.id}/resolve`, {note: '   '}))
            expectValidationError(await admin.post(`/admin/accounting/jobs/${job.id}/resolve`, {note: 'n'.repeat(301)}))
            expectValidationError(await admin.post(`/admin/accounting/jobs/${job.id}/resolve`, {}))
            expect((await admin.post(`/admin/accounting/jobs/${job.id}/resolve`, {note: 'n'.repeat(300)})).json().data.result.note).toHaveLength(300)
        })

        it.each(['pending', 'claimed', 'completed'])('refuses to retry or settle a %s job', async (state) => {
            const job = await enqueuePing(admin)
            if (state !== 'pending') await claim(agent)
            if (state === 'completed') await agent.post(`/jobs/${job.id}/complete`, {})

            expectError(await admin.post(`/admin/accounting/jobs/${job.id}/retry`), 409, 'ACCOUNTING_JOB_NOT_RETRYABLE')
            expectError(await admin.post(`/admin/accounting/jobs/${job.id}/resolve`, {note: 'x'}), 409, 'ACCOUNTING_JOB_NOT_RETRYABLE')
        })

        it('answers 404 for an unknown job and 400 for a malformed id', async () => {
            expectError(await admin.post(`/admin/accounting/jobs/${randomId()}/retry`), 404, 'ACCOUNTING_JOB_NOT_FOUND')
            expectError(await admin.post(`/admin/accounting/jobs/${randomId()}/resolve`, {note: 'x'}), 404, 'ACCOUNTING_JOB_NOT_FOUND')
            expectValidationError(await admin.post('/admin/accounting/jobs/not-a-uuid/retry'))
        })

        it('is admin only, and writes need the CSRF header', async () => {
            const job = await stuck()
            const shopper = (await createUserSession(ctx)).api
            const noCsrf = apiWithoutCsrf(ctx.app, adminSession.session)

            for (const [method, url, body] of [['POST', `/admin/accounting/jobs/${job.id}/retry`, {}], ['POST', `/admin/accounting/jobs/${job.id}/resolve`, {note: 'x'}]] as const) {
                expect([401, 403]).toContain((await anonymousApi(ctx.app).request(method, url, body)).statusCode)
                expect((await shopper.request(method, url, body)).statusCode).toBe(403)
                expect([401, 403]).toContain((await noCsrf.request(method, url, body)).statusCode)
            }
            expect((await adminJob(admin, job.id)).status).toBe('needs_attention')
        })
    })
})
