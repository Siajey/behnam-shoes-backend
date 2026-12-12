import * as path from 'node:path'
import * as fs from 'node:fs'

const APP_NAME = process.env.APP_NAME || ''
export const Secrets = new Set([
  `${APP_NAME}_DB_HOST`,
  `${APP_NAME}_DB_PORT`,
  `${APP_NAME}_DB_NAME`,
  `${APP_NAME}_POSTGRES_SUPERUSER`,
  `${APP_NAME}_POSTGRES_SUPERUSER_PASSWORD`,
  `${APP_NAME}_DB_APP_USERNAME`,
  `${APP_NAME}_DB_ADMIN_USERNAME`,
  `${APP_NAME}_DB_PASSWORD`,
  `${APP_NAME}_REDIS_URL`,
  `${APP_NAME}_JWT_SECRET_KEY`,
  `${APP_NAME}_CSRF_TOKEN_SECRET`,
  `${APP_NAME}_SESSION_SALT`,
  `${APP_NAME}_RCLONE_B2_BUCKET`,
  `${APP_NAME}_RCLONE_B2_ACCOUNT`,
  `${APP_NAME}_RCLONE_B2_KEY`,
  `${APP_NAME}_S3_ACCESS_KEY_ID`,
  `${APP_NAME}_S3_SECRET_ACCESS_KEY`,
  `${APP_NAME}_S3_ENDPOINT`,
  `${APP_NAME}_S3_BUCKET`,
  `${APP_NAME}_STORAGE_PUBLIC_BASE_URL`,
  `${APP_NAME}_POSTGRES_CA_PATH`,
  `${APP_NAME}_POSTGRES_APP_CERT_PATH`,
  `${APP_NAME}_POSTGRES_APP_KEY_PATH`,
  `${APP_NAME}_POSTGRES_ADMIN_CERT_PATH`,
  `${APP_NAME}_POSTGRES_ADMIN_KEY_PATH`,
  `${APP_NAME}_REDIS_CA_PATH`,
  `${APP_NAME}_REDIS_APP_CERT_PATH`,
  `${APP_NAME}_REDIS_APP_KEY_PATH`,
  `${APP_NAME}_REDIS_SERVER_CERT_PATH`,
  `${APP_NAME}_REDIS_SERVER_KEY_PATH`,
  `${APP_NAME}_OWNER_PHONE_NUMBER`,
])
export const readSecret = (secretName: string) => {
  const secretPath = path.join('/run/secrets', secretName)
  try {
    return fs.readFileSync(secretPath, 'utf8').trim()
  } catch {
    return process.env[secretName] || null
  }
}
