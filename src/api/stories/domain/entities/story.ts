import {randomUUID} from 'node:crypto'

import {isSafeHref, normalizePersianLetters} from '@common/util'
import {InvalidStoryError} from '../errors'

export const STORY_DEFAULT_HOURS = 24
export const STORY_MAX_DAYS = 30
const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000

export type StoryStatus = 'active' | 'scheduled' | 'expired' | 'hidden'

export interface StoryProps {
    id: string;
    title: string | null;
    caption: string | null;
    imageKey: string
    ctaLabel: string | null;
    ctaHref: string | null;
    startsAt: Date;
    expiresAt: Date
    isActive: boolean;
    position: number;
    createdBy: string;
    createdAt: Date;
    updatedAt: Date
}

type EditableFields = Pick<StoryProps, 'title' | 'caption' | 'ctaLabel' | 'ctaHref' | 'startsAt' | 'expiresAt' | 'isActive' | 'position'>

export interface NewStory {
    imageKey: string;
    title?: string | null;
    caption?: string | null;
    ctaLabel?: string | null;
    ctaHref?: string | null
    startsAt?: Date;
    expiresAt?: Date;
    isActive?: boolean;
    position?: number;
    createdBy: string
}

export interface StoryChanges {
    title?: string | null;
    caption?: string | null;
    ctaLabel?: string | null;
    ctaHref?: string | null
    startsAt?: Date;
    expiresAt?: Date;
    isActive?: boolean;
    position?: number
}

const text = (value: string | null | undefined, max: number, reason: string): string | null => {
    const cleaned = normalizePersianLetters((value ?? '').trim())
    if (cleaned.length === 0) return null
    if (cleaned.length > max) throw new InvalidStoryError(reason)
    return cleaned
}

export class Story {
    private constructor(private props: StoryProps) {
    }

    get id() {
        return this.props.id
    }

    get title() {
        return this.props.title
    }

    get caption() {
        return this.props.caption
    }

    get imageKey() {
        return this.props.imageKey
    }

    get ctaLabel() {
        return this.props.ctaLabel
    }

    get ctaHref() {
        return this.props.ctaHref
    }

    get startsAt() {
        return this.props.startsAt
    }

    get expiresAt() {
        return this.props.expiresAt
    }

    get isActive() {
        return this.props.isActive
    }

    get position() {
        return this.props.position
    }

    get createdBy() {
        return this.props.createdBy
    }

    get createdAt() {
        return this.props.createdAt
    }

    get updatedAt() {
        return this.props.updatedAt
    }

    static create(input: NewStory, now: Date = new Date()): Story {
        const imageKey = input.imageKey.trim()
        if (imageKey.length < 1 || imageKey.length > 255) throw new InvalidStoryError('imageKey')
        const startsAt = input.startsAt ?? now
        const fields = Story.validated({
            title: input.title ?? null, caption: input.caption ?? null, ctaLabel: input.ctaLabel ?? null,
            ctaHref: input.ctaHref ?? null, startsAt,
            expiresAt: input.expiresAt ?? new Date(startsAt.getTime() + STORY_DEFAULT_HOURS * HOUR_MS),
            isActive: input.isActive ?? true, position: input.position ?? 0,
        })
        return new Story({
            id: randomUUID(),
            imageKey, ...fields,
            createdBy: input.createdBy,
            createdAt: now,
            updatedAt: now
        })
    }

    static restore(props: StoryProps): Story {
        return new Story(props)
    }

    private static validated(d: EditableFields): EditableFields {
        const ctaLabel = text(d.ctaLabel, 40, 'ctaLabel')
        const ctaHref = (d.ctaHref ?? '').trim() || null
        if (ctaHref !== null && (ctaHref.length > 500 || !isSafeHref(ctaHref))) throw new InvalidStoryError('ctaHref')
        if ((ctaLabel === null) !== (ctaHref === null)) throw new InvalidStoryError('cta')
        if (!Number.isInteger(d.position) || d.position < 0 || d.position > 9999) throw new InvalidStoryError('position')
        const length = d.expiresAt.getTime() - d.startsAt.getTime()
        if (Number.isNaN(length) || length <= 0 || length > STORY_MAX_DAYS * DAY_MS) throw new InvalidStoryError('schedule')
        return {
            title: text(d.title, 40, 'title'), caption: text(d.caption, 200, 'caption'), ctaLabel, ctaHref,
            startsAt: d.startsAt, expiresAt: d.expiresAt, isActive: d.isActive, position: d.position,
        }
    }

    edit(changes: StoryChanges, now: Date = new Date()): void {
        const defined = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)) as StoryChanges
        const next = Story.validated({
            title: this.props.title,
            caption: this.props.caption,
            ctaLabel: this.props.ctaLabel,
            ctaHref: this.props.ctaHref,
            startsAt: this.props.startsAt,
            expiresAt: this.props.expiresAt,
            isActive: this.props.isActive,
            position: this.props.position, ...defined,
        })
        Object.assign(this.props, next, {updatedAt: now})
    }

    statusAt(now: Date): StoryStatus {
        if (!this.props.isActive) return 'hidden'
        if (now < this.props.startsAt) return 'scheduled'
        if (now >= this.props.expiresAt) return 'expired'
        return 'active'
    }

    isVisibleAt(now: Date): boolean {
        return this.statusAt(now) === 'active'
    }
}
