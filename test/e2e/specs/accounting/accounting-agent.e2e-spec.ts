import {beforeAll, describe, expect, it} from '@jest/globals'

import {IWatchAgents} from '@api/accounting/application'
import {UserRole} from '@api/users/domain'
import {WATCH_AGENTS} from '@common/di'

import {TestContext, testContextE2e} from '../test-context.e2e'
import {
    anonymousApi,
    Api,
    apiWithoutCsrf,
    createUserSession,
    expectError,
    expectOk,
    expectValidationError,
    randomId,
    uid,
    UserSession,
    withNowPlus,
} from '../..//util/test.util'
import {
    adminStatusOf,
    agentStatus,
    auditOf,
    BASE,
    createAgent,
    enqueuePing,
    heartbeat,
    MIN,
    TestAgent,
} from './accounting-test.util'

describe('Accounting: agents, heartbeat and the admin overview (e2e)', () => {
    let ctx: TestContext
    let adminSession: UserSession
    let admin: Api
    let anonymous: Api
    let watch: IWatchAgents

    beforeAll(async () => {
        ctx = await testContextE2e()
        adminSession = await createUserSession(ctx, UserRole.ADMIN)
        admin = adminSession.api
        anonymous = anonymousApi(ctx.app)
        watch = ctx.app.get<IWatchAgents>(WATCH_AGENTS, {strict: false})
    })

    // keep first: needs a database without any agent
    describe('before any agent exists', () => {
        it('has no data age and zeroed job counts in the overview', async () => {
            const status = await adminStatusOf(admin)

            expect(status).toMatchObject({agents: [], lastSync: null, lastCompletedSync: null, dataAgeSeconds: null})
            expect(status.jobs).toEqual({pending: 0, claimed: 0, completed: 0, needs_attention: 0})
        })

        it('refuses a sync request because no agent could hear it', async () => {
            expectError(await admin.post('/admin/accounting/sync-request'), 409, 'ACCOUNTING_NO_ACTIVE_AGENT')
        })
    })

    describe('POST /admin/accounting/agents', () => {
        it('creates an agent and shows its key once', async () => {
            const res = await admin.post('/admin/accounting/agents', {name: '  Shop PC  ', provider: 'dasht'})

            expectOk(res, 201, 'ACCOUNTING_AGENT_CREATE_SUCCESS')
            const {agent, token} = res.json().data
            expect(token).toMatch(/^[0-9a-f]{12}\.[A-Za-z0-9_-]{43}$/)
            expect(agent).toEqual({
                id: expect.any(String), name: 'Shop PC', provider: 'dasht', status: 'never_connected', isActive: true,
                lastSeenAt: null, lastIp: null, version: null, providerReachable: null, providerError: null,
                offlineSince: null, syncRequestedAt: null, createdAt: expect.any(String),
            })
            expect(JSON.stringify(res.json())).not.toMatch(/keyHash|key_hash/)
        })

        it('defaults the provider to dasht', async () => {
            const res = await admin.post('/admin/accounting/agents', {name: `Default ${uid()}`})

            expect(res.json().data.agent.provider).toBe('dasht')
        })

        it('gives every agent a different key, and never shows the key again', async () => {
            const [a, b] = [await createAgent(ctx, admin), await createAgent(ctx, admin)]
            const status = JSON.stringify(await adminStatusOf(admin))

            expect(a.token).not.toBe(b.token)
            expect(status).not.toContain(a.token)
            expect(status).not.toContain(a.token.split('.')[1])
        })

        it.each([
            ['a missing name', {provider: 'dasht'}],
            ['a blank name', {name: '   '}],
            ['a name over 60 characters', {name: 'n'.repeat(61)}],
            ['an upper-case provider', {name: 'x', provider: 'Dasht'}],
            ['a provider starting with a digit', {name: 'x', provider: '1abc'}],
            ['a one-character provider', {name: 'x', provider: 'a'}],
            ['a provider with a dash', {name: 'x', provider: 'my-system'}],
            ['a provider over 30 characters', {name: 'x', provider: `a${'b'.repeat(30)}`}],
        ])('rejects %s', async (_label, body) => {
            expectValidationError(await admin.post('/admin/accounting/agents', body))
        })
    })
    describe('GET /admin/accounting/audit', () => {
        it('lists the timeline newest first with the full entry shape', async () => {
            const agent = await createAgent(ctx, admin)
            await heartbeat(agent, {providerReachable: true})
            await heartbeat(agent, {providerReachable: false, providerError: 'x'})

            const {items, total, page, pageSize} = await auditOf(admin)
            expect([page, pageSize]).toEqual([1, 100])
            expect(total).toBeGreaterThanOrEqual(items.length)
            expect(items[0]).toEqual({
                id: expect.any(String),
                at: expect.any(String),
                event: expect.any(String),
                level: expect.stringMatching(/^(info|warn|error)$/),
                summary: expect.any(String),
                agentId: expect.anything(),
                ip: expect.anything(),
                data: expect.anything(),
            })
            const times = items.map((e) => new Date(e.at).getTime())
            expect([...times].sort((a, b) => b - a)).toEqual(times)
        })

        it('filters by event and level, and pages', async () => {
            const warns = await auditOf(admin, '&level=warn')
            const created = await auditOf(admin, '&event=agent.created')
            const paged = await admin.get('/admin/accounting/audit?page=2&pageSize=2')

            expect(warns.items.every((e) => e.level === 'warn')).toBe(true)
            expect(created.items.every((e) => e.event === 'agent.created')).toBe(true)
            expect(paged.json().data).toMatchObject({page: 2, pageSize: 2})
            expect(paged.json().data.items).toHaveLength(2)
        })

        it.each([
            ['page=0', 'page=0'], ['pageSize=0', 'pageSize=0'], ['pageSize=101', 'pageSize=101'], ['level=fatal', 'level=fatal'],
            ['an event over 40 characters', `event=${'e'.repeat(41)}`],
        ])('rejects %s', async (_label, query) => {
            expectValidationError(await admin.get(`/admin/accounting/audit?${query}`))
        })
    })


    describe('agent authentication', () => {
        let agent: TestAgent
        beforeAll(async () => {
            agent = await createAgent(ctx, admin)
        })

        const unauthorized = (res: {
            statusCode: number;
            json: () => any
        }) => expectError(res, 401, 'ACCOUNTING_AGENT_UNAUTHORIZED')
        const hb = {version: '1.0.0', providerReachable: true}

        it('accepts the key', async () => {
            expect((await agent.post('/heartbeat', hb)).statusCode).toBe(200)
        })

        it.each([
            ['no Authorization header', (a: TestAgent) => a.postAs('/heartbeat', hb, null)],
            ['an empty header', (a: TestAgent) => a.postAs('/heartbeat', hb, '')],
            ['a key without the Bearer prefix', (a: TestAgent) => a.postAs('/heartbeat', hb, a.token)],
            ['a lower-case bearer prefix', (a: TestAgent) => a.postAs('/heartbeat', hb, `bearer ${a.token}`)],
            ['a Basic scheme', (a: TestAgent) => a.postAs('/heartbeat', hb, `Basic ${a.token}`)],
            ['an empty bearer token', (a: TestAgent) => a.postAs('/heartbeat', hb, 'Bearer ')],
            ['a wrong secret', (a: TestAgent) => a.postAs('/heartbeat', hb, `Bearer ${a.token.split('.')[0]}.${'x'.repeat(43)}`)],
            ['an unknown key id', (a: TestAgent) => a.postAs('/heartbeat', hb, `Bearer ffffffffffff.${a.token.split('.')[1]}`)],
            ['a key id without a secret', (a: TestAgent) => a.postAs('/heartbeat', hb, `Bearer ${a.token.split('.')[0]}`)],
            ['a key with an extra part', (a: TestAgent) => a.postAs('/heartbeat', hb, `Bearer ${a.token}.extra`)],
            ['the secret as the key id', (a: TestAgent) => a.postAs('/heartbeat', hb, `Bearer ${a.token.split('.')[1]}.${a.token.split('.')[0]}`)],
        ])('answers 401 for %s, always the same error', async (_label, call) => {
            unauthorized(await call(agent))
        })

        it('protects every agent route', async () => {
            const id = randomId()
            const routes: [string, unknown][] = [
                ['/heartbeat', hb], ['/sync/start', {trigger: 'manual'}], [`/sync/${id}/items`, {items: []}],
                [`/sync/${id}/complete`, {
                    expectedCount: 0,
                    presentExternalIds: []
                }], [`/sync/${id}/fail`, {error: 'x'}],
                ['/jobs/claim', {types: ['ping']}], [`/jobs/${id}/complete`, {}], [`/jobs/${id}/fail`, {
                    code: 'x',
                    message: 'y',
                    retryable: true
                }],
            ]

            for (const [path, body] of routes) unauthorized(await agent.postAs(path, body, null))
        })

        it('does not accept a user session or an admin session instead of the key', async () => {
            const res = await admin.post(`${BASE}/heartbeat`, hb)

            unauthorized(res)
        })

        it('checks the key before the body: a bad key with a bad body is 401, not 400', async () => {
            unauthorized(await agent.postAs('/heartbeat', {}, null))
        })

        it('does not need a CSRF token or a session', async () => {
            const res = await anonymous.post(`${BASE}/heartbeat`, hb, {authorization: `Bearer ${agent.token}`})

            expect(res.statusCode).toBe(200)
            expect(res.headers['set-cookie']).toBeUndefined()
        })
    })

    describe('POST /accounting/agent/heartbeat', () => {
        it('answers with the server time, the schedule and whether a sync was requested', async () => {
            const agent = await createAgent(ctx, admin)
            const before = Date.now()

            const data = await heartbeat(agent)

            expect(data).toEqual({
                serverTime: expect.any(String),
                syncRequested: false,
                syncIntervalSeconds: 21600,
                pollIntervalSeconds: 30,
                pendingJobs: expect.any(Number),
            })
            expect(new Date(data.serverTime).getTime()).toBeGreaterThanOrEqual(before - 1000)
        })

        it('turns a never-connected agent online and stores what it reported', async () => {
            const agent = await createAgent(ctx, admin)
            expect((await agentStatus(admin, agent.id)).status).toBe('never_connected')

            await heartbeat(agent, {version: '1.2.3', providerReachable: true})

            expect(await agentStatus(admin, agent.id)).toMatchObject({
                status: 'online', version: '1.2.3', providerReachable: true, providerError: null, offlineSince: null,
                lastSeenAt: expect.any(String), lastIp: expect.any(String),
            })
        })

        it('keeps the provider error text (cut to 300 characters) and clears it when the provider is back', async () => {
            const agent = await createAgent(ctx, admin)

            await heartbeat(agent, {
                providerReachable: false,
                providerError: 'timeout talking to the accounting system'
            })
            expect(await agentStatus(admin, agent.id)).toMatchObject({
                providerReachable: false,
                providerError: 'timeout talking to the accounting system'
            })

            await heartbeat(agent, {providerReachable: false, providerError: null})
            expect((await agentStatus(admin, agent.id)).providerError).toBe('unreachable')

            await heartbeat(agent, {providerReachable: true})
            expect(await agentStatus(admin, agent.id)).toMatchObject({providerReachable: true, providerError: null})
        })

        it('counts the jobs that are due', async () => {
            const agent = await createAgent(ctx, admin)
            const before = (await heartbeat(agent)).pendingJobs

            await enqueuePing(admin)
            await enqueuePing(admin)

            expect((await heartbeat(agent)).pendingJobs).toBe(before + 2)
        })

        it('writes to the timeline only on a change of the provider state: down, then up', async () => {
            const agent = await createAgent(ctx, admin)
            const events = async () => (await auditOf(admin, `&event=provider.down`)).items.concat((await auditOf(admin, `&event=provider.up`)).items).filter((e) => e.agentId === agent.id)

            await heartbeat(agent, {providerReachable: true}) // first pulse: nothing to compare with
            await heartbeat(agent, {providerReachable: true})
            expect(await events()).toEqual([])

            await heartbeat(agent, {providerReachable: false, providerError: 'down'})
            await heartbeat(agent, {providerReachable: false, providerError: 'still down'})
            const down = await events()
            expect(down).toHaveLength(1)
            expect(down[0]).toMatchObject({event: 'provider.down', level: 'warn', data: {error: 'down'}})

            await heartbeat(agent, {providerReachable: true})
            expect((await events()).map((e) => e.event).sort()).toEqual(['provider.down', 'provider.up'])
        })

        it('does not record a first pulse of an unreachable provider as "down" (there was no earlier state)', async () => {
            const agent = await createAgent(ctx, admin)

            await heartbeat(agent, {providerReachable: false})

            const events = (await auditOf(admin, '&event=provider.down')).items.filter((e) => e.agentId === agent.id)
            expect(events).toEqual([])
        })

        it.each([
            ['a missing version', {providerReachable: true}],
            ['a blank version', {version: '  ', providerReachable: true}],
            ['a version over 30 characters', {version: 'v'.repeat(31), providerReachable: true}],
            ['a missing providerReachable', {version: '1'}],
            ['a non-boolean providerReachable', {version: '1', providerReachable: 'yes'}],
            ['a providerError over 300 characters', {
                version: '1',
                providerReachable: false,
                providerError: 'e'.repeat(301)
            }],
        ])('rejects %s', async (_label, body) => {
            const agent = await createAgent(ctx, admin)

            expectValidationError(await agent.post('/heartbeat', body))
        })
    })

    describe('offline detection', () => {
        const OFFLINE = 4 * MIN // the online window is 3 minutes

        it('marks an agent that went quiet as offline, once, and welcomes it back', async () => {
            const agent = await createAgent(ctx, admin)
            await heartbeat(agent)

            await withNowPlus(OFFLINE, () => watch.execute())
            await withNowPlus(OFFLINE + MIN, () => watch.execute()) // a second run adds nothing

            const offline = (await auditOf(admin, '&event=agent.offline')).items.filter((e) => e.agentId === agent.id)
            expect(offline).toHaveLength(1)
            expect(offline[0]).toMatchObject({level: 'warn', summary: expect.stringContaining(agent.name)})
            expect(await withNowPlus(OFFLINE, () => agentStatus(admin, agent.id))).toMatchObject({
                status: 'offline',
                offlineSince: expect.any(String)
            })

            await heartbeat(agent)

            const back = (await auditOf(admin, '&event=agent.online')).items.filter((e) => e.agentId === agent.id)
            expect(back).toHaveLength(1)
            expect(back[0].data.offlineMs).toBeGreaterThanOrEqual(0)
            expect(await agentStatus(admin, agent.id)).toMatchObject({status: 'online', offlineSince: null})
        })

        it('does not mark an agent that pulsed recently, one that never connected, or a revoked one', async () => {
            const [fresh, never, revoked] = [await createAgent(ctx, admin), await createAgent(ctx, admin), await createAgent(ctx, admin)]
            await heartbeat(fresh)
            await heartbeat(revoked)
            await admin.post(`/admin/accounting/agents/${revoked.id}/revoke`)

            await withNowPlus(2 * MIN, () => watch.execute())
            await withNowPlus(OFFLINE, () => watch.execute())

            const offlineIds = (await auditOf(admin, '&event=agent.offline')).items.map((e) => e.agentId)
            expect(offlineIds).not.toContain(never.id)
            expect(offlineIds).not.toContain(revoked.id)
            expect(offlineIds).toContain(fresh.id)
        })

        it('shows the status in the overview according to the last pulse', async () => {
            const agent = await createAgent(ctx, admin)
            await heartbeat(agent)

            expect((await withNowPlus(2 * MIN, () => agentStatus(admin, agent.id))).status).toBe('online')
            expect((await withNowPlus(OFFLINE, () => agentStatus(admin, agent.id))).status).toBe('offline')
        })
    })

    describe('POST /admin/accounting/agents/:id/revoke', () => {
        it('locks the agent out at once and shows it as revoked', async () => {
            const agent = await createAgent(ctx, admin)
            await heartbeat(agent)

            const res = await admin.post(`/admin/accounting/agents/${agent.id}/revoke`)

            expectOk(res, 200, 'ACCOUNTING_AGENT_REVOKE_SUCCESS')
            expect(res.json().data).toMatchObject({id: agent.id, status: 'revoked', isActive: false})
            expectError(await agent.post('/heartbeat', {
                version: '1',
                providerReachable: true
            }), 401, 'ACCOUNTING_AGENT_UNAUTHORIZED')
            expect((await agentStatus(admin, agent.id)).status).toBe('revoked')
            const entry = (await auditOf(admin, '&event=agent.revoked')).items.find((e) => e.agentId === agent.id)
            expect(entry).toMatchObject({level: 'warn', data: {by: adminSession.userId}})
        })

        it('can be repeated, and answers 404 for an unknown agent and 400 for a malformed id', async () => {
            const agent = await createAgent(ctx, admin)
            await admin.post(`/admin/accounting/agents/${agent.id}/revoke`)

            expect((await admin.post(`/admin/accounting/agents/${agent.id}/revoke`)).statusCode).toBe(200)
            expectError(await admin.post(`/admin/accounting/agents/${randomId()}/revoke`), 404, 'ACCOUNTING_AGENT_NOT_FOUND')
            expectValidationError(await admin.post('/admin/accounting/agents/not-a-uuid/revoke'))
        })
    })

    describe('POST /admin/accounting/sync-request', () => {
        it('asks every active agent for a sync, which they hear on their next pulse', async () => {
            const [a, b, gone] = [await createAgent(ctx, admin), await createAgent(ctx, admin), await createAgent(ctx, admin)]
            await admin.post(`/admin/accounting/agents/${gone.id}/revoke`)
            const before = (await adminStatusOf(admin)).agents.filter((x: any) => x.isActive).length

            const res = await admin.post('/admin/accounting/sync-request')

            expectOk(res, 200, 'ACCOUNTING_SYNC_REQUEST_SUCCESS')
            expect(res.json().data.agents).toBe(before)
            expect((await agentStatus(admin, a.id)).syncRequestedAt).toEqual(expect.any(String))
            expect((await agentStatus(admin, gone.id)).syncRequestedAt).toBeNull()
            expect((await heartbeat(a)).syncRequested).toBe(true)
            expect((await heartbeat(b)).syncRequested).toBe(true)
            expect((await auditOf(admin, '&event=sync.requested')).items[0].data).toEqual({by: adminSession.userId})
        })

        it('is cleared when the agent starts a sync', async () => {
            const agent = await createAgent(ctx, admin)
            await admin.post('/admin/accounting/sync-request')
            expect((await heartbeat(agent)).syncRequested).toBe(true)

            const started = await agent.post('/sync/start', {trigger: 'manual'})
            await agent.post(`/sync/${started.json().data.syncId}/fail`, {error: 'test'})

            expect((await heartbeat(agent)).syncRequested).toBe(false)
        })
    })

    describe('access control of the admin routes', () => {
        it('needs an admin, and the CSRF header for writes', async () => {
            const shopper = (await createUserSession(ctx)).api
            const noCsrf = apiWithoutCsrf(ctx.app, adminSession.session)
            const agent = await createAgent(ctx, admin)
            const calls: ['GET' | 'POST', string, unknown?][] = [
                ['GET', '/admin/accounting/status'], ['GET', '/admin/accounting/audit'], ['GET', '/admin/accounting/syncs'], ['GET', '/admin/accounting/jobs'],
                ['POST', '/admin/accounting/agents', {name: 'x'}], ['POST', `/admin/accounting/agents/${agent.id}/revoke`, {}],
                ['POST', '/admin/accounting/sync-request', {}], ['POST', '/admin/accounting/jobs/ping', {}],
            ]

            for (const [method, url, body] of calls) {
                expect([401, 403]).toContain((await anonymous.request(method, url, body)).statusCode)
                expect((await shopper.request(method, url, body)).statusCode).toBe(403)
                if (method === 'POST') expect([401, 403]).toContain((await noCsrf.request(method, url, body)).statusCode)
            }
            expect((await agentStatus(admin, agent.id)).isActive).toBe(true) // the revoke was refused
        })

        it('does not accept an agent key on admin routes', async () => {
            const agent = await createAgent(ctx, admin)
            const res = await anonymous.get('/admin/accounting/status', {authorization: `Bearer ${agent.token}`})

            expect([401, 403]).toContain(res.statusCode)
        })
    })
})
