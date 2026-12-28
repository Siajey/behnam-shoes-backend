import { afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals'

import { HttpReachabilityProbe } from '@api/health/infrastructure'
import {
  GET_ACCOUNTING_STATUS,
  CACHE_SERVICE,
  CHECK_CARRIER_CONNECTIONS,
  CIRCUIT_BREAKER_FACTORY,
  FILE_STORAGE,
} from '@common/di'
import { IGetAccountingStatus } from '@api/accounting/application'
import { CarrierConnectionStatus, ICheckCarrierConnections } from '@api/shipping/application'
import { ICache } from '@common/cache'
import { ICircuitBreakerFactory } from '@common/resilience'
import { IFileStorage } from '@common/storage'
import { UserRole } from '@api/users/domain'

import { TestContext, testContextE2e } from '../test-context.e2e'
import { Api, createUserSession } from '../../util/test.util'
import { fetchReport, healthSystem } from './health-test.util'

jest.setTimeout(60_000)

describe('Health: probes (e2e)', () => {
  let ctx: TestContext
  let admin: Api
  let health: ReturnType<typeof healthSystem>

  beforeAll(async () => {
    ctx = await testContextE2e()
    admin = (await createUserSession(ctx, UserRole.ADMIN)).api
    health = healthSystem(ctx.app)
  })

  afterEach(async () => {
    jest.restoreAllMocks()
    await fetchReport(admin) // forget the stubbed answers
  })

  /** Runs every probe again and returns one check of the report. */
  const check = async (name: string) => (await fetchReport(admin)).check(name)

  describe('database', () => {
    it('is up, critical, and fast', async () => {
      const c = await check('database')

      expect(c).toMatchObject({ status: 'up', critical: true, group: 'infrastructure' })
      expect(c.latencyMs).toBeLessThan(1_000)
    })
  })

  describe('redis', () => {
    const cache = () => ctx.app.get<ICache>(CACHE_SERVICE, { strict: false })
    /** A cache that works: it gives back what was stored. */
    const workingCache = () => {
      const store = new Map<string, unknown>()
      jest
        .spyOn(cache(), 'set')
        .mockImplementation(
          (async (key: string, value: unknown) => void store.set(key, value)) as any,
        )
      jest.spyOn(cache(), 'get').mockImplementation((async (key: string) => store.get(key)) as any)
      jest
        .spyOn(cache(), 'delete')
        .mockImplementation((async (key: string) => void store.delete(key)) as any)
      return store
    }

    it('is up when the cache gives back what was stored, and removes its key', async () => {
      health.overrideConfig({ CACHE_ENABLED: undefined })
      const store = workingCache()

      const c = await check('redis')

      expect(c).toMatchObject({ status: 'up', critical: false, group: 'infrastructure' })
      expect(cache().set).toHaveBeenCalledWith('health:probe', expect.any(String), 30)
      expect(store.has('health:probe')).toBe(false)
    })

    it('is down when the cache returns something else (the port never throws, it just loses the value)', async () => {
      health.overrideConfig({ CACHE_ENABLED: undefined })
      workingCache()
      jest.spyOn(cache(), 'get').mockResolvedValue(null as any)

      const c = await check('redis')

      expect(c).toMatchObject({
        status: 'down',
        message: 'the cache did not return what was stored',
      })
    })

    it('is skipped when the cache is turned off', async () => {
      health.overrideConfig({ CACHE_ENABLED: 'false' })

      const c = await check('redis')

      expect(c).toMatchObject({ status: 'skipped', message: 'the cache is turned off' })
    })
  })

  describe('object-storage', () => {
    const storage = () => ctx.app.get<IFileStorage>(FILE_STORAGE, { strict: false })

    it('is up when the bucket answers "not found" for a key that does not exist', async () => {
      const head = jest.spyOn(storage(), 'head').mockResolvedValue(null as any)

      const c = await check('object-storage')

      expect(c).toMatchObject({ status: 'up', critical: false, group: 'infrastructure' })
      expect(head).toHaveBeenCalledWith('health/probe')
    })

    it('is down when the bucket refuses us (network or credentials)', async () => {
      jest.spyOn(storage(), 'head').mockRejectedValue(new Error('AccessDenied'))

      const c = await check('object-storage')

      expect(c).toMatchObject({ status: 'down', message: 'Error: AccessDenied' })
    })
  })

  describe('process', () => {
    it('reports the event loop and memory as numbers', async () => {
      const c = await check('process')

      expect(['up', 'degraded']).toContain(c.status) // a busy test run may block the event loop for a moment
      expect(c.critical).toBe(false)
      expect(c.details).toEqual({
        eventLoopP99Ms: expect.any(Number),
        heapUsedMb: expect.any(Number),
        heapLimitMb: expect.any(Number),
        rssMb: expect.any(Number),
        uptimeSeconds: expect.any(Number),
      })
    })

    it('is degraded when memory use is above the configured share of the limit', async () => {
      health.overrideConfig({ HEALTH_MAX_HEAP_RATIO: '0' })

      const c = await check('process')

      expect(c.status).toBe('degraded')
      expect(c.message).toMatch(/memory is \d+% of the limit/)
    })

    it('is degraded when the event loop is blocked for longer than allowed', async () => {
      health.overrideConfig({ HEALTH_MAX_EVENT_LOOP_DELAY_MS: '-1', HEALTH_MAX_HEAP_RATIO: '10' })

      const c = await check('process')

      expect(c.status).toBe('degraded')
      expect(c.message).toMatch(/the event loop is blocked for up to \d+ ms/)
    })

    it('is up when both limits are far away', async () => {
      health.overrideConfig({
        HEALTH_MAX_EVENT_LOOP_DELAY_MS: '600000',
        HEALTH_MAX_HEAP_RATIO: '10',
      })

      const c = await check('process')

      expect(c).toMatchObject({ status: 'up', message: null })
    })
  })

  describe('circuit-breakers', () => {
    const factory = () =>
      ctx.app.get<ICircuitBreakerFactory>(CIRCUIT_BREAKER_FACTORY, { strict: false })
    const breakers = (...list: [string, string][]) =>
      jest
        .spyOn(factory(), 'snapshot')
        .mockReturnValue(list.map(([name, state]) => ({ name, state })) as any)

    it('is degraded exactly when a real breaker is not closed', async () => {
      const c = await check('circuit-breakers')

      const list: { name: string; state: string }[] = c.details!.breakers
      expect(Array.isArray(list)).toBe(true)
      const open = list.filter((b) => b.state !== 'closed')
      expect(c.status).toBe(open.length > 0 ? 'degraded' : 'up')
      expect(c).toMatchObject({ critical: false, group: 'application' })
    })

    it('is up when every breaker is closed, and lists them', async () => {
      breakers(['tipax', 'closed'], ['zibal', 'closed'])

      const c = await check('circuit-breakers')

      expect(c).toMatchObject({ status: 'up', message: null })
      expect(c.details).toEqual({
        breakers: [
          { name: 'tipax', state: 'closed' },
          { name: 'zibal', state: 'closed' },
        ],
      })
    })

    it('is degraded when a breaker is open', async () => {
      breakers(['tipax', 'open'], ['zibal', 'closed'])

      const c = await check('circuit-breakers')

      expect(c).toMatchObject({ status: 'degraded', message: 'tipax is open' })
      expect(c.details!.breakers).toHaveLength(2)
    })

    it('counts a half-open breaker too and names every one that is not closed', async () => {
      breakers(['tipax', 'open'], ['zibal', 'half-open'], ['s3', 'closed'])

      const c = await check('circuit-breakers')

      expect(c).toMatchObject({ status: 'degraded', message: 'tipax is open; zibal is half-open' })
    })

    it('is up when no breaker exists yet', async () => {
      breakers()

      expect((await check('circuit-breakers')).status).toBe('up')
    })
  })

  describe('shipping-carriers', () => {
    const carriers = () =>
      ctx.app.get<ICheckCarrierConnections>(CHECK_CARRIER_CONNECTIONS, { strict: false })
    const answer = (list: CarrierConnectionStatus[]) =>
      jest.spyOn(carriers(), 'execute').mockResolvedValue(list)
    const up = (carrier = 'tipax'): CarrierConnectionStatus => ({
      carrier,
      status: 'up',
      latencyMs: 120,
      error: null,
    })
    const skipped = (carrier = 'tipax'): CarrierConnectionStatus => ({
      carrier,
      status: 'skipped',
      latencyMs: 0,
      error: 'not_configured',
    })
    const down = (carrier = 'tipax', error = 'http_401'): CarrierConnectionStatus => ({
      carrier,
      status: 'down',
      latencyMs: 300,
      error,
    })

    it('is up when the login works, and shows each carrier in the details', async () => {
      answer([up()])

      const c = await check('shipping-carriers')

      expect(c).toMatchObject({ status: 'up', critical: false, group: 'external', message: null })
      expect(c.details).toEqual({ tipax: { status: 'up', latencyMs: 120, error: null } })
    })

    it('is down, with the carrier and the code, when the login is refused', async () => {
      answer([down()])

      const c = await check('shipping-carriers')

      expect(c).toMatchObject({ status: 'down', message: 'tipax: http_401' })
      expect(c.details).toEqual({ tipax: { status: 'down', latencyMs: 300, error: 'http_401' } })
    })

    it('names every failing carrier', async () => {
      answer([down('tipax', 'http_401'), down('other', 'timeout'), up('third')])

      const c = await check('shipping-carriers')

      expect(c).toMatchObject({ status: 'down', message: 'tipax: http_401; other: timeout' })
    })

    it('is skipped when no carrier has an API configured', async () => {
      answer([skipped()])

      const c = await check('shipping-carriers')

      expect(c).toMatchObject({ status: 'skipped', message: 'no carrier has an API configured' })
    })

    it('is skipped when there is no carrier with an API at all', async () => {
      answer([])

      expect((await check('shipping-carriers')).status).toBe('skipped')
    })

    it('ignores skipped carriers next to a working one', async () => {
      answer([up(), skipped('other')])

      expect((await check('shipping-carriers')).status).toBe('up')
    })

    it('is down when the check itself blows up', async () => {
      jest.spyOn(carriers(), 'execute').mockRejectedValue(new Error('network'))

      expect(await check('shipping-carriers')).toMatchObject({
        status: 'down',
        message: 'Error: network',
      })
    })

    it('does not log in again within 5 minutes unless a refresh is asked for', async () => {
      const execute = answer([up()])
      await fetchReport(admin) // refresh=true
      await fetchReport(admin, false)
      await fetchReport(admin, false)
      expect(execute).toHaveBeenCalledTimes(1)

      await fetchReport(admin)
      expect(execute).toHaveBeenCalledTimes(2)
    })
  })

  describe('zibal and other reachability checks', () => {
    const URL = 'https://gateway.test'
    const fetchAnswers = (status: number) =>
      jest.spyOn(globalThis, 'fetch').mockResolvedValue({ status } as Response)

    it.each([200, 302, 401, 404])(
      'is up for HTTP %i: any answer below 500 means the gateway is reachable',
      async (status) => {
        fetchAnswers(status)

        const outcome = await new HttpReachabilityProbe('zibal', URL).check()

        expect(outcome).toEqual({ status: 'up', details: { httpStatus: status } })
      },
    )

    it.each([500, 502, 503])('is degraded for HTTP %i', async (status) => {
      fetchAnswers(status)

      const outcome = await new HttpReachabilityProbe('zibal', URL).check()

      expect(outcome).toEqual({
        status: 'degraded',
        message: `answers with HTTP ${status}`,
        details: { httpStatus: status },
      })
    })

    it('sends a HEAD request and does not follow redirects', async () => {
      const spy = fetchAnswers(200)

      await new HttpReachabilityProbe('zibal', URL).check()

      expect(spy).toHaveBeenCalledWith(
        URL,
        expect.objectContaining({ method: 'HEAD', redirect: 'manual' }),
      )
    })

    it('is skipped, without any request, when no address is configured', async () => {
      const spy = fetchAnswers(200)

      const outcome = await new HttpReachabilityProbe('zibal', null).check()

      expect(outcome).toEqual({ status: 'skipped', message: 'not configured' })
      expect(spy).not.toHaveBeenCalled()
    })

    it('throws when it cannot connect, which the checker reports as down', async () => {
      jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'))

      await expect(new HttpReachabilityProbe('zibal', URL).check()).rejects.toThrow('ECONNREFUSED')
    })

    it('is a non-critical external probe', () => {
      const probe = new HttpReachabilityProbe('zibal', URL)

      expect(probe).toMatchObject({ name: 'zibal', group: 'external', critical: false })
    })
  })

  describe('accounting-agent', () => {
    const accounting = () =>
      ctx.app.get<IGetAccountingStatus>(GET_ACCOUNTING_STATUS, { strict: false })
    const HOUR = 3_600_000

    /** A status as the accounting module reports it. Every part can be replaced. */
    const answer = (over: Record<string, unknown> = {}) => {
      const now = new Date()
      const agent = (status: string, providerReachable: boolean | null = true) => ({
        status,
        agent: { toProps: () => ({ name: 'shop-pc', lastSeenAt: now, providerReachable }) },
      })
      const status = {
        now,
        agents: [agent('online')],
        lastCompletedSync: { finishedAt: now },
        jobCounts: { pending: 0, needs_attention: 0 },
        ...over,
      }
      jest.spyOn(accounting(), 'execute').mockResolvedValue(status as any)
      return { now, agent }
    }

    it('is skipped when no agent is set up', async () => {
      answer({ agents: [] })

      expect(await check('accounting-agent')).toMatchObject({
        status: 'skipped',
        message: 'no accounting agent is set up',
      })
    })

    it('is skipped when every agent was revoked', async () => {
      const { agent } = answer()
      answer({ agents: [agent('revoked')] })

      expect((await check('accounting-agent')).status).toBe('skipped')
    })

    it('is up when the agent is online, the system answers and the data is fresh', async () => {
      const { now } = answer()

      const c = await check('accounting-agent')

      expect(c).toMatchObject({ status: 'up', critical: false, group: 'external', message: null })
      expect(c.details).toEqual({
        agents: [
          {
            name: 'shop-pc',
            status: 'online',
            lastSeenAt: now.toISOString(),
            accountingReachable: true,
          },
        ],
        dataAgeHours: 0,
        jobsPending: 0,
        jobsNeedingAttention: 0,
      })
    })

    it('is degraded when no agent is online (a shop PC that is off at night is normal, so never down)', async () => {
      const { agent } = answer()
      answer({ agents: [agent('offline')] })

      expect(await check('accounting-agent')).toMatchObject({
        status: 'degraded',
        message: 'no agent is online',
      })
    })

    it('is degraded when the accounting system does not answer the agent', async () => {
      const { agent } = answer()
      answer({ agents: [agent('online', false)] })

      expect(await check('accounting-agent')).toMatchObject({
        status: 'degraded',
        message: 'the accounting system does not answer',
      })
    })

    it('does not blame the system when it has not reported yet', async () => {
      const { agent } = answer()
      answer({ agents: [agent('online', null)] })

      expect((await check('accounting-agent')).status).toBe('up')
    })

    it('is degraded when no sync has ever completed', async () => {
      answer({ lastCompletedSync: null })

      const c = await check('accounting-agent')

      expect(c).toMatchObject({ status: 'degraded', message: 'no sync has completed yet' })
      expect(c.details!.dataAgeHours).toBeNull()
    })

    it('is degraded when the last sync is older than 36 hours, and up just under it', async () => {
      const now = new Date()
      answer({ now, lastCompletedSync: { finishedAt: new Date(now.getTime() - 40 * HOUR) } })
      expect(await check('accounting-agent')).toMatchObject({
        status: 'degraded',
        message: 'the last completed sync is 40 hours old',
      })

      answer({ now, lastCompletedSync: { finishedAt: new Date(now.getTime() - 35 * HOUR) } })
      expect((await check('accounting-agent')).status).toBe('up')
    })

    it('uses the configured data age limit', async () => {
      health.overrideConfig({ HEALTH_ACCOUNTING_MAX_DATA_AGE_HOURS: '1' })
      const now = new Date()
      answer({ now, lastCompletedSync: { finishedAt: new Date(now.getTime() - 2 * HOUR) } })

      expect(await check('accounting-agent')).toMatchObject({
        status: 'degraded',
        message: 'the last completed sync is 2 hours old',
      })
    })

    it('is degraded when jobs need attention, and shows the counts', async () => {
      answer({ jobCounts: { pending: 4, needs_attention: 2 } })

      const c = await check('accounting-agent')

      expect(c).toMatchObject({ status: 'degraded', message: '2 job(s) need attention' })
      expect(c.details).toMatchObject({ jobsPending: 4, jobsNeedingAttention: 2 })
    })

    it('lists every problem, and is still only degraded', async () => {
      const { agent } = answer()
      answer({
        agents: [agent('offline')],
        lastCompletedSync: null,
        jobCounts: { pending: 0, needs_attention: 1 },
      })

      const c = await check('accounting-agent')

      expect(c.status).toBe('degraded')
      expect(c.message).toBe(
        'no agent is online; no sync has completed yet; 1 job(s) need attention',
      )
    })
  })
})
