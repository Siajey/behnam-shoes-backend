import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import { S3Client } from '@aws-sdk/client-s3'

import { ILogger } from '@common/logger'
import { FileStorageUnavailableError } from '@common/storage'
import { OpossumCircuitBreakerFactory } from '@common/resilience/opossum-circuit-breaker'
import {S3FileStorage} from "@common/files";

describe('S3FileStorage + circuit breaker', () => {
    const logger = {
        warn: jest.fn(),
        info: jest.fn(),
        error: jest.fn(),
    } as unknown as ILogger

    let factory: OpossumCircuitBreakerFactory
    let send: jest.Mock<(...args: any[]) => Promise<unknown>>
    let storage: S3FileStorage

    const createStorage = () => {
        const breaker = factory.create({
            name: 's3',
            isFailure: (error: unknown) => {
                const e = error as { name?: string; code?: string; $metadata?: { httpStatusCode?: number } }
                const status = e?.$metadata?.httpStatusCode
                if (status !== undefined) return status >= 500 || status === 429
                return ['TimeoutError', 'RequestTimeout', 'RequestTimeoutException', 'NetworkingError',
                    'ServiceUnavailable', 'SlowDown', 'InternalError'].includes(e?.name ?? '') ||
                    ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE'].includes(e?.code ?? '')
            },
            volumeThreshold: 5,
            rollingWindowMs: 30_000,
            resetTimeoutMs: 30_000,
        })
        storage = new S3FileStorage(
            { send } as unknown as S3Client,
            { bucket: 'test-bucket', publicBaseUrl: 'https://cdn.test', uploadUrlTtlSeconds: 300 },
            breaker,
            logger,
        )
    }

    beforeEach(() => {
        jest.restoreAllMocks()
        factory = new OpossumCircuitBreakerFactory(logger)
        send = jest.fn<(...args: any[]) => Promise<unknown>>()
        createStorage()
    })

    afterEach(() => factory.onModuleDestroy())

    it('opens after five network failures and maps the open circuit to a storage 503 error', async () => {
        send.mockRejectedValue(Object.assign(new Error('connection refused'), { code: 'ECONNREFUSED' }))

        for (let i = 0; i < 5; i++) {
            await expect(storage.head(`images/${i}.webp`)).rejects.toBeInstanceOf(FileStorageUnavailableError)
        }

        expect(send).toHaveBeenCalledTimes(5)
        await expect(storage.head('images/next.webp')).rejects.toBeInstanceOf(FileStorageUnavailableError)
        expect(send).toHaveBeenCalledTimes(5)
    })

    it('treats a missing object (404) as a normal null result', async () => {
        send.mockRejectedValue(Object.assign(new Error('not found'), {
            name: 'NotFound',
            $metadata: { httpStatusCode: 404 },
        }))

        for (let i = 0; i < 6; i++) {
            await expect(storage.head(`missing/${i}.webp`)).resolves.toBeNull()
        }

        expect(send).toHaveBeenCalledTimes(6)
        expect(factory.create({ name: 's3' }).state()).toBe('closed')
    })

    it('does not count 403 responses as an outage', async () => {
        send.mockRejectedValue(Object.assign(new Error('forbidden'), {
            name: 'Forbidden',
            $metadata: { httpStatusCode: 403 },
        }))

        for (let i = 0; i < 6; i++) {
            await expect(storage.head(`private/${i}.webp`)).rejects.toThrow('forbidden')
        }

        expect(send).toHaveBeenCalledTimes(6)
        expect(factory.create({ name: 's3' }).state()).toBe('closed')
    })

    it('uses the same breaker for head and delete', async () => {
        send.mockRejectedValue(Object.assign(new Error('service unavailable'), {
            name: 'ServiceUnavailable',
            $metadata: { httpStatusCode: 503 },
        }))

        for (let i = 0; i < 4; i++) {
            await expect(storage.head(`images/${i}.webp`)).rejects.toBeInstanceOf(FileStorageUnavailableError)
        }
        await expect(storage.delete(['images/old.webp'])).rejects.toBeInstanceOf(FileStorageUnavailableError)

        expect(send).toHaveBeenCalledTimes(5)
        await expect(storage.head('images/after-open.webp')).rejects.toBeInstanceOf(FileStorageUnavailableError)
        expect(send).toHaveBeenCalledTimes(5)
    })
})
