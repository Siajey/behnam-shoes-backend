import { ConfigProvider } from '@common/configuration'

import { SecretType } from './secret-type'

export const getVerificationSecrets = (config: ConfigProvider, type: SecretType): string[] => {
  const prefix = process.env.NODE_ENV === 'production' ? `${process.env.APP_NAME}_` : ''
  return [
    config.get(`${prefix}${type}_CURRENT`),
    config.getOptional(`${prefix}${type}_PREVIOUS`),
  ].filter((secret): secret is string => Boolean(secret))
}
