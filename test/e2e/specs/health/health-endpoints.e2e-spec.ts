import { afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals'

import { HealthChecker, IGetHealthReport, ProbeOutcome } from '@api/health/application'
import { HealthMonitorJob } from '@api/health/infrastructure'
import { UserRole } from '@api/users/domain'
import { GET_HEALTH_REPORT, HEALTH_CHECKER } from '@common/di'

import { TestContext, testContextE2e } from '../test-context.e2e'
import {
  Api,
  UserSession,
  anonymousApi,
  apiWithoutCsrf,
  createUserSession,
  expectOk,
  withNowPlus,
} from '../../util/test.util'
import { PROBE_NAMES, REPORT_URL, fetchReport, healthSystem, sleep } from './health-test.util'

jest.setTimeout(60_000)

const DOWN: ProbeOutcome = { status: 'down', message: 'stubbed' }

describe('Health: endpoints and overall status (e2e)', () => {
  let ctx: TestContext
  let adminSession: UserSession
  let admin: Api
  let anonymous: Api
  let health: ReturnType<typeof healthSystem>

  beforeAll(async () => {
    ctx = await testContextE2e()
    adminSession = await createUserSession(ctx, UserRole.ADMIN)
    admin = adminSession.api
    anonymous = anonymousApi(ctx.app)
    health = healthSystem(ctx.app)
  })

  afterEach(async () => {
    jest.restoreAllMocks()
    await fetchReport(admin) // forget the stubbed answers: the next test starts from the real state
  })

  /** Every probe answers "up", except the ones given. Returns the report data. */
  const overall = async (overrides: Record<string, ProbeOutcome> = {}) => {
    health.stubAll({ status: 'up' })
    for (const [name, outcome] of Object.entries(overrides)) health.stub(name, outcome)
    return (await fetchReport(admin)).data
  }
  /** Makes one probe answer with `status` and lets the checker see it. */
  const setStatus = async (name: string, status: ProbeOutcome['status']) => {
    health.stub(name, { status, message: status === 'up' ? undefined : 'stubbed' })
    await fetchReport(admin)
  }
  /** The checker's own logger. Other code logs through the same one, so only the status-change lines are looked at. */
  const spyLogs = () => {
    const logger = (ctx.app.get<HealthChecker>(HEALTH_CHECKER, { strict: false }) as any).logger
    const spy = (level: 'error' | 'warn' | 'info') =>
      jest.spyOn(logger, level).mockImplementation((() => undefined) as any)
    return { error: spy('error'), warn: spy('warn'), info: spy('info') }
  }
  const changes = (spy: ReturnType<typeof jest.spyOn>) =>
    (spy.mock.calls as any[][]).filter(([, meta]) => meta?.event === 'health.status.changed')

  describe('GET /health/live', () => {
    it('answers 200 for anyone with the uptime and nothing else', async () => {
      const res = await anonymous.get('/health/live')

      expectOk(res, 200, 'HEALTH_LIVE')
      expect(res.json().data).toEqual({ status: 'ok', uptimeSeconds: expect.any(Number) })
      expect(res.json().data.uptimeSeconds).toBeGreaterThanOrEqual(0)
    })

    it('is never cached', async () => {
      const res = await anonymous.get('/health/live')

      expect(res.headers['cache-control']).toBe('no-store')
    })

    it('touches no dependency, so a dead database never gets the container restarted', async () => {
      const database = health.stub('database', DOWN)
      await fetchReport(admin)
      database.mockClear()
      const others = health.probes.map((p) => jest.spyOn(p, 'check'))

      const res = await anonymous.get('/health/live')

      expectOk(res, 200, 'HEALTH_LIVE')
      expect(database).not.toHaveBeenCalled()
      for (const spy of others) expect(spy).not.toHaveBeenCalled()
    })
  })

  describe('GET /health/ready', () => {
    it('answers 200 for anyone and shows only the status', async () => {
      const res = await anonymous.get('/health/ready')

      expectOk(res, 200, 'HEALTH_READY')
      expect(res.json().data).toEqual({ status: 'ok' })
      expect(res.headers['cache-control']).toBe('no-store')
    })

    it('answers 503 when the database is down, and says nothing about why', async () => {
      health.stub('database', DOWN)
      await fetchReport(admin)

      const res = await anonymous.get('/health/ready')

      expect(res.statusCode).toBe(503)
      expect(res.json().code).toBe('HEALTH_NOT_READY')
      expect(res.json().data).toEqual({ status: 'down' })
      expect(res.headers['cache-control']).toBe('no-store')
      expect(JSON.stringify(res.json())).not.toMatch(/database|redis|tipax|zibal|arvan|stubbed/i)
    })

    it('is ready again as soon as the database recovers', async () => {
      health.stub('database', DOWN)
      await fetchReport(admin)
      expect((await anonymous.get('/health/ready')).statusCode).toBe(503)

      jest.restoreAllMocks()
      await fetchReport(admin)

      expectOk(await anonymous.get('/health/ready'), 200, 'HEALTH_READY')
    })

    it.each(PROBE_NAMES.filter((name) => name !== 'database'))(
      'stays ready when %s is down: the shop works in a reduced way',
      async (name) => {
        health.stub(name, DOWN)
        await fetchReport(admin)

        const res = await anonymous.get('/health/ready')

        expectOk(res, 200, 'HEALTH_READY')
        expect(res.json().data).toEqual({ status: 'ok' })
      },
    )

    it('stays ready when the database is only slow (degraded)', async () => {
      health.stub('database', { status: 'degraded', message: 'slow: 1500 ms' })
      await fetchReport(admin)

      expectOk(await anonymous.get('/health/ready'), 200, 'HEALTH_READY')
    })

    it('answers from the short cache and asks the database again after 5 seconds', async () => {
      const database = jest.spyOn(health.probe('database'), 'check')

      for (let i = 0; i < 3; i++) await anonymous.get('/health/ready')
      expect(database).not.toHaveBeenCalled() // the answer from the last refresh is still fresh

      let res: any
      health.stub('database', DOWN)
      await withNowPlus(6_000, async () => {
        res = await anonymous.get('/health/ready')
      })

      expect(res.statusCode).toBe(503)
    })
  })

  describe('GET /admin/health: access and shape', () => {
    it('is admin only', async () => {
      const shopper = (await createUserSession(ctx)).api

      expect([401, 403]).toContain((await anonymous.get(REPORT_URL)).statusCode)
      expect((await shopper.get(REPORT_URL)).statusCode).toBe(403)
      expectOk(await admin.get(REPORT_URL), 200, 'HEALTH_REPORT')
    })

    it('needs no CSRF header, because it only reads', async () => {
      const res = await apiWithoutCsrf(ctx.app, adminSession.session).get(REPORT_URL)

      expectOk(res, 200, 'HEALTH_REPORT')
    })

    it('lists every probe in a fixed order', async () => {
      const { data } = await fetchReport(admin)

      expect(data.checks.map((c: any) => c.name)).toEqual(PROBE_NAMES)
    })

    it('marks only the database as critical', async () => {
      const { data } = await fetchReport(admin)

      expect(data.checks.filter((c: any) => c.critical).map((c: any) => c.name)).toEqual([
        'database',
      ])
    })

    it('puts each probe in its group', async () => {
      const { data } = await fetchReport(admin)

      expect(Object.fromEntries(data.checks.map((c: any) => [c.name, c.group]))).toEqual({
        database: 'infrastructure',
        redis: 'infrastructure',
        'object-storage': 'infrastructure',
        process: 'infrastructure',
        'shipping-carriers': 'external',
        zibal: 'external',
        'circuit-breakers': 'application',
        'accounting-agent': 'external',
      })
    })

    it('describes every check with the same fields', async () => {
      const { data } = await fetchReport(admin)

      for (const c of data.checks) {
        expect(Object.keys(c).sort()).toEqual([
          'checkedAt',
          'critical',
          'details',
          'group',
          'latencyMs',
          'message',
          'name',
          'status',
          'statusSince',
        ])
        expect(['up', 'degraded', 'down', 'skipped']).toContain(c.status)
        expect(c.latencyMs).toBeGreaterThanOrEqual(0)
        expect(new Date(c.checkedAt).toISOString()).toBe(c.checkedAt)
        expect(new Date(c.statusSince).toISOString()).toBe(c.statusSince)
      }
      expect(new Date(data.checkedAt).toISOString()).toBe(data.checkedAt)
    })

    it('reports a healthy database without message or details', async () => {
      const { check } = await fetchReport(admin)

      expect(check('database')).toMatchObject({
        status: 'up',
        critical: true,
        message: null,
        details: null,
      })
    })

    it('counts the statuses in the summary', async () => {
      const { data } = await fetchReport(admin)

      const counts = { up: 0, degraded: 0, down: 0, skipped: 0 }
      for (const c of data.checks) counts[c.status as keyof typeof counts] += 1
      expect(data.summary).toEqual(counts)
      expect(Object.values(data.summary).reduce((a: any, b: any) => a + b, 0)).toBe(
        PROBE_NAMES.length,
      )
    })

    it('shows no secrets', async () => {
      const { res } = await fetchReport(admin)

      expect(JSON.stringify(res.json())).not.toMatch(/password|secret|api.?key|token/i)
    })
  })

  describe('the overall status', () => {
    it('is ok when nothing is wrong', async () => {
      const data = await overall()

      expect(data.status).toBe('ok')
      expect(data.summary).toEqual({ up: PROBE_NAMES.length, degraded: 0, down: 0, skipped: 0 })
    })

    it('ignores skipped probes', async () => {
      const data = await overall({
        redis: { status: 'skipped', message: 'the cache is turned off' },
      })

      expect(data.status).toBe('ok')
      expect(data.summary).toMatchObject({ up: PROBE_NAMES.length - 1, skipped: 1 })
    })

    it.each(PROBE_NAMES.filter((name) => name !== 'database'))(
      'is degraded, not down, when %s is down',
      async (name) => {
        const data = await overall({ [name]: DOWN })

        expect(data.status).toBe('degraded')
        expect(data.summary.down).toBe(1)
      },
    )

    it('is degraded when a non-critical probe is degraded', async () => {
      const data = await overall({
        zibal: { status: 'degraded', message: 'answers with HTTP 503' },
      })

      expect(data.status).toBe('degraded')
    })

    it('is down when the critical probe is down', async () => {
      const data = await overall({ database: DOWN })

      expect(data.status).toBe('down')
    })

    it('is only degraded when the critical probe is slow', async () => {
      const data = await overall({ database: { status: 'degraded', message: 'slow: 1500 ms' } })

      expect(data.status).toBe('degraded')
    })

    it('is down when the critical probe is down, whatever the others say', async () => {
      const data = await overall({ database: DOWN, redis: { status: 'degraded' }, zibal: DOWN })

      expect(data.status).toBe('down')
    })

    it('still answers the admin report with 200 when the status is down', async () => {
      health.stubAll({ status: 'up' })
      health.stub('database', DOWN)

      const res = await admin.get(`${REPORT_URL}?refresh=true`)

      expectOk(res, 200, 'HEALTH_REPORT')
      expect(res.json().data.status).toBe('down')
    })
  })

  describe('how a probe can fail', () => {
    it('reports a probe that throws as down, with a short message and no stack', async () => {
      jest.spyOn(health.probe('redis'), 'check').mockRejectedValue(new Error('connection refused'))

      const { check } = await fetchReport(admin)

      expect(check('redis')).toMatchObject({
        status: 'down',
        message: 'Error: connection refused',
        details: null,
      })
      expect(JSON.stringify(check('redis'))).not.toContain('    at ')
    })

    it('cuts a hung probe at its timeout without holding up the others', async () => {
      jest
        .spyOn(health.probe('redis'), 'check')
        .mockImplementation(() => new Promise(() => undefined))
      const startedAt = Date.now()

      const { check } = await fetchReport(admin)

      expect(Date.now() - startedAt).toBeLessThan(10_000)
      expect(check('redis').status).toBe('down')
      expect(check('redis').message).toMatch(/no answer within 3000 ms/)
      expect(check('database').status).toBe('up')
    }, 20_000)

    it('turns an answer slower than the limit into degraded', async () => {
      jest
        .spyOn(health.probe('database'), 'check')
        .mockImplementation(
          () => new Promise((resolve) => setTimeout(() => resolve({ status: 'up' }), 1_100)),
        )

      const { check } = await fetchReport(admin)

      expect(check('database').status).toBe('degraded')
      expect(check('database').message).toMatch(/^slow: \d+ ms$/)
      expect(check('database').latencyMs).toBeGreaterThanOrEqual(1_000)
    })

    it('passes the message and details of a probe through', async () => {
      health.stub('redis', { status: 'degraded', message: 'only a hint', details: { attempts: 2 } })

      const { check } = await fetchReport(admin)

      expect(check('redis')).toMatchObject({
        status: 'degraded',
        message: 'only a hint',
        details: { attempts: 2 },
      })
    })
  })

  describe('caching and shared checks', () => {
    it('reuses the last answer until it is refreshed', async () => {
      const database = jest.spyOn(health.probe('database'), 'check')
      const first = await fetchReport(admin) // refresh=true
      await sleep(5)

      const cached = await fetchReport(admin, false)
      expect(database).toHaveBeenCalledTimes(1)
      expect(cached.check('database').checkedAt).toBe(first.check('database').checkedAt)

      const refreshed = await fetchReport(admin)
      expect(database).toHaveBeenCalledTimes(2)
      expect(refreshed.check('database').checkedAt).not.toBe(first.check('database').checkedAt)
    })

    it('asks again once the cache time has passed', async () => {
      await fetchReport(admin)
      const database = jest.spyOn(health.probe('database'), 'check')

      await withNowPlus(6_000, () => fetchReport(admin, false))

      expect(database).toHaveBeenCalledTimes(1)
    })

    it('lets two reports at the same moment share one check', async () => {
      const report = ctx.app.get<IGetHealthReport>(GET_HEALTH_REPORT, { strict: false })
      const database = jest
        .spyOn(health.probe('database'), 'check')
        .mockImplementation(
          () => new Promise((resolve) => setTimeout(() => resolve({ status: 'up' }), 300)),
        )

      const [a, b] = await Promise.all([
        report.execute({ refresh: true }),
        report.execute({ refresh: true }),
      ])

      expect(database).toHaveBeenCalledTimes(1)
      expect(a.results.find((r) => r.name === 'database')!.checkedAt).toEqual(
        b.results.find((r) => r.name === 'database')!.checkedAt,
      )
    })

    it('treats refresh=false and no refresh the same', async () => {
      expectOk(await admin.get(REPORT_URL), 200, 'HEALTH_REPORT')
      expectOk(await admin.get(`${REPORT_URL}?refresh=false`), 200, 'HEALTH_REPORT')
    })

    it('rejects a refresh value that is not true or false', async () => {
      const res = await admin.get(`${REPORT_URL}?refresh=maybe`)

      expect(res.statusCode).toBe(400)
      expect(res.json().code).toBe('VALIDATION_ERROR')
    })
  })

  describe('statusSince', () => {
    it('stays the same while the status does not change', async () => {
      const first = (await fetchReport(admin)).check('database')
      await sleep(10)

      const second = (await fetchReport(admin)).check('database')

      expect(second.statusSince).toBe(first.statusSince)
      expect(new Date(second.checkedAt).getTime()).toBeGreaterThan(
        new Date(first.checkedAt).getTime(),
      )
    })

    it('moves when the status changes, and stays at the new moment afterwards', async () => {
      const before = (await fetchReport(admin)).check('database')
      await sleep(10)

      health.stub('database', DOWN)
      const down = (await fetchReport(admin)).check('database')
      await sleep(10)
      const stillDown = (await fetchReport(admin)).check('database')

      expect(down.status).toBe('down')
      expect(new Date(down.statusSince).getTime()).toBeGreaterThan(
        new Date(before.statusSince).getTime(),
      )
      expect(stillDown.statusSince).toBe(down.statusSince)
    })
  })

  describe('logging of status changes', () => {
    it('logs a critical outage once, at error level, and not again while it lasts', async () => {
      await setStatus('database', 'up')
      const logs = spyLogs()

      health.stub('database', DOWN)
      await fetchReport(admin)
      await fetchReport(admin)

      expect(changes(logs.error)).toHaveLength(1)
      expect(changes(logs.warn)).toHaveLength(0)
      expect(logs.error).toHaveBeenCalledWith(
        'Health: database is down',
        expect.objectContaining({
          event: 'health.status.changed',
          data: expect.objectContaining({
            probe: 'database',
            from: 'up',
            to: 'down',
            critical: true,
            message: 'stubbed',
          }),
        }),
      )
    })

    it('logs the outage of a non-critical probe as a warning, never as an error', async () => {
      await setStatus('redis', 'up')
      const logs = spyLogs()

      health.stub('redis', DOWN)
      await fetchReport(admin)

      expect(changes(logs.warn)).toHaveLength(1)
      expect(changes(logs.error)).toHaveLength(0)
      expect(logs.warn).toHaveBeenCalledWith(
        'Health: redis is down',
        expect.objectContaining({
          data: expect.objectContaining({
            probe: 'redis',
            from: 'up',
            to: 'down',
            critical: false,
          }),
        }),
      )
    })

    it('logs a probe that gets worse again', async () => {
      await setStatus('zibal', 'up')
      const logs = spyLogs()

      await setStatus('zibal', 'degraded')
      await setStatus('zibal', 'down')

      expect(changes(logs.warn).map(([message]) => message)).toEqual([
        'Health: zibal is degraded',
        'Health: zibal is down',
      ])
    })

    it('logs the recovery at info level', async () => {
      await setStatus('redis', 'down')
      const logs = spyLogs()

      await setStatus('redis', 'up')

      expect(changes(logs.info)).toHaveLength(1)
      expect(logs.info).toHaveBeenCalledWith(
        'Health: redis is back',
        expect.objectContaining({
          data: expect.objectContaining({ probe: 'redis', from: 'down', to: 'up' }),
        }),
      )
      expect(changes(logs.warn)).toHaveLength(0)
    })

    it('logs nothing when the status stays the same or the probe is merely skipped', async () => {
      await setStatus('redis', 'up')
      const logs = spyLogs()

      await setStatus('redis', 'up')
      await setStatus('redis', 'skipped')

      for (const spy of [logs.error, logs.warn, logs.info]) expect(changes(spy)).toHaveLength(0)
    })
  })

  describe('the background monitor', () => {
    const job = () => ctx.app.get(HealthMonitorJob, { strict: false })
    const reportSpy = () =>
      jest.spyOn(ctx.app.get<IGetHealthReport>(GET_HEALTH_REPORT, { strict: false }), 'execute')

    it('runs a check', async () => {
      health.overrideConfig({ HEALTH_MONITOR_ENABLED: undefined })
      const report = reportSpy()

      await expect(job().run()).resolves.toBeUndefined()

      expect(report).toHaveBeenCalledTimes(1)
    })

    it('does nothing when it is switched off', async () => {
      health.overrideConfig({ HEALTH_MONITOR_ENABLED: 'false' })
      const report = reportSpy()

      await expect(job().run()).resolves.toBeUndefined()

      expect(report).not.toHaveBeenCalled()
    })

    it('never throws, not even when the report fails', async () => {
      health.overrideConfig({ HEALTH_MONITOR_ENABLED: undefined })
      reportSpy().mockRejectedValue(new Error('boom'))

      await expect(job().run()).resolves.toBeUndefined()
    })

    it('notices a change on its own when nobody opens the report', async () => {
      await setStatus('redis', 'up')
      health.overrideConfig({ HEALTH_MONITOR_ENABLED: undefined })
      const logs = spyLogs()
      health.stub('redis', DOWN)

      await withNowPlus(20_000, () => job().run()) // past the 15 s cache of the redis probe

      expect(changes(logs.warn).map(([message]) => message)).toEqual(['Health: redis is down'])
    })
  })
})
