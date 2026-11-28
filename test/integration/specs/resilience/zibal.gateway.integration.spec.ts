import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'

import { PaymentGatewayError } from '@api/payment/domain'
import { ConfigProvider } from '@common/configuration'
import { ILogger } from '@common/logger'
import { OpossumCircuitBreakerFactory } from '@common/resilience/opossum-circuit-breaker'
import { ZibalGateway } from '@api/payment/infrastructure/gateways/zibal.gateway'

describe('ZibalGateway + circuit breaker', () => {
    const logger = {
        warn: jest.fn(),
        info: jest.fn(),
        error: jest.fn(),
    } as unknown as ILogger

    let factory: OpossumCircuitBreakerFactory
    let gateway: ZibalGateway
    let fetchMock: jest.Mock<typeof fetch>

    const config = {
        get: (key: string) => key === 'ZIBAL_MERCHANT' ? 'test-merchant' : '',
        getOptional: (key: string) => key === 'ZIBAL_BASE_URL' ? 'https://zibal.test' : undefined,
    } as unknown as ConfigProvider

    const paymentRequest = {
        amount: 100_000,
        callbackUrl: 'https://shop.test/payment/callback',
        description: 'Integration test',
        paymentId: 'payment-test-1',
    }

    beforeEach(() => {
        jest.restoreAllMocks()
        factory = new OpossumCircuitBreakerFactory(logger)
        gateway = new ZibalGateway(config, factory)
        fetchMock = jest.fn<typeof fetch>()
        global.fetch = fetchMock
    })

    afterEach(() => {
        factory.onModuleDestroy()
        jest.restoreAllMocks()
    })

    it('opens after three unreachable HTTP calls and rejects the next call fast', async () => {
        fetchMock.mockRejectedValue(new TypeError('connect ECONNREFUSED'))

        for (let i = 0; i < 3; i++) {
            await expect(gateway.requestPayment(paymentRequest)).rejects.toBeInstanceOf(PaymentGatewayError)
        }

        expect(fetchMock).toHaveBeenCalledTimes(3)
        await expect(gateway.requestPayment(paymentRequest)).rejects.toMatchObject({
            details: expect.objectContaining({ code: 'circuit_open' }),
        })
        expect(fetchMock).toHaveBeenCalledTimes(3)
        expect(logger.warn).toHaveBeenCalledWith(
            'Circuit opened, calls fail fast for a while',
            expect.objectContaining({ event: 'resilience.circuit.opened' }),
        )
    })

    it('does not count HTTP 4xx responses as breaker failures', async () => {
        fetchMock.mockResolvedValue({
            ok: false,
            status: 400,
        } as Response)

        for (let i = 0; i < 4; i++) {
            await expect(gateway.requestPayment(paymentRequest)).rejects.toBeInstanceOf(PaymentGatewayError)
        }

        expect(fetchMock).toHaveBeenCalledTimes(4)
        expect(factory.create({ name: 'zibal' }).state()).toBe('closed')
    })

    it('does not count Zibal business result codes as breaker failures', async () => {
        fetchMock.mockResolvedValue({
            ok: true,
            json: async () => ({ result: 102 }),
        } as Response)

        for (let i = 0; i < 4; i++) {
            await expect(gateway.requestPayment(paymentRequest)).rejects.toBeInstanceOf(PaymentGatewayError)
        }

        expect(fetchMock).toHaveBeenCalledTimes(4)
        expect(factory.create({ name: 'zibal' }).state()).toBe('closed')
    })

    it('counts unreadable successful HTTP responses as failures', async () => {
        fetchMock.mockResolvedValue({
            ok: true,
            json: async () => {
                throw new SyntaxError('invalid JSON')
            },
        } as unknown as Response)

        for (let i = 0; i < 3; i++) {
            await expect(gateway.requestPayment(paymentRequest)).rejects.toBeInstanceOf(PaymentGatewayError)
        }

        await expect(gateway.requestPayment(paymentRequest)).rejects.toMatchObject({
            details: expect.objectContaining({ code: 'circuit_open' }),
        })
        expect(fetchMock).toHaveBeenCalledTimes(3)
    })

    it('shares one breaker between request and verify', async () => {
        fetchMock.mockRejectedValue(new TypeError('network down'))

        for (let i = 0; i < 2; i++) {
            await expect(gateway.requestPayment(paymentRequest)).rejects.toBeInstanceOf(PaymentGatewayError)
        }
        await expect(gateway.verify('12345')).rejects.toBeInstanceOf(PaymentGatewayError)

        await expect(gateway.verify('12345')).rejects.toMatchObject({
            details: expect.objectContaining({ code: 'circuit_open' }),
        })
        expect(fetchMock).toHaveBeenCalledTimes(3)
    })
})
