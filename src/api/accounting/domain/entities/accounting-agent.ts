import {randomUUID} from 'node:crypto'

import {InvalidAgentError} from '../errors'
import {AgentStatus} from '../value-objects'

export interface AgentProps {
    id: string
    name: string
    provider: string
    keyId: string
    keyHash: string
    isActive: boolean
    lastSeenAt: Date | null
    lastIp: string | null
    agentVersion: string | null
    providerReachable: boolean | null
    providerError: string | null
    offlineSince: Date | null
    syncRequestedAt: Date | null
    createdBy: string
    createdAt: Date
    updatedAt: Date
}

export interface HeartbeatInfo {
    ip: string | null
    version: string
    providerReachable: boolean
    providerError: string | null
}

export interface HeartbeatEffects {
    wasOfflineMs: number | null
    providerChanged: 'down' | 'up' | null
}

export class AccountingAgent {
    private constructor(private props: AgentProps) {
    }

    get id() {
        return this.props.id
    }

    get name() {
        return this.props.name
    }

    get provider() {
        return this.props.provider
    }

    get keyHash() {
        return this.props.keyHash
    }

    get isActive() {
        return this.props.isActive
    }

    get lastSeenAt() {
        return this.props.lastSeenAt
    }

    get syncRequestedAt() {
        return this.props.syncRequestedAt
    }

    get providerError() {
        return this.props.providerError
    }

    static register(
        input: { name: string; provider: string; createdBy: string },
        key: { keyId: string; hash: string },
        now: Date = new Date(),
    ): AccountingAgent {
        const name = input.name.trim()
        if (name.length < 1 || name.length > 60) throw new InvalidAgentError('name')
        if (!/^[a-z][a-z0-9_]{1,29}$/.test(input.provider)) throw new InvalidAgentError('provider')

        return new AccountingAgent({
            id: randomUUID(), name, provider: input.provider, keyId: key.keyId, keyHash: key.hash, isActive: true,
            lastSeenAt: null, lastIp: null, agentVersion: null, providerReachable: null, providerError: null,
            offlineSince: null, syncRequestedAt: null, createdBy: input.createdBy, createdAt: now, updatedAt: now,
        })
    }

    static restore(props: AgentProps): AccountingAgent {
        return new AccountingAgent({...props})
    }

    toProps(): AgentProps {
        return {...this.props}
    }

    statusAt(now: Date, onlineWindowMs: number): AgentStatus {
        if (!this.props.isActive) return 'revoked'
        if (!this.props.lastSeenAt) return 'never_connected'
        return now.getTime() - this.props.lastSeenAt.getTime() <= onlineWindowMs ? 'online' : 'offline'
    }

    recordHeartbeat(info: HeartbeatInfo, now: Date): HeartbeatEffects {
        const p = this.props
        const wasOfflineMs = p.offlineSince ? now.getTime() - p.offlineSince.getTime() : null
        const before = p.providerReachable

        p.lastSeenAt = now
        p.lastIp = info.ip
        p.agentVersion = info.version.slice(0, 30)
        p.providerReachable = info.providerReachable
        p.providerError = info.providerReachable ? null : (info.providerError ?? 'unreachable').slice(0, 300)
        p.offlineSince = null
        p.updatedAt = now

        const providerChanged =
            before === true && !info.providerReachable ? 'down' : before === false && info.providerReachable ? 'up' : null
        return {wasOfflineMs, providerChanged}
    }

    markOffline(now: Date): void {
        this.props.offlineSince = this.props.lastSeenAt ?? now
        this.props.updatedAt = now
    }

    requestSync(now: Date): void {
        this.props.syncRequestedAt = now
        this.props.updatedAt = now
    }

    clearSyncRequest(): void {
        this.props.syncRequestedAt = null
    }

    revoke(now: Date): void {
        this.props.isActive = false
        this.props.updatedAt = now
    }
}
