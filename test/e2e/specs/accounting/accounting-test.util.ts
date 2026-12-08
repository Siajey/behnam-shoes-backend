import {expect} from '@jest/globals'

import {NestFastifyApplication} from '@nestjs/platform-fastify'

import {Api, anonymousApi, uid} from '../../util/test.util'
import {TestContext} from '../test-context.e2e'
import {SyncBatchBody} from "@api/accounting/presentation";

export const MIN = 60_000
export const DAY = 24 * 60 * MIN
export const BASE = '/accounting/agent'

/* The key and the attribute names are mapped by settings: map the two shoe attributes for every spec. */
process.env.ACCOUNTING_ATTRIBUTE_MAP ??= JSON.stringify({size: 'size', color: 'color'})

/** Sets environment variables for the duration of `fn` (the settings are read on every request). */
export const withEnv = async <T>(vars: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> => {
    const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]))
    for (const [k, v] of Object.entries(vars)) (v === undefined ? delete process.env[k] : (process.env[k] = v))
    try {
        return await fn()
    } finally {
        for (const [k, v] of Object.entries(before)) (v === undefined ? delete process.env[k] : (process.env[k] = v))
    }
}

/** The agent on the shop PC: a bearer key, no session, no CSRF. */
export interface TestAgent {
    id: string
    token: string
    provider: string
    name: string
    get: (path: string) => ReturnType<Api['get']>
    post: (path: string, body?: unknown) => ReturnType<Api['post']>
    /** The same call with a hand-written Authorization header (or none). */
    postAs: (path: string, body: unknown, authorization: string | null) => ReturnType<Api['post']>
}

export const agentApi = (app: NestFastifyApplication, token: string, extra: {id: string; provider: string; name: string}): TestAgent => {
    const api = anonymousApi(app)
    const headers = {authorization: `Bearer ${token}`}
    return {
        ...extra,
        token,
        get: (path) => api.get(`${BASE}${path}`, headers),
        post: (path, body = {}) => api.post(`${BASE}${path}`, body, headers),
        postAs: (path, body, authorization) => api.post(`${BASE}${path}`, body, authorization === null ? {} : {authorization}),
    }
}

/** Every agent gets its own provider code, so syncs of different tests never deactivate each other's variants. */
export const createAgent = async (ctx: TestContext, admin: Api, overrides: Record<string, unknown> = {}): Promise<TestAgent> => {
    const res = await admin.post('/admin/accounting/agents', {name: `Agent ${uid()}`, provider: `p${uid()}`, ...overrides})
    expect(res.statusCode).toBe(201)
    const {agent, token} = res.json().data
    return agentApi(ctx.app, token, {id: agent.id, provider: agent.provider, name: agent.name})
}

export const heartbeat = async (agent: TestAgent, body: Record<string, unknown> = {}) => {
    const res = await agent.post('/heartbeat', {version: '1.0.0', providerReachable: true, ...body})
    expect(res.statusCode).toBe(200)
    return res.json().data
}

let counter = 0
/** A numeric external id (the accounting system's ItemID is a number) that is unique within the run. */
export const externalId = () => String(100_000 + ++counter * 7 + Math.floor(Math.random() * 5))

export const agentItem = (overrides: Record<string, unknown> = {}) => ({
    externalId: externalId(),
    code: `SKU-${uid().toUpperCase()}`,
    title: `Item ${uid()}`,
    isActive: true,
    properties: [{title: 'size', value: '42'}, {title: 'color', value: 'black'}],
    prices: {DefaultPrice: 10_000}, // Rial: 1000 Toman
    stocks: [{stockId: 1, quantity: 5}],
    ...overrides,
})

const open: {agent: TestAgent; id: string}[] = []

export const startSync = async (agent: TestAgent, trigger: 'scheduled' | 'manual' = 'scheduled') => {
    const res = await agent.post('/sync/start', {trigger})
    expect(res.statusCode).toBe(200)
    const id = res.json().data.syncId as string
    open.push({agent, id})
    return id
}

