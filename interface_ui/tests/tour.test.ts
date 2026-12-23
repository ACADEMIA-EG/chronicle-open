import test from 'node:test'
import assert from 'node:assert/strict'
import { THEMES, THEME_LAYERS, buildTour, formatYearLength, lightLeft, lightLeftYear, orbitDays, stepMs } from '../src/lib/tour.ts'
import { buildCatalog } from '../src/lib/stars.ts'
import { parseExoplanets } from '../src/lib/exoplanets.ts'
import exoRaw from '../src/data/exoplanets.json' with { type: 'json' }
import starsRaw from '../src/data/stars.json' with { type: 'json' }

const data = () => ({ stars: buildCatalog((starsRaw as unknown as { rows: never[] }).rows), exo: parseExoplanets(exoRaw as never), year: 2026 })

test('light travel is told in a year, an era, or an age a person can picture', () => {
  assert.equal(lightLeftYear(8.6, 2026), '2017')
  assert.equal(lightLeftYear(2100, 2026), '75 BCE')            // 2026 − 2100 = −74 → 75 BCE (no year 0)
  assert.match(lightLeft(0.5, 2026), /less than a year/)
  assert.match(lightLeft(8.6, 2026), /left it in 2017/)
  assert.match(lightLeft(160_000, 2026), /160 thousand years ago/)
  assert.match(lightLeft(2.5e6, 2026), /before modern humans/)
  assert.match(lightLeft(100e6, 2026), /dinosaurs still walked/)
  assert.match(lightLeft(13.5e9, 2026), /before the Earth had formed/)
})

test('orbits and year lengths come out right (Kepler)', () => {
  assert.ok(Math.abs(orbitDays(0.387) - 88) < 1)                // Mercury
  assert.ok(Math.abs(orbitDays(1.524) / 365.25 - 1.88) < 0.01)  // Mars
  assert.ok(Math.abs(orbitDays(30.07) / 365.25 - 164.9) < 0.5)  // Neptune
  assert.equal(formatYearLength(0.74), '17.8 hours')
  assert.equal(formatYearLength(88), '88 days')
  assert.equal(formatYearLength(4332), '11.9 years')
})

test('time on each stop follows the length of the text, within bounds', () => {
  assert.equal(stepMs('Short.'), 6000)
  assert.ok(stepMs('word '.repeat(40)) > 12000 && stepMs('word '.repeat(40)) <= 16000)
  assert.equal(stepMs('word '.repeat(400)), 16000)
})

test('every theme builds a real script from the catalogues, and waits when a catalogue has not loaded', () => {
  const d = data()
  for (const t of THEMES) {
    const { steps, ready } = buildTour(t.id, d)
    assert.ok(ready, t.id)
    assert.ok(steps.length >= 3, `${t.id} has ${steps.length} stops`)
    assert.equal(new Set(steps.map((s) => s.id)).size, steps.length, `${t.id} ids are unique`)
    for (const s of steps) { assert.ok(s.title && s.text.length > 20 && s.ms >= 6000 && s.ms <= 16000, `${t.id}/${s.id}`); assert.ok(!/In short/i.test(s.text + (s.fact ?? ''))) }
    assert.ok(t.id in THEME_LAYERS)
  }
  assert.equal(buildTour('stars', { ...d, stars: null }).ready, false)
  assert.equal(buildTour('worlds', { ...d, exo: null }).ready, false)
  assert.equal(buildTour('solar', { stars: null, exo: null, year: 2026 }).ready, true)
})

test('the scripts say true, computed things', () => {
  const d = data()
  const solar = buildTour('solar', d).steps
  assert.match(solar[0].fact!, /8\.3 minutes/)
  assert.match(solar.find((s) => s.id === 'jupiter')!.fact!, /43\.3 minutes|43\.2 minutes/)   // 5.203 AU of light time
  assert.match(solar.find((s) => s.id === 'mars')!.fact!, /1\.9 years/)
  const stars = buildTour('stars', d).steps
  assert.deepEqual(stars.map((s) => s.title).slice(0, 2), ['Rigil Kentaurus', 'Sirius'])
  assert.match(stars[1].fact!, /8\.6 light-years away\. The light you see tonight left it in 2017/)
  const worlds = buildTour('worlds', d).steps
  assert.ok(worlds.length >= 6)
  assert.ok(worlds.every((s) => s.select!.startsWith('EXOP-')))
  assert.match(worlds.find((s) => s.id === '55-cnc-e')!.fact!, /a year lasts 17\.\d hours/)
  const sky = buildTour('sky', d).steps
  assert.deepEqual(sky.map((s) => s.skyYear), [-12000, -2560, 2026, 13600])
})

import { viewportIsShort } from '../src/lib/viewport.ts'
test('a layout height more than 20px under the screen is "short" (the iPhone band); normal rounding is not', () => {
  assert.equal(viewportIsShort(810, 874), true)    // iPhone 16 Pro home-screen app: 874 − 64
  assert.equal(viewportIsShort(874, 874), false)
  assert.equal(viewportIsShort(860, 874), false)
})
