import {
    CREATE_SETTINGS_IMAGE_UPLOAD,
    createProvider,
    FILE_STORAGE,
    GET_SETTINGS,
    RESET_HERO,
    SETTING_REPOSITORY,
    UPDATE_HERO,
} from '@common/di'

import {
    CreateSettingsImageUploadUseCase,
    GetSettingsUseCase,
    ResetHeroUseCase,
    UpdateHeroUseCase,
} from '@api/settings/application'

export const SettingsUseCaseProviders = [
    createProvider<GetSettingsUseCase>(GET_SETTINGS, GetSettingsUseCase, [SETTING_REPOSITORY]),
    createProvider<UpdateHeroUseCase>(UPDATE_HERO, UpdateHeroUseCase, [SETTING_REPOSITORY, FILE_STORAGE]),
    createProvider<ResetHeroUseCase>(RESET_HERO, ResetHeroUseCase, [
        SETTING_REPOSITORY, FILE_STORAGE,
    ]),
    createProvider<CreateSettingsImageUploadUseCase>(
        CREATE_SETTINGS_IMAGE_UPLOAD, CreateSettingsImageUploadUseCase, [FILE_STORAGE],
    ),
]
