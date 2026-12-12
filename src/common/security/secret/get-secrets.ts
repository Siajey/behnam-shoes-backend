import { ConfigProvider } from '@common/configuration'

import { SecretType } from './secret-type'

const APP_NAME = process.env.APP_NAME || ''
export const getVerificationSecrets = (config: ConfigProvider, type: SecretType): string[] => {
  return [
    config.get(`${APP_NAME}_${type}_CURRENT`),
    config.getOptional(`${APP_NAME}_${type}_PREVIOUS`),
  ].filter((secret): secret is string => Boolean(secret))
}
