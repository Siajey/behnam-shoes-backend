import {createHash, randomBytes, timingSafeEqual} from 'node:crypto'
import {Injectable} from '@nestjs/common'

import {IAgentKeyService} from '@api/accounting/application'

@Injectable()
export class NodeAgentKeyService implements IAgentKeyService {
    generate() {
        const keyId = randomBytes(6).toString('hex')
        const secret = randomBytes(32).toString('base64url')
        return {keyId, token: `${keyId}.${secret}`, hash: this.hash(secret)}
    }

    parse(token: string): { keyId: string; secret: string } | null {
        const [keyId, secret, extra] = token.split('.')
        return keyId && secret && extra === undefined ? {keyId, secret} : null
    }

    matches(hash: string, secret: string): boolean {
        const a = Buffer.from(hash, 'hex')
        const b = Buffer.from(this.hash(secret), 'hex')
        return a.length === b.length && timingSafeEqual(a, b)
    }

    private hash(secret: string): string {
        return createHash('sha256').update(secret).digest('hex')
    }
}
