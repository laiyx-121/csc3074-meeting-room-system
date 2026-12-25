import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pool, init, instance } from './fixture.js'

const call = (server, path, method = 'GET', cookie = '', body, headers = {}) =>
  fetch(server.url + path, {
    method,
    headers: { 'X-Roomly': '1', Cookie: cookie, 'Content-Type': 'application/json', ...headers },
    body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
  })
async function expect(request, status) {
  const response = await request
  if (response.status !== status)
    assert.fail('Expected ' + status + ' got ' + response.status + ' ' + (await response.text()))
  return response
}
async function login(server, user) {
  const response = await expect(
    call(server, '/api/login', 'POST', '', { email: user + '@roomly.test', password: 'Roomly-demo-24' }),
    200,
  )
  const cookie = response.headers.get('set-cookie')
  assert.match(cookie, /HttpOnly/)
  return cookie.split(';')[0]
}
test(
  'Roomly | two independent Node processes + MySQL + ' + process.env.STORAGE,
  { timeout: 75000 },
  async (t) => {
    t.after(() => pool.end())
    await init()
    const a = await instance()
    t.after(() => a.stop())
    const b = await instance()
    t.after(() => b.stop())
    const email = 'alex@roomly.test'
    await t.test('Health, authentication and same-origin enforcement', async () => {
      await expect(call(a, '/health'), 200)
      await expect(call(a, '/api/rooms'), 401)
      await expect(call(a, '/api/login', 'POST', '', { email, password: 'incorrect' }), 401)
      await expect(
        call(
          a,
          '/api/login',
          'POST',
          '',
          { email, password: 'incorrect' },
          { Origin: 'https://another.example' },
        ),
        403,
      )
    })
    const owner = await login(a, 'alex'),
      other = await login(b, 'mei'),
      admin = await login(a, 'admin')
    const room = {
      name: 'QA ' + randomUUID().slice(0, 8),
      capacity: 8,
      location: 'Floor 2',
      amenities: ['Whiteboard'],
    }
    const created = await (await expect(call(b, '/api/rooms', 'POST', admin, room), 201)).json()
    const path = '/api/rooms/' + created.id
    await t.test('Shared sessions, RBAC, create, edit, read, reject duplicate name', async () => {
      assert.equal((await (await call(b, '/api/session', 'GET', owner)).json()).user.email, email)
      await expect(call(b, '/api/rooms', 'POST', owner, room), 403)
      await expect(call(b, '/api/rooms', 'POST', admin, room), 409)
      await expect(call(b, path, 'PUT', admin, { ...room, capacity: 0 }), 400)
      await expect(call(b, path, 'PUT', admin, { ...room, capacity: 5 }), 200)
      assert.equal((await (await call(a, path, 'GET', owner)).json()).capacity, 5)
    })
    await t.test(
      'Photo validation, authorized read across instances, object replacement and DB key',
      async () => {
        const photo = await readFile('seed/20390771.jpg'),
          headers = { 'Content-Type': 'image/jpeg' }
        const upload = (user, bytes) => call(a, path + '/image', 'PUT', user, bytes, headers)
        await expect(upload(owner, photo), 403)
        await expect(upload(admin, Buffer.from('not a photo')), 422)
        await expect(upload(admin, Buffer.alloc(5 * 1024 * 1024 + 1)), 413)
        const first = await (await expect(upload(admin, photo), 200)).json()
        await expect(call(b, first.image), 401)
        const retrieved = await expect(call(b, first.image, 'GET', owner), 200)
        assert.match(retrieved.headers.get('content-type'), /image\/webp/)
        assert.ok((await retrieved.arrayBuffer()).byteLength > 1000)
        const updated = await (await expect(upload(admin, await readFile('seed/7195540.jpg')), 200)).json()
        assert.notEqual(updated.image, first.image)
        const [[row]] = await pool.execute('SELECT image_object_key FROM rooms WHERE id=?', [created.id])
        assert.match(row.image_object_key, /^rooms\/.+\.webp$/)
        console.log('Stored key:', row.image_object_key)
      },
    )
    const start = Math.ceil(Date.now() / 3600000) * 3600000 + 86400000
    const details = (minutes, duration = 60) => ({
      roomId: created.id,
      title: 'Test',
      start: new Date(start + minutes * 60000).toISOString(),
      end: new Date(start + (minutes + duration) * 60000).toISOString(),
    })
    const book = (s, user, data) => call(s, '/api/bookings', 'POST', user, data)
    let first, winningUser, losingUser, second
    await t.test('Reject past, short, reversed or malformed bookings and ownership injection', async () => {
      for (const draft of [details(-3000), details(0, 5), details(0, -10)])
        await expect(book(a, owner, draft), 422)
      await expect(book(a, owner, { ...details(0), start: 'not-a-date' }), 400)
      await expect(book(a, owner, { ...details(0), userId: 42 }), 400)
    })
    await t.test('16 concurrent requests across two instances accept exactly one', async () => {
      const responses = await Promise.all(
        Array.from({ length: 16 }, (_, i) =>
          i % 2 ? book(a, owner, details(0)) : book(b, other, details(0)),
        ),
      )
      const codes = responses.map((r) => r.status)
      console.log('Concurrent HTTP status codes:', codes.join(', '))
      assert.equal(codes.filter((c) => c === 201).length, 1)
      assert.equal(codes.filter((c) => c === 409).length, 15)
      const index = codes.indexOf(201)
      first = await responses[index].json()
      winningUser = index % 2 ? owner : other
      losingUser = index % 2 ? other : owner
      const [rows] = await pool.execute(
        'SELECT room_id,start_time,end_time,status FROM bookings WHERE room_id=?',
        [created.id],
      )
      console.log('MySQL rows after collision:', JSON.stringify(rows))
      assert.equal(rows.length, 1)
      assert.equal(rows[0].start_time.toISOString(), details(0).start)
    })
    await t.test(
      'Partial overlap and containment fail, adjacent timestamps work, busy times are private',
      async () => {
        for (const interval of [details(-30), details(30), details(10, 15), details(-5, 120)])
          await expect(book(b, losingUser, interval), 409)
        second = await (await expect(book(a, winningUser, details(60)), 201)).json()
        const range = new URLSearchParams({ from: details(-60).start, to: details(120).end })
        const list = await (await call(b, '/api/rooms?' + range, 'GET', losingUser)).json()
        const busy = list.find((r) => r.id === created.id).busy
        assert.equal(busy.length, 2)
        assert.deepEqual(Object.keys(busy[0]).sort(), ['end', 'start'])
      },
    )
    await t.test(
      'Booking ownership, conflict on archive, cancellation, rebook, archive and restore',
      async () => {
        await expect(call(a, path, 'PATCH', admin, { active: false }), 409)
        const cancel = (user, item) => call(b, '/api/bookings/' + item.id, 'DELETE', user)
        const history = await (await call(b, '/api/bookings', 'GET', losingUser)).json()
        assert.ok(!history.some((r) => r.id === first.id))
        await expect(cancel(losingUser, first), 404)
        await expect(cancel(winningUser, first), 204)
        await expect(cancel(winningUser, second), 204)
        const retry = await (await expect(book(a, losingUser, details(0)), 201)).json()
        await expect(cancel(losingUser, retry), 204)
        await expect(call(a, path, 'PATCH', admin, { active: false }), 204)
        await expect(call(b, path, 'GET', owner), 404)
        await expect(book(b, owner, details(0)), 409)
        await expect(call(a, path, 'PATCH', admin, { active: true }), 204)
        await expect(call(b, path, 'GET', owner), 200)
        await expect(call(a, path, 'PATCH', admin, { active: false }), 204)
      },
    )
    await t.test(
      'App restart preserves a confirmed booking and session, logout revokes both instances',
      async () => {
        const another = await (await expect(call(a, '/api/rooms', 'GET', winningUser), 200)).json()
        const confirmed = await (
          await expect(book(a, winningUser, { ...details(300), roomId: another[0].id }), 201)
        ).json()
        await a.stop()
        const c = await instance()
        t.after(() => c.stop())
        const list = await (await expect(call(c, '/api/bookings', 'GET', winningUser), 200)).json()
        assert.equal(list.find((r) => r.id === first.id).status, 'cancelled')
        assert.equal(list.find((r) => r.id === confirmed.id).status, 'confirmed')
        await expect(call(c, '/api/bookings/' + confirmed.id, 'DELETE', winningUser), 204)
        await expect(call(c, '/api/logout', 'POST', winningUser), 204)
        await expect(call(b, '/api/bookings', 'GET', winningUser), 401)
      },
    )
  },
)
