import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common'
import postgres from 'postgres'
import { PGlite } from '@electric-sql/pglite'

import { APP_LOGGER_SERVICE, DATABASE_CLIENT } from '@common/di'
import { ILogger } from '@common/logger'

type DatabaseClient = postgres.Sql | PGlite

@Injectable()
export class DatabaseShutdownService implements OnApplicationShutdown {
  private closePromise: Promise<void> | null = null

  constructor(
    @Inject(DATABASE_CLIENT)
    private readonly client: DatabaseClient,
    @Inject(APP_LOGGER_SERVICE)
    private readonly logger: ILogger,
  ) {}

  async onApplicationShutdown(signal?: string): Promise<void> {
    await this.close(signal ?? 'application_shutdown')
  }

  close(reason: string): Promise<void> {
    if (this.closePromise) return this.closePromise

    this.closePromise = this.closeClient(reason)

    return this.closePromise
  }

  private async closeClient(reason: string): Promise<void> {
    try {
      if (this.client instanceof PGlite) {
        await this.client.close()
      } else {
        await this.client.end()
      }

      this.logger.info('Database connection closed successfully', {
        module: 'DatabaseShutdownService',
        event: 'db.disconnect',
        operation: 'shutdown',
        data: { reason },
      })
    } catch (error) {
      this.logger.error('Failed to close database connection', {
        module: 'DatabaseShutdownService',
        event: 'db.disconnect',
        operation: 'shutdown',
        err: error,
        data: { reason },
      })
    }
  }
}
