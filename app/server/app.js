import express from 'express'
import helmet from 'helmet'
import { randomBytes, randomUUID } from 'node:crypto'
import { parse, serialize } from 'cookie'
import { z } from 'zod'
import { production, origin, demo, pool, transaction, check, behindNginx } from './config.js'
import { digest, verify } from './accounts.js'
import { getImage, putImage, discardImage } from './images.js'

const name = production ? '__Host-roomly' : 'roomly'
const cookie = (token, maxAge) =>
  serialize(name, token, { httpOnly: true, secure: production, sameSite: 'lax', path: '/', maxAge })
const id = z.coerce.number().int().positive().max(4294967295)
const timestamp = z.iso.datetime().transform((value) => new Date(value))
const roomFields = z
  .object({
    name: z.string().trim().min(1).max(80),
    location: z.string().trim().min(1).max(100),
    capacity: z.number().int().min(1).max(500),
    amenities: z
      .array(z.enum(['Display', 'Video call', 'Whiteboard', 'Projector', 'Speakerphone']))
      .max(5)
      .transform((a) => [...new Set(a)]),
  })
  .strict()
const getRoom = async (conn, key, lock = false) => {
  const [[row]] = await conn.execute('SELECT * FROM rooms WHERE id=?' + (lock ? ' FOR UPDATE' : ''), [
    id.parse(key),
  ])
  check(row, 404, 'Room not found.')
  return row
}
const admin = (req, res, next) => {
  check(req.user.role === 'admin', 403, 'Administrator access required.')
  next()
}
const fields = (data) => [data.name, data.location, data.capacity, JSON.stringify(data.amenities)]
const roomView = (r) => ({
  id: r.id,
  name: r.name,
  location: r.location,
  capacity: r.capacity,
  amenities: r.amenities,
  active: !!r.active,
  image: r.image_object_key
    ? '/api/rooms/' + r.id + '/image?v=' + digest(r.image_object_key).toString('hex').slice(0, 12)
    : null,
})
const ensureVisible = (room, user) => check(room.active || user.role === 'admin', 404, 'Room not found.')

