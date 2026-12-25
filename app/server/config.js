import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import mysql from 'mysql2/promise'
import rdsTrust from 'aws-ssl-profiles'

const file = process.env.NODE_ENV === 'test' ? '.env.test' : '.env'
if (process.env.NODE_ENV !== 'production' && existsSync(file)) process.loadEnvFile(file)
const env = process.env
export const production = env.NODE_ENV === 'production'
export const behindNginx = production && env.ROOMLY_NGINX === 'true'
export const demo = !production && env.DEMO === 'true'
export const origin = env.PUBLIC_ORIGIN
export const port = Number(env.APP_PORT || env.PORT || (behindNginx ? 8000 : 3074))
export const localDir = resolve(env.LOCAL_DIR || '.local/app')
export const storage = env.STORAGE || (production ? 's3' : 'local')
export const bucket = env.S3_BUCKET_NAME || env.S3_BUCKET
export const tls =
  env.TLS_CERT && env.TLS_KEY
    ? {
        cert: readFileSync(env.TLS_CERT),
        key: readFileSync(env.TLS_KEY),
        minVersion: 'TLSv1.2',
      }
    : null
const loopback = ['localhost', '127.0.0.1', '::1'].includes(env.DB_HOST)
if (!['local', 's3'].includes(storage)) throw Error('Unsupported STORAGE')
if (storage === 's3' && !bucket) throw Error('Missing S3_BUCKET_NAME')
if (behindNginx && tls) throw Error('Nginx terminates TLS on this instance. Omit TLS_CERT and TLS_KEY.')
if (
  production &&
  ((!tls && !behindNginx) ||
    storage !== 's3' ||
    env.DEMO === 'true' ||
    (!origin && !behindNginx) ||
    (origin && (!origin.startsWith('https://') || new URL(origin).origin !== origin)) ||
    env.AWS_ACCESS_KEY_ID ||
    env.AWS_SECRET_ACCESS_KEY ||
    env.S3_TEST_ENDPOINT)
)
  throw Error('Production requires a TLS target or local Nginx, S3, instance role and demo disabled.')
if (
  !env.DB_HOST ||
  !env.DB_PASSWORD ||
  !env.DB_NAME ||
  !env.DB_USER ||
  (!production && !loopback && !env.DB_CA)
)
  throw Error('Configure DB_HOST, DB_USER, DB_PASSWORD, DB_NAME and DB_CA for remote hosts.')
export const database = {
  host: env.DB_HOST,
  port: Number(env.DB_PORT || 3306),
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  charset: 'utf8mb4',
  timezone: 'Z',
  connectTimeout: 5000,
  ...(env.DB_CA || production
    ? {
        ssl: {
          ca: env.DB_CA ? readFileSync(env.DB_CA, 'utf8') : rdsTrust.ca,
          rejectUnauthorized: true,
          verifyIdentity: true,
        },
      }
    : env.DB_PUBLIC_KEY
      ? { serverPublicKey: readFileSync(env.DB_PUBLIC_KEY, 'utf8') }
      : { allowPublicKeyRetrieval: loopback }),
}
export const pool = mysql.createPool({ ...database, connectionLimit: 8, queueLimit: 64 })
export async function transaction(work) {
  const conn = await pool.getConnection()
  try {
    // Serialize writes on the selected room while keeping other rooms independent.
    await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED')
    await conn.beginTransaction()
    const result = await work(conn)
    await conn.commit()
    return result
  } catch (e) {
    await conn.rollback()
    throw e
  } finally {
    conn.release()
  }
}
export function check(ok, status, message) {
  if (!ok) throw Object.assign(Error(message), { status, public: true })
}
