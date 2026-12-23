import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { findNgc, parseNgc } from '../src/lib/ngc.ts'
import { GALAXIES } from '../src/data/galaxies.ts'
import { galaxyInclination, galaxyPx } from '../src/lib/galaxies.ts'

const data = parseNgc(JSON.parse(readFileSync(new URL('../src/data/galaxies-ngc.json', import.meta.url), 'utf8')))

test('the survey is big, placed on the sky, and never repeats a named galaxy', () => {
  assert.ok(data.galaxies.length > 3000)
  const named = new Set(GALAXIES.map((g) => g.id))
  for (const g of data.galaxies) {
    assert.ok(g.ra >= 0 && g.ra < 360 && g.dec >= -90 && g.dec <= 90 && g.mly > 20 && g.kly > 0, g.id)
    assert.ok(!named.has(g.id), g.id)
    assert.ok(g.survey)
  }
  assert.equal(new Set(data.galaxies.map((g) => g.id)).size, data.galaxies.length)
})

test('galaxies are found by catalogue number, with or without spaces, and by Messier number', () => {
  const g = findNgc(data, 'NGC 4501')!
  assert.equal(g.id, 'GAL-NGC4501')
  assert.equal(findNgc(data, 'ngc4501'), g)
  assert.equal(findNgc(data, 'm88'), g)
  assert.equal(findNgc(data, 'Messier 88'), g)
  assert.equal(findNgc(data, 'm31'), null) // named galaxies live in the other catalogue
  assert.equal(findNgc(data, 'x'), null)
})

test('Virgo members share the cluster distance instead of a scattered velocity distance', () => {
  assert.equal(findNgc(data, 'm88')!.mly, 54)
  assert.match(findNgc(data, 'm88')!.note, /approximate/)
})

test('real orientation is used: a thin disc is seen nearly edge-on, a round one face-on; survey sprites stay small', () => {
  const thin = { ...findNgc(data, 'm88')!, axis: 0.1 }, round = { ...thin, axis: 1 }
  assert.ok(galaxyInclination(thin, 0.5) > 80 && galaxyInclination(round, 0.5) < 5)
  assert.ok(galaxyPx(findNgc(data, 'm88')!) <= 20)
})
