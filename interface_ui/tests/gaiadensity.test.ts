import test from 'node:test'
import assert from 'node:assert/strict'
import raw from '../src/data/gaia_density.json' with { type: 'json' }
import { GAIA, GAIA_ESTIMATED_STARS, cellBounds, cellStars, densityColor } from '../src/lib/gaiadensity.ts'
import { SUN_GC_LY } from '../src/lib/galaxymap.ts'

const cells = (raw as unknown as { cells: Array<[number, number, number]> }).cells

test('the density grid is counts from a sample, inside the patch, with the right scale-up', () => {
  assert.ok(cells.length > 500 && GAIA.sampled > 500_000)
  assert.equal(cells.reduce((s, c) => s + c[2], 0), GAIA.sampled)
  const half = GAIA.extentLy / GAIA.cellLy
  assert.ok(cells.every(([x, y, n]) => x >= -half && x < half && y >= -half && y < half && n > 0 && Number.isInteger(n)))
  assert.ok(GAIA_ESTIMATED_STARS > 5e7 && GAIA_ESTIMATED_STARS < 1.8e9, 'more than Gaia holds, or implausibly few')
  assert.ok(Math.abs(cellStars(1) - GAIA.total / GAIA.sample) < 1e-9)
  const near = cells.filter(([x, y]) => Math.hypot(x + 0.5, y + 0.5) < 6).reduce((s, c) => s + c[2], 0)
  assert.ok(near > GAIA.sampled * 0.2, 'the sample should be densest round the Sun')
})

test('cells sit where they should in the galaxy-centred frame', () => {
  const b = cellBounds(0, 0)                           // the square just toward the galactic centre and just along l = 90°
  assert.equal(b.x1, SUN_GC_LY); assert.equal(b.x0, SUN_GC_LY - GAIA.cellLy)
  assert.equal(b.y0, 0); assert.equal(b.y1, GAIA.cellLy)
  assert.ok(cellBounds(3, 0).x1 < b.x1)                // toward the centre means a smaller galaxy-x
})

test('colour ramp: nothing is transparent, more is brighter and more opaque', () => {
  assert.equal(densityColor(0, 100)[3], 0)
  const lo = densityColor(2, 1000), hi = densityColor(1000, 1000)
  assert.ok(hi[3] > lo[3] && hi[0] > lo[0])
})
