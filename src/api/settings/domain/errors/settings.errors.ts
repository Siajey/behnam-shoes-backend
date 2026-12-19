import { ValidationError } from '@common/errors'

export class InvalidSettingError extends ValidationError {
  constructor(reason: string, slideIndex?: number) {
    super({
      message: 'errors.settings.invalid',
      code: 'SETTING_INVALID',
      details: { reason, slideIndex },
    })
  }
}
