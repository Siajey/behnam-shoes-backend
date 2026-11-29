export const SETTING_KEYS = ['hero'] as const
export type SettingKey = (typeof SETTING_KEYS)[number]
export const HERO_MIN_SLIDES = 3
export const HERO_MAX_SLIDES = 10

export interface HeroSlide {
    id: string
    imageKey: string
    altText: string | null
    title: string
    subtitle: string | null
    ctaLabel: string | null
    ctaHref: string | null
}

export interface HeroSetting {
    slides: HeroSlide[]
}

export const DEFAULT_SETTINGS: SettingValues = {
    hero: { slides: [] },
}

export interface SettingValues {
  hero: HeroSetting
}

export interface StoredSetting {
  key: SettingKey
  value: SettingValues[SettingKey]
  updatedAt: Date
  updatedBy: string | null
}
