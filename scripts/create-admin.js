const { drizzle: drizzlePostgres } = require('drizzle-orm/postgres-js')
const postgresModule = require('postgres')
const { eq, or } = require('drizzle-orm')
const { readFileSync } = require('fs')

const postgres = postgresModule.default ?? postgresModule

const userSchema = require('../dist/src/api/users/infrastructure/models/user.model')

const required = [
  'DB_HOST',
  'DB_PORT',
  'DB_NAME',
  'DB_APP_USERNAME',
  'POSTGRES_CA_PATH',
  'POSTGRES_APP_CERT_PATH',
  'POSTGRES_APP_KEY_PATH',
  'OWNER_PHONE_NUMBER',
  'NODE_ENV',
]

function readSecret(name) {
  try {
    return readFileSync(`/run/secrets/${process.env.APP_NAME}_${name}`, 'utf8').trim()
  } catch {
    return process.env[name]
  }
}

required.forEach((key) => {
  process.env[key] = readSecret(key) || process.env[key] || ''
})

const {
  DB_HOST,
  DB_PORT,
  DB_NAME,
  DB_APP_USERNAME,

  POSTGRES_CA_PATH,
  POSTGRES_APP_CERT_PATH,
  POSTGRES_APP_KEY_PATH,

  OWNER_PHONE_NUMBER,
  NODE_ENV,
} = process.env

const isProduction = NODE_ENV === 'production'

const sql = postgres({
  host: DB_HOST,
  port: Number(DB_PORT),
  database: DB_NAME,

  username: DB_APP_USERNAME,

  ssl: isProduction
    ? {
        ca: readFileSync(POSTGRES_CA_PATH, 'utf8'),
        cert: readFileSync(POSTGRES_APP_CERT_PATH, 'utf8'),
        key: readFileSync(POSTGRES_APP_KEY_PATH, 'utf8'),
        rejectUnauthorized: true,
      }
    : undefined,

  max: 1,
  idle_timeout: 10,
  connect_timeout: 10,
})

const db = drizzlePostgres(sql, {
  casing: 'snake_case',
})

async function ensureAdmin() {
  const existing = await db
    .select({
      id: userSchema.users.id,
      phoneNumber: userSchema.users.phoneNumber,
    })
    .from(userSchema.users)
    .where(or(eq(userSchema.users.phoneNumber, OWNER_PHONE_NUMBER)))
    .limit(1)

  if (existing.length > 0) {
    console.log(`Admin already exists: ${existing[0].phoneNumber}`)

    return
  }

  const [admin] = await db
    .insert(userSchema.users)
    .values({
      phoneNumber: OWNER_PHONE_NUMBER,
      role: 'admin',
      status: 'active',
    })
    .returning({
      id: userSchema.users.id,
      phoneNumber: userSchema.users.phoneNumber,
    })

  console.log(`Created admin successfully: ${admin.phoneNumber}`)
}

async function main() {
  try {
    console.log('Checking admin user...')

    await ensureAdmin()

    console.log('Admin initialization completed.')
  } catch (error) {
    console.error('Failed creating admin:', error)

    throw error
  } finally {
    console.log('Closing PostgreSQL connection...')

    await sql.end({
      timeout: 5,
    })

    console.log('PostgreSQL connection closed.')
  }
}

main()
  .then(() => {
    process.exitCode = 0
  })
  .catch(() => {
    process.exitCode = 1
  })
