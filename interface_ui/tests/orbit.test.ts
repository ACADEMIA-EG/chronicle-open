import test from 'node:test'
import assert from 'node:assert/strict'
import { searchSats } from '../src/lib/satsearch.ts'
import type { CatalogSat } from '../src/lib/orbit.ts'

const mk = (name: string, norad: number): CatalogSat => ({ name, norad, group: 'X', shell: 'LEO', altKm: 500, incDeg: 50, periodMin: 95, line1: '', line2: '' })
const sats = [mk('SWISSCUBE', 35932), mk('ISS DEB', 47000), mk('ISS (ZARYA)', 25544), mk('STARLINK-1007', 44713), mk('STARLINK-30000', 58000), mk('NOAA 19', 33591), mk('GPS BIIR-2  (PRN 13)', 24876)]

test('exact and prefix matches come first, lower NORAD wins ties', () => {
  assert.deepEqual(searchSats(sats, 'iss').map((s) => s.norad), [25544, 47000, 35932])
  assert.equal(searchSats(sats, 'noaa 19')[0].norad, 33591)
  assert.equal(searchSats(sats, 'noaa19').length, 0)
  assert.equal(searchSats(sats, 'iss').at(-1)?.name, 'SWISSCUBE') // whole-word matches rank above a hit buried inside another name
})

test('matches every word in any order, ignoring punctuation and case', () => {
  assert.equal(searchSats(sats, 'prn 13 gps')[0].norad, 24876)
  assert.equal(searchSats(sats, 'Starlink 1007')[0].norad, 44713)
})

test('a NORAD number matches only that satellite; blanks match nothing', () => {
  assert.deepEqual(searchSats(sats, '25544').map((s) => s.name), ['ISS (ZARYA)'])
  assert.deepEqual(searchSats(sats, '  '), [])
})
