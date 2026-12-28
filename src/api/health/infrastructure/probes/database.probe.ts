import { Inject, Injectable } from '@nestjs/common'
import { sql } from 'drizzle-orm'

import { DATABASE } from '@common/di'

import { IHealthProbe, ProbeOutcome } from '../../application'

@Injectable()
export class DatabaseProbe implements IHealthProbe {
  readonly name = 'database'
  readonly group = 'infrastructure'
  readonly critical = true
  readonly timeoutMs = 3000
  readonly cacheSeconds = 5
  readonly slowMs = 1000

  constructor(
    @Inject(DATABASE)
    private readonly db: {
      execute(query: unknown): Promise<unknown>
    },
  ) {}

  async check(): Promise<ProbeOutcome> {
    await this.db.execute(sql`select 1`)
    return { status: 'up' }
  }
}