export const sendItems = async (agent: TestAgent, syncId: string, items: unknown[]) => {
    for (let i = 0; i < items.length; i += 500) {
        const res = await agent.post(`/sync/${syncId}/items`, {items: items.slice(i, i + 500)})
        expect(res.statusCode).toBe(200)
    }
}

export const completeBody = (items: {externalId: string}[], expectedCount = items.length) => ({
    expectedCount,
    presentExternalIds: items.map((i) => i.externalId),
})

/** A whole sync: start, upload, complete. Returns the id and the completed run. */
export const runSync = async (
    agent: TestAgent,
    items: SyncBatchBody['items'],
    trigger: 'scheduled' | 'manual' = 'scheduled'
) => {
    const syncId = await startSync(agent, trigger)
    if (items.length > 0) await sendItems(agent, syncId, items)
    const res = await agent.post(`/sync/${syncId}/complete`, completeBody(items))
    expect(res.statusCode).toBe(200)
    return {syncId, run: res.json().data}
}

/** The syncs are global (only one may run at a time), so every test closes what it opened. */
export const closeOpenSyncs = async () => {
    for (const {agent, id} of open.splice(0)) await agent.post(`/sync/${id}/fail`, {error: 'test cleanup'})
}

export const variantsOf = async (admin: Api, provider: string) => {
    const res = await admin.get(`/admin/variants?source=${provider}&pageSize=100`)
    expect(res.statusCode).toBe(200)
    return res.json().data.items as any[]
}

export const variantByExternalId = async (admin: Api, provider: string, id: string) =>
    (await variantsOf(admin, provider)).find((v) => v.externalId === id)

export const adminSync = async (admin: Api, id: string, query = '') => {
    const res = await admin.get(`/admin/accounting/syncs/${id}${query}`)
    expect(res.statusCode).toBe(200)
    return res.json().data as {sync: any; changes: {items: any[]; total: number; page: number; pageSize: number}}
}

export const adminJobs = async (admin: Api, query = '') => {
    const res = await admin.get(`/admin/accounting/jobs${query}`)
    expect(res.statusCode).toBe(200)
    return res.json().data as {items: any[]; total: number; page: number; pageSize: number}
}

export const adminJob = async (admin: Api, id: string) => (await adminJobs(admin, '?pageSize=100')).items.find((j) => j.id === id)

export const auditOf = async (admin: Api, query = '') => {
    const res = await admin.get(`/admin/accounting/audit?pageSize=100${query}`)
    expect(res.statusCode).toBe(200)
    return res.json().data as {items: any[]; total: number; page: number; pageSize: number}
}

export const adminStatusOf = async (admin: Api) => {
    const res = await admin.get('/admin/accounting/status')
    expect(res.statusCode).toBe(200)
    return res.json().data
}

export const agentStatus = async (admin: Api, agentId: string) =>
    ((await adminStatusOf(admin)).agents as any[]).find((a) => a.id === agentId)

export const enqueuePing = async (admin: Api, type: 'ping' | 'reference-data' = 'ping') => {
    const res = await admin.post(`/admin/accounting/jobs/${type}`)
    expect(res.statusCode).toBe(201)
    return res.json().data
}

export const claim = async (agent: TestAgent, types: string[] = ['ping'], max = 10) => {
    const res = await agent.post('/jobs/claim', {max, types})
    expect(res.statusCode).toBe(200)
    return res.json().data as {id: string; type: string; payload: any; attempts: number}[]
}

/** Claims and completes every due job of these types, so a test starts with an empty queue. */
export const drainJobs = async (agent: TestAgent, types: string[] = ['ping', 'reference-data', 'invoice.create']) => {
    for (let round = 0; round < 20; round++) {
        const jobs = await claim(agent, types)
        if (jobs.length === 0) return
        for (const job of jobs) await agent.post(`/jobs/${job.id}/complete`, {result: {drained: true}})
    }
}
