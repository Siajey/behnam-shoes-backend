import { HeroSetting, HeroSlide, SettingValues } from '@api/settings/domain'

export type UrlOf = (fileKey: string) => string

export class SettingsPresenter {
    static toPublic(settings: SettingValues, urlOf: UrlOf) {
        return { hero: { slides: settings.hero.slides.map((s) => SettingsPresenter.slide(s, urlOf)) } }
    }

    static hero(hero: HeroSetting, urlOf: UrlOf) {
        return {
            slides: hero.slides.map((s) => ({ ...SettingsPresenter.slide(s, urlOf), imageKey: s.imageKey })),
        }
    }

    static toAdmin(settings: SettingValues, urlOf: UrlOf) {
        return { hero: SettingsPresenter.hero(settings.hero, urlOf) }
    }

    private static slide(s: HeroSlide, urlOf: UrlOf) {
        return {
            id: s.id,
            imageUrl: urlOf(s.imageKey),
            altText: s.altText,
            title: s.title,
            subtitle: s.subtitle,
            ctaLabel: s.ctaLabel,
            ctaHref: s.ctaHref,
        }
    }
}