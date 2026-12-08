import {randomUUID} from 'node:crypto'

import {JobStatus} from '../value-objects'

export interface JobProps {
    id: string
    type: string
    dedupeKey: string | null
    status: JobStatus
    payload: unknown
    orderId: string | null
    attempts: number
    maxAttempts: number
    nextAttemptAt: Date
    claimedBy: string | null
    claimedUntil: Date | null
    lastError: string | null
    result: unknown
    createdAt: Date
    updatedAt: Date
    completedAt: Date | null
}

export class AccountingJob {
    private constructor(private props: JobProps) {
    }

    get id() {
        return this.props.id
    }

    get type() {
        return this.props.type
    }

    get status() {
        return this.props.status
    }

    get payload() {
        return this.props.payload
    }

    get attempts() {
        return this.props.attempts
    }

    get maxAttempts() {
        return this.props.maxAttempts
    }

    get claimedBy() {
        return this.props.claimedBy
    }

    get orderId() {
        return this.props.orderId
    }


    static enqueue(
        input: { type: string; payload: unknown; dedupeKey?: string; orderId?: string; maxAttempts?: number },
        now: Date = new Date(),
    ): AccountingJob {
        return new AccountingJob({
            id: randomUUID(), type: input.type, dedupeKey: input.dedupeKey ?? null, status: 'pending',
            payload: input.payload, orderId: input.orderId ?? null, attempts: 0, maxAttempts: input.maxAttempts ?? 8,
            nextAttemptAt: now, claimedBy: null, claimedUntil: null, lastError: null, result: null,
            createdAt: now, updatedAt: now, completedAt: null,
        })
    }

    static restore(props: JobProps): AccountingJob {
        return new AccountingJob({...props})
    }

    toProps(): JobProps {
        return {...this.props}
    }

    claim(agentId: string, now: Date, leaseMs: number): void {
        Object.assign(this.props, {
            status: 'claimed', claimedBy: agentId, claimedUntil: new Date(now.getTime() + leaseMs),
            attempts: this.props.attempts + 1, updatedAt: now,
        })
    }

    complete(result: unknown, now: Date): void {
        Object.assign(this.props, {
            status: 'completed',
            result: result ?? null,
            lastError: null,
            claimedUntil: null,
            completedAt: now,
            updatedAt: now,
        })
    }

    fail(error: { code: string; message: string }, retryable: boolean, now: Date): void {
        const p = this.props
        p.lastError = `${error.code}: ${error.message}`.slice(0, 500)
        p.claimedUntil = null
        p.updatedAt = now

        if (retryable && p.attempts < p.maxAttempts) {
            p.status = 'pending'
            p.nextAttemptAt = new Date(now.getTime() + Math.min(2 ** p.attempts, 60) * 60_000)
        } else {
            p.status = 'needs_attention'
        }
    }

    giveUp(reason: string, now: Date): void {
        Object.assign(this.props, {status: 'needs_attention', lastError: reason, claimedUntil: null, updatedAt: now})
    }

    retry(now: Date): void {
        Object.assign(this.props, {status: 'pending', attempts: 0, nextAttemptAt: now, lastError: null, updatedAt: now})
    }

    resolveManually(note: string, now: Date): void {
        Object.assign(this.props, {
            status: 'completed',
            result: { resolvedManually: true, note: note.slice(0, 300) },
            lastError: null,
            claimedUntil: null,
            completedAt: now,
            updatedAt: now,
        })
    }

}
