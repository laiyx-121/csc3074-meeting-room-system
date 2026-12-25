import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { pool } from './config.js'

const derive = promisify(scrypt)
const hash = (password, salt) =>
  derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
export const digest = (value) => createHash('sha256').update(value).digest()
export async function verify(password, stored) {
  const [salt, result] = stored?.split(':') || ['missing-account', null]
  const attempt = await hash(password, salt)
  return result && timingSafeEqual(attempt, Buffer.from(result, 'hex'))
}
export async function addUser(email, name, password, role) {
  const salt = randomBytes(16).toString('hex')
  const key = (await hash(password, salt)).toString('hex')
  await pool.execute('INSERT INTO users(email,display_name,password_hash,role) VALUES(?,?,?,?)', [
    email,
    name,
    salt + ':' + key,
    role,
  ])
}
