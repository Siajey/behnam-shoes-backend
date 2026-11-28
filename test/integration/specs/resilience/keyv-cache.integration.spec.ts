import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import Keyv from 'keyv'

import { ILogger } from '@common/logger'
import { OpossumCircuitBreakerFactory } from '@common/resilience'
import { KeyvCache } from '@common/cache/keyv-cache'

describe('KeyvCache + circuit breaker', () => {
    const logger = {
        warn: jest.fn(),
        info: jest.fn(),
        error: jest.fn(),
    } as unknown as ILogger

    let factory: OpossumCircuitBreakerFactory
    let breaker: ReturnType<OpossumCircuitBreakerFactory['create']>
    type AsyncMock = jest.Mock<(...args: any[]) => Promise<unknown>>

    let keyv: {
        get: AsyncMock
        set: AsyncMock
        delete: AsyncMock
    }
    let cache: KeyvCache

    beforeEach(() => {
        jest.restoreAllMocks()
        factory = new OpossumCircuitBreakerFactory(logger)
        breaker = factory.create({
            name: 'redis-cache',
            volumeThreshold: 5,
            rollingWindowMs: 10_000,
            resetTimeoutMs: 15_000,
        })
        keyv = {
            get: jest.fn<(...args: any[]) => Promise<unknown>>(),
            set: jest.fn<(...args: any[]) => Promise<unknown>>(),
            delete: jest.fn<(...args: any[]) => Promise<unknown>>(),
        }
        cache = new KeyvCache(keyv as unknown as Keyv, breaker, logger)
    })

    afterEach(() => factory.onModuleDestroy())

    it('opens after five Redis failures and fails open as a cache miss', async () => {
        keyv.get.mockRejectedValue(new Error('Redis unavailable'))

        for (let i = 0; i < 5; i++) {
            await expect(cache.get(`key:${i}`)).resolves.toBeUndefined()
        }

        expect(keyv.get).toHaveBeenCalledTimes(5)
        await expect(cache.get('key:after-open')).resolves.toBeUndefined()
        expect(keyv.get).toHaveBeenCalledTimes(5)
        expect(breaker.state()).toBe('open')
    })

    it('fails open for set and delete failures without leaking Redis errors to callers', async () => {
        keyv.set.mockRejectedValue(new Error('Redis write failed'))
        keyv.delete.mockRejectedValue(new Error('Redis delete failed'))

        await expect(cache.set('key', 'value', 60)).resolves.toBeUndefined()
        await expect(cache.delete('key')).resolves.toBeUndefined()

        expect(keyv.set).toHaveBeenCalledTimes(1)
        expect(keyv.delete).toHaveBeenCalledTimes(1)
    })

    it('does not include the remember loader/database failure in the Redis breaker', async () => {
        keyv.get.mockResolvedValue(undefined)
        const loader = jest.fn<() => Promise<string>>().mockRejectedValue(new Error('database unavailable'))

        for (let i = 0; i < 7; i++) {
            await expect(cache.remember(`db-error:${i}`, 30, loader)).rejects.toThrow('database unavailable')
        }

        expect(loader).toHaveBeenCalledTimes(7)
        expect(keyv.get).toHaveBeenCalledTimes(7)
        expect(breaker.state()).toBe('closed')
    })

    it('coalesces concurrent remember loaders within this cache instance', async () => {
        keyv.get.mockResolvedValue(undefined)
        keyv.set.mockResolvedValue(true)

        let resolveLoader!: (value: string) => void
        let markLoaderStarted!: () => void

        const loaderStarted = new Promise<void>((resolve) => {
            markLoaderStarted = resolve
        })

        const loader = jest.fn(
            () =>
                new Promise<string>((resolve) => {
                    resolveLoader = resolve
                    markLoaderStarted()
                }),
        )

        const first = cache.remember('same-key', 30, loader)
        const second = cache.remember('same-key', 30, loader)

        await loaderStarted
        resolveLoader('loaded')

        await expect(Promise.all([first, second])).resolves.toEqual([
            'loaded',
            'loaded',
        ])
        expect(loader).toHaveBeenCalledTimes(1)
    })})
