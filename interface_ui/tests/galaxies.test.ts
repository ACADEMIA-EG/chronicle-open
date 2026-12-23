import test from 'node:test'
import assert from 'node:assert/strict'
import { GALAXIES } from '../src/data/galaxies.ts'
import { findGalaxy, formatDistance, formatSize, galaxyPosition } from '../src/lib/galaxies.ts'
import { interstellarRadius } from '../src/lib/skymath.ts'

test('every galaxy is sane and unique', () => {
  assert.ok(GALAXIES.length >= 55)
  const ids = new Set<string>()
  for (const g of GALAXIES) {
    assert.ok(!ids.has(g.id), g.id)
    ids.add(g.id)
    assert.ok(g.ra >= 0 && g.ra < 360 && g.dec >= -90 && g.dec <= 90 && g.mly > 0 && g.kly > 0 && g.note.length > 10, g.name)
  }
})

test('names, nicknames and catalogue numbers find the right galaxy', () => {
  assert.equal(findGalaxy('Andromeda')?.id, 'GAL-M31')
  assert.equal(findGalaxy('the Andromeda Galaxy')?.id, 'GAL-M31')
  assert.equal(findGalaxy('M51')?.id, 'GAL-M51')
  assert.equal(findGalaxy('whirlpool')?.id, 'GAL-M51')
  assert.equal(findGalaxy('LMC')?.id, 'GAL-LMC')
  assert.equal(findGalaxy("Barnard's Galaxy")?.id, 'GAL-NGC6822')
  assert.equal(findGalaxy('sombrero')?.id, 'GAL-M104')
  assert.equal(findGalaxy('Sagittarius'), null) // a constellation is not a galaxy
  assert.equal(findGalaxy('mars'), null)
})

test('galaxies sit beyond the star rings, farther ones farther out', () => {
  const r = (id: string) => galaxyPosition(GALAXIES.find((g) => g.id === id)!).length()
  assert.ok(r('GAL-LMC') > interstellarRadius(1000) && r('GAL-M31') > r('GAL-LMC') && r('GAL-M87') > r('GAL-M31') && r('GAL-JADES-Z14') > r('GAL-COMA'))
  assert.ok(r('GAL-JADES-Z14') < 170) // inside the camera's maximum distance
})

test('distances and sizes are said in plain words', () => {
  assert.equal(formatDistance(0.163), '163 thousand light-years')
  assert.equal(formatDistance(2.54), '2.5 million light-years')
  assert.equal(formatDistance(53.5), '54 million light-years')
  assert.equal(formatDistance(13500), '13.5 billion light-years')
  assert.equal(formatSize(220), '220 thousand light-years across')
  assert.equal(formatSize(4000), '4 million light-years across')
})
