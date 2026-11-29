import {
    DEFAULT_SETTINGS, HeroSetting, heroImageKeys, ISettingRepository,
} from '@api/settings/domain'
import { ILogger } from '@common/logger'
import { IFileStorage } from '@common/storage'

import { discardFile } from '../helpers'
import { IResetHero } from '../interfaces'

export default class ResetHeroUseCase implements IResetHero {
    constructor(
        private readonly settings: ISettingRepository,
        private readonly storage: IFileStorage,
        private readonly logger: ILogger,
    ) {}

    async execute(actorId: string): Promise<HeroSetting> {
        const stored = await this.settings.find('hero')
        const current = (stored?.value as HeroSetting | undefined) ?? DEFAULT_SETTINGS.hero

        const next: HeroSetting = { slides: [] }
        await this.settings.save({ key: 'hero', value: next, updatedAt: new Date(), updatedBy: actorId })

        for (const key of heroImageKeys(current)) {
            await discardFile(this.storage, this.logger, key, 'ResetHeroUseCase')
        }

        void this.logger.info('Hero reset to the default', {
            module: 'ResetHeroUseCase',
            operation: 'execute',
            event: 'settings.hero.reset',
            userId: actorId,
        })
        return next
    }
}