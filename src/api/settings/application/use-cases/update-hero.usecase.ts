import {
    buildHero, DEFAULT_SETTINGS, HeroSetting, heroImageKeys, ISettingRepository,
} from '@api/settings/domain'
import { ILogger } from '@common/logger'
import { IFileStorage } from '@common/storage'

import { SETTINGS_IMAGE_UPLOAD_POLICY } from '../constants'
import { discardFile } from '../helpers'
import { IUpdateHero, UpdateHeroCommand } from '../interfaces'

export default class UpdateHeroUseCase implements IUpdateHero {
    constructor(
        private readonly settings: ISettingRepository,
        private readonly storage: IFileStorage,
        private readonly logger: ILogger,
    ) {}

    async execute(command: UpdateHeroCommand, actorId: string): Promise<HeroSetting> {
        const stored = await this.settings.find('hero')
        const current = (stored?.value as HeroSetting | undefined) ?? DEFAULT_SETTINGS.hero

        const next = buildHero(command.slides)

        const before = heroImageKeys(current)
        const after = heroImageKeys(next)
        const added = [...after].filter((key) => !before.has(key))
        const removed = [...before].filter((key) => !after.has(key))

        await Promise.all(added.map((key) => this.storage.verifyUploaded(SETTINGS_IMAGE_UPLOAD_POLICY, key)))

        await this.settings.save({ key: 'hero', value: next, updatedAt: new Date(), updatedBy: actorId })

        for (const key of removed) {
            await discardFile(this.storage, this.logger, key, 'UpdateHeroUseCase')
        }

        void this.logger.info('Hero slides updated', {
            module: 'UpdateHeroUseCase',
            operation: 'execute',
            event: 'settings.hero.update',
            userId: actorId,
            data: { slides: next.slides.length, imagesAdded: added.length, imagesRemoved: removed.length },
        })
        return next
    }
}