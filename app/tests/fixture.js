import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, appendFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

if (existsSync('.env.test')) process.loadEnvFile('.env.test')
assert.equal(process.env.NODE_ENV, 'test', 'Configure .env.test first')
assert.ok(['127.0.0.1', 'localhost'].includes(process.env.DB_HOST))
assert.equal(process.env.DB_NAME, process.env.STORAGE === 's3' ? 'roomly_s3_test' : 'roomly_test')
assert.equal(process.env.DEMO, 'true')
assert.ok(process.env.STORAGE === 'local' || process.env.S3_TEST_ENDPOINT === 'http://127.0.0.1:4568')
if (process.env.STORAGE === 's3') {
  // Loopback-only identifiers understood by the S3rver test double.
  process.env.AWS_ACCESS_KEY_ID = 'S3RVER'
  process.env.AWS_SECRET_ACCESS_KEY = 'S3RVER'
}
export const { pool } = await import('../server/config.js')
export async function init() {
  execFileSync(process.execPath, ['server/setup.js'], { stdio: 'inherit' })
}
export async function instance() {
  const child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, APP_PORT: '0', PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  let url
  child.stdout.on('data', (data) => {
    const found = data.toString().match(/http:\/\/127\.0\.0\.1:\d+/)
    if (found) url = found[0]
    if (process.env.TEST_LOG_FILE) {
      for (const line of data.toString().split('\n')) {
        if (line.startsWith('{') && line.endsWith('}'))
          appendFileSync(process.env.TEST_LOG_FILE, line + '\n')
      }
    }
    if (process.env.TEST_LOG) process.stdout.write(data)
  })
  for (let i = 0; i < 120 && !url && child.exitCode === null; i++) await sleep(100)
  if (!url) {
    child.kill()
    throw Error('Test server failed to start')
  }
  return {
    url,
    stop: async () => {
      if (child.exitCode !== null || child.signalCode) return
      const closed = once(child, 'close')
      child.kill()
      await closed
    },
  }
}
