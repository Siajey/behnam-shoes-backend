import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

import { ConfigProvider } from '@common/configuration'
import { readSecret, Secrets } from '@common/security'

@Injectable()
export class NestConfigProvider implements ConfigProvider {
  private readonly cache = new Map<string, string>()
  private readonly isProduction: boolean
  private readonly appName: string

  constructor(private readonly configService: ConfigService) {
    this.isProduction = this.configService.get('NODE_ENV') === 'production'

    this.appName = this.configService.getOrThrow<string>('APP_NAME')
  }

  get(key: string): string {
    return this.resolve(key) ?? this.configService.getOrThrow<string>(key)
  }

  getOptional(key: string): string | undefined {
    return this.resolve(key) ?? this.configService.get<string>(key)
  }

  private resolve(key: string): string | undefined {
    if (!this.isProduction) {
      return undefined
    }

    const secretKey = `${this.appName}_${key}`

    if (!Secrets.has(secretKey)) {
      return undefined
    }

    const cached = this.cache.get(secretKey)

    if (cached !== undefined) {
      return cached
    }

    const value = readSecret(secretKey)

    if (value !== null) {
      this.cache.set(secretKey, value)
    }

    return value ?? undefined
  }
}
