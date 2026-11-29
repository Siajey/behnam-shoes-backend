import { UploadTarget } from '@common/storage'
import { HeroSetting, HeroSlideInput, SettingValues } from '@api/settings/domain'

export interface CreateSettingsImageUploadCommand {
  contentType: string
  sizeBytes: number
}

export interface UpdateHeroCommand {
    slides: HeroSlideInput[]
}

export interface IUpdateHero {
    execute(command: UpdateHeroCommand, actorId: string): Promise<HeroSetting>
}

export interface IResetHero {
    execute(actorId: string): Promise<HeroSetting>
}

export interface IGetSettings {
  execute(): Promise<SettingValues>
}

export interface ICreateSettingsImageUpload {
  execute(command: CreateSettingsImageUploadCommand): Promise<UploadTarget>
}
