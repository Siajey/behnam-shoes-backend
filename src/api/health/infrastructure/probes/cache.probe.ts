import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { ICache } from '@common/cache'
import { ConfigProvider } from '@common/configuration'
import { CACHE_SERVICE, CONFIG_PROVIDER } from '@common/di'

import { IHealthProbe, ProbeOutcome } from '../../application/ports'

const KEY = 'health:probe'

@Injectable()
export class CacheProbe implements IHealthProbe {
  readonly name = 'redis'
  readonly group = 'infrastructure'
  readonly critical = false
  readonly timeoutMs = 3000
  readonly cacheSeconds = 15
  readonly slowMs = 500

  constructor(
    @Inject(CACHE_SERVICE) private readonly cache: ICache,
    @Inject(CONFIG_PROVIDER) private readonly config: ConfigProvider,
  ) {}

  async check(): Promise<ProbeOutcome> {
    if (this.config.getOptional('CACHE_ENABLED') === 'false') return { status: 'skipped', message: 'the cache is turned off' }

    const token = randomUUID()
    await this.cache.set(KEY, token, 30)
    const read = await this.cache.get<string>(KEY)
    if (read !== token) return { status: 'down', message: 'the cache did not return what was stored' }

    await this.cache.delete(KEY)
    return { status: 'up' }
  }
}
