import {Test, TestingModule} from '@nestjs/testing'
import {FastifyAdapter, NestFastifyApplication,} from '@nestjs/platform-fastify'
import fastifySecureSession from '@fastify/secure-session'
import multipart from '@fastify/multipart'

import {ApiResponseInterceptor} from '@common/api'
import {GlobalExceptionFilter} from '@common/errors'
import {applyCors, applyHelmet,} from '@common/security'
import {IUserRepository} from '@api/users/domain'
import {UserRepository} from '@api/users/infrastructure'
import {
    BLOG_CONTENT_RENDERER,
    CACHE_SERVICE,
    CIRCUIT_BREAKER_FACTORY,
    CONFIG_PROVIDER,
    FILE_STORAGE,
    PAYMENT_GATEWAYS,
    S3_CLIENT,
    SHIPPING_CARRIERS,
    SHIPPING_QUOTE_CACHE,
    USER_REPOSITORY
} from '@common/di'
import {NestConfigProvider} from '@common/configuration'
import {IranPostCarrier, RateTableCarrier, TipaxCarrier} from "@api/shipping/infrastructure";

import {AppModule} from "../../../src/app.module";
import {FAKE_CDN, fakeFileStorage} from "../util/fake-file-storage";
import {fakePaymentGateway} from "../util/fake-payment-gateway";
import {fakeShippingCarrier, fakeTipax} from "../util/fake-shipping-carrier";
import {NoopCache} from "@common/cache";
import {PassThroughCircuitBreakerFactory} from "@common/resilience";
import {MarkdownItContentRenderer} from "@api/blog/infrastructure";

export type TestContext = {
    app: NestFastifyApplication
    userRepository: IUserRepository
}

let instance: TestContext | null = null

export const testContextE2e = async (): Promise<TestContext> => {
    if (instance) return instance

    const moduleRef: TestingModule = await Test.createTestingModule({
        imports: [AppModule],
    })
        .overrideProvider(S3_CLIENT).useValue({})
        .overrideProvider(FILE_STORAGE).useValue(fakeFileStorage)
        .overrideProvider(PAYMENT_GATEWAYS).useValue([fakePaymentGateway])
        .overrideProvider(TipaxCarrier).useValue(fakeTipax)
        .overrideProvider(SHIPPING_CARRIERS)
        .useFactory({
            inject: [RateTableCarrier, TipaxCarrier, IranPostCarrier],
            factory: (rateTable: RateTableCarrier, tipax: TipaxCarrier, iranPost: IranPostCarrier) => [rateTable, tipax, iranPost, fakeShippingCarrier],
        })
        .overrideProvider(SHIPPING_QUOTE_CACHE)
        .useValue({getOrLoad: (_key: string, loader: () => Promise<unknown>) => loader()})
        .overrideProvider(CACHE_SERVICE).useClass(NoopCache)
        .overrideProvider(CIRCUIT_BREAKER_FACTORY).useClass(PassThroughCircuitBreakerFactory)
        .overrideProvider(BLOG_CONTENT_RENDERER).useValue(new MarkdownItContentRenderer(FAKE_CDN))
        .compile()


    const app = moduleRef.createNestApplication<NestFastifyApplication>(
        new FastifyAdapter(),
    )
    const configService = app.get<NestConfigProvider>(CONFIG_PROVIDER)
    await app.register(fastifySecureSession, {
        secret: configService.get('SESSION_SECRET_CURRENT'),
        salt: configService.get('SESSION_SALT'),
        expiry: 1, // We want to expire this because we have our session implementation
        cookie: {
            path: '/',
            httpOnly: true,
            maxAge: 1000 * 60 * 15,
            secure: configService.get('NODE_ENV') === 'production',
        },
    })
    await applyHelmet(app, configService.get('NODE_ENV'))
    await applyCors(app, configService)
    await app.register(multipart)
    app.useGlobalFilters(app.get(GlobalExceptionFilter))
    app.useGlobalInterceptors(app.get(ApiResponseInterceptor))

    await app.init()
    await app.getHttpAdapter().getInstance().ready()
    instance = {app, userRepository: app.get<UserRepository>(USER_REPOSITORY)}
    return instance
}
export const destroyTestContext = async () => {
    await instance?.app.close()
    instance = null
}
