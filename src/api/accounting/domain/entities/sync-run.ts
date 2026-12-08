import {randomUUID} from 'node:crypto'

import {SyncStatus, SyncTrigger} from '../value-objects'

export interface SyncProps {
    id: string
    agentId: string
    provider: string
    trigger: SyncTrigger
    status: SyncStatus
    startedAt: Date
    lastBatchAt: Date | null
    finishedAt: Date | null
    itemsReceived: number
    created: number
    updated: number
    unchanged: number
    overridden: number
    rejected: number
    deactivated: number
    changesStored: number
    changesTruncated: boolean
    error: string | null
}

export interface SyncCounts {
    received: number
    created: number
    updated: number
    unchanged: number
    overridden: number
    rejected: number
}

export class SyncRun {
    private constructor(private props: SyncProps) {
    }

    get id() {
        return this.props.id
    }

    get agentId() {
        return this.props.agentId
    }

    get provider() {
        return this.props.provider
    }

    get status() {
        return this.props.status
    }

    get itemsReceived() {
        return this.props.itemsReceived
    }

    get changesStored() {
        return this.props.changesStored
    }

    get finishedAt() {
        return this.props.finishedAt
    }

    static start(agentId: string, provider: string, trigger: SyncTrigger, now: Date): SyncRun {
        return new SyncRun({
            id: randomUUID(), agentId, provider, trigger, status: 'running', startedAt: now, lastBatchAt: null,
            finishedAt: null, itemsReceived: 0, created: 0, updated: 0, unchanged: 0, overridden: 0, rejected: 0,
            deactivated: 0, changesStored: 0, changesTruncated: false, error: null,
        })
    }

    static restore(props: SyncProps): SyncRun {
        return new SyncRun({...props})
    }

    toProps(): SyncProps {
        return {...this.props}
    }

    addBatch(c: SyncCounts, now: Date): void {
        const p = this.props
        p.itemsReceived += c.received
        p.created += c.created
        p.updated += c.updated
        p.unchanged += c.unchanged
        p.overridden += c.overridden
        p.rejected += c.rejected
        p.lastBatchAt = now
    }

    recordChanges(stored: number, truncated: boolean): void {
        this.props.changesStored += stored
        this.props.changesTruncated = this.props.changesTruncated || truncated
    }

    complete(deactivated: number, now: Date): void {
        Object.assign(this.props, {status: 'completed', deactivated, finishedAt: now})
    }

    fail(error: string, now: Date): void {
        Object.assign(this.props, {status: 'failed', error: error.slice(0, 500), finishedAt: now})
    }

    abandon(now: Date): void {
        Object.assign(this.props, {status: 'abandoned', error: 'no progress, given up', finishedAt: now})
    }

    isStaleAt(now: Date, ms: number): boolean {
        return now.getTime() - (this.props.lastBatchAt ?? this.props.startedAt).getTime() > ms
    }
}
