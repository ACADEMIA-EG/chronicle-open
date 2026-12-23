import test from 'node:test'
import assert from 'node:assert/strict'
import { HOME_DAYS, homeExpired, homeExpiresAt, loadHome, saveHome } from '../src/lib/home.ts'

const DAY = 24 * 3600 * 1000

test('Home is remembered for 30 days and then forgotten', () => {
  const h = { lat: 25.29, lon: 51.53, savedAt: 1_000_000 }
  assert.equal(HOME_DAYS, 30)
  assert.equal(homeExpiresAt(h), 1_000_000 + 30 * DAY)
  assert.equal(homeExpired(h, 1_000_000 + 29 * DAY), false)
  assert.equal(homeExpired(h, 1_000_000 + 30 * DAY), true)
  assert.equal(homeExpired({ lat: 1, lon: 2 }, Date.now() + 365 * DAY), false) // an old save without a date is dated from its first read, not dropped
})

test('saving stamps the date, loading drops an expired Home and dates an old one', () => {
  const store = new Map<string, string>()
  const g = globalThis as unknown as { localStorage: unknown }
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) } }
  saveHome({ lat: 25.29, lon: 51.53 })
  const saved = JSON.parse(store.get('chronos.home')!)
  assert.ok(saved.savedAt > 0)
  assert.deepEqual(loadHome(saved.savedAt + 5 * DAY), saved)
  assert.equal(loadHome(saved.savedAt + 31 * DAY), null)
  assert.equal(store.has('chronos.home'), false, 'an expired Home is removed')
  store.set('chronos.home', JSON.stringify({ lat: 10, lon: 20 })) // saved before expiry existed
  assert.equal(loadHome(5_000)?.savedAt, 5_000)
  assert.equal(JSON.parse(store.get('chronos.home')!).savedAt, 5_000)
})