export function createApp() {
  const app = express()
  // The team stack has two trusted hops (ALB, then Nginx). Direct TLS has one.
  if (production) app.set('trust proxy', behindNginx ? 2 : 1)
  app.disable('x-powered-by')
  app.use(
    helmet({
      strictTransportSecurity: production ? undefined : false,
      contentSecurityPolicy: {
        directives: {
          'upgrade-insecure-requests': production ? [] : null,
          'img-src': ["'self'", 'blob:', 'data:'],
        },
      },
    }),
  )
  app.use((req, res, next) => {
    req.rid = randomUUID()
    res.set('X-Request-Id', req.rid)
    const start = Date.now()
    const path = req.path
    if (req.path.startsWith('/api/') || req.path === '/health')
      res.on('finish', () => {
        console.log(
          JSON.stringify({
            at: new Date(),
            event: 'request',
            id: req.rid,
            method: req.method,
            path,
            status: res.statusCode,
            ms: Date.now() - start,
            user: req.user?.id,
          }),
        )
      })
    next()
  })
  app.get('/health', async (req, res) => {
    try {
      await pool.query({ sql: 'SELECT id FROM rooms LIMIT 1', timeout: 1800 })
      res.json({ status: 'ok' })
    } catch {
      res.status(503).json({ status: 'unavailable' })
    }
  })
  const api = express.Router()
  api.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    const expected = origin || req.protocol + '://' + req.get('host')
    if (!['GET', 'HEAD'].includes(req.method)) {
      check(
        req.get('X-Roomly') === '1' &&
          (!req.get('origin') || req.get('origin') === expected) &&
          !['cross-site', 'same-site'].includes(req.get('sec-fetch-site')),
        403,
        'Please reload Roomly and try again.',
      )
    }
    const token = parse(req.headers.cookie || '')[name]
    if (token && /^[a-f0-9]{64}$/.test(token)) req.token = digest(token)
    next()
  })
  api.use(express.json({ limit: '16kb' }))
  api.post('/login', async (req, res) => {
    const { email, password } = z
      .object({
        email: z.string().trim().email().max(190).toLowerCase(),
        password: z.string().min(1).max(128),
      })
      .parse(req.body)
    const ip = digest(req.ip || 'unknown')
    await pool.execute(
      `INSERT INTO login_limits(source_hash,attempts,reset_at)
      VALUES(?,1,UTC_TIMESTAMP()+INTERVAL 10 MINUTE) ON DUPLICATE KEY UPDATE
      attempts=IF(reset_at<=UTC_TIMESTAMP(),1,attempts+1),
      reset_at=IF(reset_at<=UTC_TIMESTAMP(),UTC_TIMESTAMP()+INTERVAL 10 MINUTE,reset_at)`,
      [ip],
    )
    const [[limit]] = await pool.execute('SELECT attempts FROM login_limits WHERE source_hash=?', [ip])
    check(limit.attempts <= 30, 429, 'Too many sign-in attempts. Try again in 10 minutes.')
    const [[row]] = await pool.execute('SELECT * FROM users WHERE email=?', [email])
    check(await verify(password, row?.password_hash), 401, 'Email or password is incorrect.')
    const token = randomBytes(32).toString('hex')
    await pool.execute('DELETE FROM sessions WHERE expires_at<=UTC_TIMESTAMP() OR token_hash=?', [
      req.token || null,
    ])
    await pool.execute('DELETE FROM login_limits WHERE reset_at<=UTC_TIMESTAMP() OR source_hash=?', [ip])
    await pool.execute(
      'INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,UTC_TIMESTAMP()+INTERVAL 8 HOUR)',
      [digest(token), row.id],
    )
    res
      .set('Set-Cookie', cookie(token, 28800))
      .json({ id: row.id, name: row.display_name, email: row.email, role: row.role })
  })
  api.post('/logout', async (req, res) => {
    if (req.token) await pool.execute('DELETE FROM sessions WHERE token_hash=?', [req.token])
    res.set('Set-Cookie', cookie('', 0)).sendStatus(204)
  })
  api.use(async (req, res, next) => {
    if (req.token) {
      const [[user]] = await pool.execute(
        `SELECT u.id,u.display_name AS name,u.email,u.role
        FROM sessions s JOIN users u ON s.user_id=u.id WHERE token_hash=? AND expires_at>UTC_TIMESTAMP()`,
        [req.token],
      )
      req.user = user
    }
    if (req.path === '/session' && req.method === 'GET') return res.json({ user: req.user || null, demo })
    check(req.user, 401, 'Please sign in again.')
    next()
  })

  api.get('/rooms', async (req, res) => {
    const all = req.query.all === '1'
    if (all) check(req.user.role === 'admin', 403, 'Administrator access required.')
    const [rows] = await pool.query(
      'SELECT * FROM rooms ' + (all ? '' : 'WHERE active=1 ') + 'ORDER BY active DESC,id',
    )
    let calendar = []
    if (req.query.from || req.query.to) {
      const from = timestamp.parse(req.query.from),
        to = timestamp.parse(req.query.to)
      check(to > from && to - from <= 3 * 86400000, 400, 'Choose a date range of at most three days.')
      ;[calendar] = await pool.execute(
        `SELECT room_id, start_time AS start,end_time AS end
        FROM bookings WHERE status='confirmed' AND start_time<? AND end_time>? ORDER BY start_time`,
        [to, from],
      )
    }
    res.json(
      rows.map((r) => ({
        ...roomView(r),
        busy: calendar.filter((b) => b.room_id === r.id).map(({ start, end }) => ({ start, end })),
      })),
    )
  })
  api.get('/rooms/:id', async (req, res) => {
    const r = await getRoom(pool, req.params.id)
    ensureVisible(r, req.user)
    res.json(roomView(r))
  })
  api.post('/rooms', admin, async (req, res) => {
    const data = roomFields.parse(req.body)
    const [result] = await pool.execute(
      'INSERT INTO rooms(name,location,capacity,amenities) VALUES(?,?,?,?)',
      fields(data),
    )
    res.status(201).json(roomView(await getRoom(pool, result.insertId)))
  })
  api.put('/rooms/:id', admin, async (req, res) => {
    const data = roomFields.parse(req.body)
    const key = id.parse(req.params.id)
    await pool.execute('UPDATE rooms SET name=?,location=?,capacity=?,amenities=? WHERE id=?', [
      ...fields(data),
      key,
    ])
    res.json(roomView(await getRoom(pool, key)))
  })
  api.patch('/rooms/:id', admin, async (req, res) => {
    const { active } = z.object({ active: z.boolean() }).strict().parse(req.body)
    await transaction(async (conn) => {
      const room = await getRoom(conn, req.params.id, true)
      if (!active) {
        const [[existing]] = await conn.execute(
          `SELECT id FROM bookings WHERE room_id=? AND
          status='confirmed' AND end_time>UTC_TIMESTAMP() LIMIT 1 FOR UPDATE`,
          [room.id],
        )
        check(
          !existing,
          409,
          'This room still has active bookings. Wait until they end or ask their owners to cancel.',
        )
      }
      await conn.execute('UPDATE rooms SET active=? WHERE id=?', [active, room.id])
    })
    res.sendStatus(204)
  })
  api.put(
    '/rooms/:id/image',
    admin,
    express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }),
    async (req, res) => {
      check(Buffer.isBuffer(req.body), 415, 'Choose a JPEG, PNG or WebP image.')
      await getRoom(pool, req.params.id)
      const key = await putImage(req.body)
      let old
      try {
        old = await transaction(async (conn) => {
          const room = await getRoom(conn, req.params.id, true)
          await conn.execute('UPDATE rooms SET image_object_key=? WHERE id=?', [key, room.id])
          return room.image_object_key
        })
      } catch (e) {
        await discardImage(key)
        throw e
      }
      await discardImage(old)
      res.json(roomView(await getRoom(pool, req.params.id)))
    },
  )
  api.get('/rooms/:id/image', async (req, res) => {
    const r = await getRoom(pool, req.params.id)
    ensureVisible(r, req.user)
    check(r.image_object_key, 404, 'No photo for this room.')
    res.type('image/webp').send(await getImage(r.image_object_key))
  })
  api.get('/bookings', async (req, res) => {
    const [rows] = await pool.execute(
      `SELECT b.id,b.title,b.status,b.start_time AS start,b.end_time AS end,
      b.room_id AS roomId, r.name AS room,r.location,r.capacity,r.active,r.image_object_key
      FROM bookings b JOIN rooms r ON b.room_id=r.id WHERE b.user_id=? ORDER BY b.start_time`,
      [req.user.id],
    )
    res.json(
      rows.map(({ active, image_object_key, ...r }) => ({
        ...r,
        image: active ? roomView({ id: r.roomId, image_object_key }).image : null,
      })),
    )
  })
  api.post('/bookings', async (req, res) => {
    const { roomId, start, end, title } = z
      .object({
        roomId: id,
        start: timestamp,
        end: timestamp,
        title: z.string().trim().min(1).max(100).default('Meeting'),
      })
      .strict()
      .parse(req.body)
    check(
      start > Date.now() && start - Date.now() <= 366 * 86400000,
      422,
      'Choose a future time within the next year.',
    )
    check(
      start.getTime() % 60000 === 0 &&
        end.getTime() % 60000 === 0 &&
        end - start >= 900000 &&
        end - start <= 28800000,
      422,
      'Bookings must be 15 minutes to 8 hours, on whole minutes.',
    )
    const result = await transaction(async (conn) => {
      // All app instances lock the same room before testing half-open intervals.
      const room = await getRoom(conn, roomId, true)
      check(room.active, 409, 'This room is no longer available.')
      const [[overlap]] = await conn.execute(
        `SELECT id FROM bookings
        WHERE room_id=? AND status='confirmed' AND start_time<? AND end_time>?
        LIMIT 1 FOR UPDATE`,
        [roomId, end, start],
      )
      check(!overlap, 409, 'This time was just booked. Pick another slot.')
      const [record] = await conn.execute(
        `INSERT INTO bookings(room_id,user_id,title,start_time,end_time,created_at)
        VALUES(?,?,?,?,?,UTC_TIMESTAMP())`,
        [roomId, req.user.id, title, start, end],
      )
      return record.insertId
    })
    res.status(201).json({ id: result, roomId, title, start, end, status: 'confirmed' })
  })
  api.delete('/bookings/:id', async (req, res) => {
    const [result] = await pool.execute(
      `UPDATE bookings SET status='cancelled',cancelled_at=UTC_TIMESTAMP()
      WHERE id=? AND user_id=? AND status='confirmed' AND start_time>UTC_TIMESTAMP()`,
      [id.parse(req.params.id), req.user.id],
    )
    check(result.affectedRows === 1, 404, 'No matching upcoming booking to cancel.')
    res.sendStatus(204)
  })
  api.use((req, res) => res.status(404).json({ error: 'Unknown API route.' }))
  app.use('/api', api)
  app.use(express.static('dist'))
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err)
    let status = 500,
      message = 'Unable to complete this request. Please try again.'
    if (err.public) {
      status = err.status
      message = err.message
    } else if (err instanceof z.ZodError || err.type === 'entity.parse.failed') {
      status = 400
      message = 'Check the details and try again.'
    } else if (err.status === 413) {
      status = 413
      message = 'Upload an image no larger than 5 MB.'
    } else if (err.code === 'ER_DUP_ENTRY') {
      status = 409
      message = 'A room already has this name.'
    } else if (err.code === 'ER_LOCK_DEADLOCK' || err.code === 'ER_LOCK_WAIT_TIMEOUT') {
      status = 409
      message = 'The room is being updated. Please retry.'
    } else console.error(JSON.stringify({ event: 'failure', id: req.rid, code: err.code || err.name }))
    res.status(status).json({ error: message, requestId: req.rid })
  })
  return app
}
