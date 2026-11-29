import { randomUUID } from 'node:crypto'

import { normalizePersianLetters } from '@common/util'

import { InvalidSettingError } from '../errors'
import {
    HERO_MAX_SLIDES, HERO_MIN_SLIDES, HeroSetting, HeroSlide, SettingValues, StoredSetting,
} from '../value-objects'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX = { fileKey: 255, title: 100, subtitle: 200, altText: 200, ctaLabel: 40, ctaHref: 500 }

export interface HeroSlideInput {
    id?: string
    imageKey: string
    altText?: string | null
    title: string
    subtitle?: string | null
    ctaLabel?: string | null
    ctaHref?: string | null
}

const text = (value: string | null | undefined, max: number, reason: string, index: number): string | null => {
    const cleaned = normalizePersianLetters((value ?? '').trim())
    if (cleaned.length === 0) return null
    if (cleaned.length > max) throw new InvalidSettingError(reason, index)
    return cleaned
}

const isSafeHref = (href: string): boolean =>
    (href.startsWith('/') && !href.startsWith('//')) || /^https?:\/\/\S+$/i.test(href)

export function buildHero(inputs: readonly HeroSlideInput[]): HeroSetting {
    if (inputs.length < HERO_MIN_SLIDES || inputs.length > HERO_MAX_SLIDES) {
        throw new InvalidSettingError('slides')
    }

    const seen = new Set<string>()

    const slides = inputs.map((input, index): HeroSlide => {
        const id = input.id ?? randomUUID()
        if (!UUID.test(id) || seen.has(id)) throw new InvalidSettingError('id', index)
        seen.add(id)

        const imageKey = (input.imageKey ?? '').trim()
        if (imageKey.length < 1 || imageKey.length > MAX.fileKey) throw new InvalidSettingError('imageKey', index)

        const title = text(input.title, MAX.title, 'title', index)
        if (!title) throw new InvalidSettingError('title', index)

        const ctaLabel = text(input.ctaLabel, MAX.ctaLabel, 'ctaLabel', index)
        const ctaHref = (input.ctaHref ?? '').trim() || null
        if (ctaHref !== null && (ctaHref.length > MAX.ctaHref || !isSafeHref(ctaHref))) {
            throw new InvalidSettingError('ctaHref', index)
        }

        if ((ctaLabel === null) !== (ctaHref === null)) throw new InvalidSettingError('cta', index)

        return {
            id,
            imageKey,
            altText: text(input.altText, MAX.altText, 'altText', index),
            title,
            subtitle: text(input.subtitle, MAX.subtitle, 'subtitle', index),
            ctaLabel,
            ctaHref,
        }
    })

    return { slides }
}

export const heroImageKeys = (hero: HeroSetting): Set<string> => new Set(hero.slides.map((s) => s.imageKey))

export function parseHero(raw: unknown): HeroSetting {
    const value = (typeof raw === 'object' && raw !== null ? raw : {}) as { slides?: unknown }
    if (!Array.isArray(value.slides)) return { slides: [] }

    const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null)

    const slides = value.slides.flatMap((item): HeroSlide[] => {
        const s = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>
        const id = str(s.id)
        const imageKey = str(s.imageKey)
        const title = str(s.title)
        if (!id || !imageKey || !title) return []

        return [
            {
                id,
                imageKey,
                altText: str(s.altText),
                title,
                subtitle: str(s.subtitle),
                ctaLabel: str(s.ctaLabel),
                ctaHref: str(s.ctaHref),
            },
        ]
    })
    return { slides }
}

export function resolveSettings(stored: readonly StoredSetting[]): SettingValues {
    const byKey = new Map(stored.map((s) => [s.key, s.value]))
    return {
        hero: (byKey.get('hero') as HeroSetting | undefined) ?? { slides: [] },
    }
}