import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { pool, demo, production } from './config.js'
import { addUser } from './accounts.js'
import { putImage, discardImage } from './images.js'

const rooms = [
  ['Willow', 'Level 2 · East wing', 6, 7195540, ['Display', 'Whiteboard', 'Video call']],
  ['Atlas', 'Level 4 · West wing', 10, 20390771, ['Whiteboard', 'Video call']],
  ['Summit', 'Level 5 · East wing', 12, 5387614, ['Display', 'Video call', 'Whiteboard']],
  ['Poppy', 'Level 3 · South wing', 6, 7046168, ['Whiteboard', 'Display']],
  ['Oak', 'Level 2 · West wing', 4, 32800582, ['Whiteboard']],
  ['Linen', 'Level 3 · North wing', 8, 5505925, ['Display', 'Video call']],
]
async function seedRoom([name, location, capacity, id, amenities]) {
  const [[existing]] = await pool.execute('SELECT id FROM rooms WHERE name=?', [name])
  if (existing) return
  const key = await putImage(await readFile('seed/' + id + '.jpg'))
  try {
    await pool.execute(
      'INSERT INTO rooms(name,location,capacity,image_object_key,amenities) VALUES(?,?,?,?,?)',
      [name, location, capacity, key, JSON.stringify(amenities)],
    )
  } catch (e) {
    await discardImage(key)
    throw e
  }
}
try {
  if (process.argv.includes('--user')) {
    const { ACCOUNT_EMAIL, ACCOUNT_NAME, ACCOUNT_PASSWORD, ACCOUNT_ROLE } = process.env
    await addUser(
      z.email().max(190).parse(ACCOUNT_EMAIL).toLowerCase(),
      z.string().trim().min(1).max(80).parse(ACCOUNT_NAME),
      z.string().min(12).max(128).parse(ACCOUNT_PASSWORD),
      z.enum(['employee', 'admin']).parse(ACCOUNT_ROLE),
    )
    console.log('Account created.')
  } else {
    const sql = await readFile('server/schema.sql', 'utf8')
    for (const part of sql.split(';')) if (part.trim()) await pool.query(part)
    if (demo) {
      for (const [email, name, role] of [
        ['alex@roomly.test', 'Alex Chen', 'employee'],
        ['mei@roomly.test', 'Mei Tan', 'employee'],
        ['admin@roomly.test', 'Jordan Lee', 'admin'],
      ]) {
        const [[existing]] = await pool.execute('SELECT id FROM users WHERE email=?', [email])
        if (!existing) await addUser(email, name, 'Roomly-demo-24', role)
      }
    }
    const [[row]] = await pool.query('SELECT COUNT(*) AS n FROM rooms')
    if ((demo && !row.n) || process.argv.includes('--rooms')) for (const room of rooms) await seedRoom(room)
    console.log(
      'Schema ready. ' + (production ? 'Production' : demo ? 'Local demo' : 'Custom') + ' configuration.',
    )
  }
} catch (e) {
  console.error('Initialization failed:', e.code || e.name)
  process.exitCode = 1
} finally {
  await pool.end()
}
