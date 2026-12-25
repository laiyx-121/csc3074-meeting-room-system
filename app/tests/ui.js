import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { init, instance, pool } from './fixture.js'

const output = process.env.SCREENSHOTS || 'test-results'
await mkdir(output, { recursive: true })
await init()
const server = await instance()
const errors = []
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined),
  headless: true,
})
const page = await browser.newPage({
  viewport: { width: 1440, height: 970 },
  timezoneId: 'Asia/Kuala_Lumpur',
  locale: 'en-US',
})
page.setDefaultTimeout(7500)
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.error(e.message)
})
page.on('response', (res) => {
  if (res.status() >= 400) errors.push(res.status() + ' ' + res.url())
})
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text().slice(0, 180))
})
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const capture = async (name, fullPage = false) => {
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {})))
  })
  await page.mouse.move(0, 0)
  await page.screenshot({ path: output + '/' + name + '.png', fullPage, animations: 'disabled' })
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    false,
    'Overflow at ' + name,
  )
}
async function signOut() {
  await click('Account menu')
  await click('Sign out')
  await button('Employee').waitFor()
}
try {
  console.log('Browser:', browser.version(), '· Asia/Kuala_Lumpur')
  await page.goto(server.url)
  await button('Employee').waitFor()
  await capture('01-sign-in')
  await page.getByLabel('Work email').fill('alex@roomly.test')
  await page.getByPlaceholder('Enter your password').fill('Roomly-demo-24')
  await click('Sign in')
  await button('View Willow').waitFor()
  await capture('02-browse', true)
  await page.getByLabel('Capacity', { exact: true }).selectOption('12')
  assert.equal(await page.locator('.room-card').count(), 1)
  await page.getByLabel('Capacity', { exact: true }).selectOption('0')
  await page.getByLabel('Search rooms').fill('Willow')
  assert.equal(await page.locator('.room-card').count(), 1)
  await click('Clear search')
  const tomorrow = await page.evaluate(() => {
    const d = new Date()
    d.setDate(d.getDate() + 2)
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0'),
    ].join('-')
  })
  await page.getByLabel('Date', { exact: true }).fill(tomorrow)
  await page.getByLabel('Start time', { exact: true }).selectOption('10:00')
  await click('View Willow')
  await page.getByPlaceholder('e.g. Design review').fill('Design review')
  await button('Confirm booking').waitFor()
  await page.getByText('No bookings on this date.').waitFor()
  await capture('03-reserve')
  await click('Confirm booking')
  await button('View my bookings').waitFor()
  await capture('04-confirmed')
  await click('Back to rooms')
  await page.getByText('Booked', { exact: true }).first().waitFor()
  await click('View Willow')
  await page.getByRole('alert').waitFor()
  assert.ok(await button('Confirm booking').isDisabled())
  await capture('05-collision')
  await page.keyboard.press('Escape')
  await page.getByRole('switch').click()
  assert.equal(await button('View Willow').count(), 0)
  await click('My bookings')
  await button('Cancel booking').waitFor()
  await page.reload()
  await click('My bookings')
  await button('Cancel booking').waitFor()
  await capture('06-my-bookings')
  await click('Cancel booking')
  await click('Yes, cancel')
  await page.getByText('No upcoming bookings').waitFor()
  await click('Cancelled')
  await page.getByText('Design review', { exact: true }).first().waitFor()
  console.log('PASS · employee login, filters, booking, conflict, refresh, cancellation and history')
  await signOut()
  await click('Admin')
  await button('Archive').first().waitFor()
  await capture('07-admin', true)
  const name = 'Studio ' + randomUUID().slice(0, 6)
  await click('Add room')
  await page.getByLabel('Room name').fill(name)
  await page.getByLabel('Location').fill('Level 3')
  await page.getByLabel('Seats').fill('8')
  await page.getByLabel('Whiteboard').check()
  await page.getByLabel('Room photo').setInputFiles('seed/32800582.jpg')
  await capture('08-upload')
  await click('Create room')
  const row = page.locator('article').filter({ hasText: name })
  await row.locator('img').waitFor()
  await row.getByText('Edit').click()
  await page.getByLabel('Seats').fill('10')
  await click('Save changes')
  await row.getByText('10 seats').waitFor()
  await row.getByText('Archive').click()
  await click('Archive room')
  await row.waitFor({ state: 'hidden' })
  await click('Archived')
  await row.waitFor()
  console.log('PASS · admin create, image upload/read, edit and archive')
  await signOut()
  await page.setViewportSize({ width: 390, height: 844 })
  await capture('09-mobile-login')
  await click('Employee')
  await button('View Willow').waitFor()
  await capture('10-mobile-rooms')
  await click('View Atlas')
  await page.getByText('No bookings on this date.').waitFor()
  await capture('11-mobile-reserve')
  await click('Close')
  await page.setViewportSize({ width: 360, height: 760 })
  await capture('12-compact')
  console.log('PASS · mobile layouts 390 × 844 and 360 × 760, no horizontal overflow')
  assert.deepEqual(errors, [])
} catch (e) {
  await page.screenshot({ path: output + '/failure.png' })
  throw e
} finally {
  await browser.close()
  await server.stop()
  await pool.end()
}
