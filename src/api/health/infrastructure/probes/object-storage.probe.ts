import { Inject, Injectable } from '@nestjs/common'

import { FILE_STORAGE } from '@common/di'
import { IFileStorage } from '@common/storage'

import { IHealthProbe, ProbeOutcome } from '../../application/ports'

const PROBE_KEY = 'health/probe'

@Injectable()
export class ObjectStorageProbe implements IHealthProbe {
  readonly name = 'object-storage'
  readonly group = 'infrastructure'
  readonly critical = false
  readonly timeoutMs = 8000
  readonly cacheSeconds = 30
  readonly slowMs = 3000

  constructor(@Inject(FILE_STORAGE) private readonly storage: IFileStorage) {}

  async check(): Promise<ProbeOutcome> {
    await this.storage.head(PROBE_KEY)
    return { status: 'up' }
  }
}
