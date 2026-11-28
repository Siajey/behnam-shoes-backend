import {S3Client} from '@aws-sdk/client-s3'
import {Module} from '@nestjs/common'
import {NodeHttpHandler} from '@smithy/node-http-handler'

import {ConfigProvider} from '@common/configuration'
import {APP_LOGGER_SERVICE, CIRCUIT_BREAKER_FACTORY, CONFIG_PROVIDER, FILE_STORAGE, S3_CLIENT,} from '@common/di'

import {createFileStorage, FilesStorageHealthCheck} from './infrastructure'
import {ResilienceModule} from "@common/resilience";

@Module({
    imports: [ResilienceModule],
    providers: [
        {
            provide: S3_CLIENT,
            inject: [CONFIG_PROVIDER],
            useFactory: (config: ConfigProvider) =>
                new S3Client({
                    region: 'default',
                    endpoint: config.get('S3_ENDPOINT'),
                    forcePathStyle:
                        (config.getOptional('S3_FORCE_PATH_STYLE') ?? 'true') === 'true',
                    credentials: {
                        accessKeyId: config.get('S3_ACCESS_KEY_ID'),
                        secretAccessKey: config.get('S3_SECRET_ACCESS_KEY'),
                    },
                    requestChecksumCalculation: 'WHEN_REQUIRED',
                    responseChecksumValidation: 'WHEN_REQUIRED',
                    maxAttempts: 2,
                    requestHandler: new NodeHttpHandler({connectionTimeout: 3_000, requestTimeout: 10_000}),
                }),
        },
        {
            provide: FILE_STORAGE,
            inject: [CONFIG_PROVIDER, S3_CLIENT, CIRCUIT_BREAKER_FACTORY, APP_LOGGER_SERVICE],
            useFactory: createFileStorage,
        },
        FilesStorageHealthCheck,
    ],
    exports: [FILE_STORAGE],
})
export class FilesModule {
}