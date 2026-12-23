import test from 'node:test'
import assert from 'node:assert/strict'
import raw from '../src/data/masers.json' with { type: 'json' }
import { ARM_FAMILIES, MASER_COUNT, distanceLy, familyOf, masersAsPoints } from '../src/lib/masers.ts'
import { SUN_GC_LY, galacticFromLB, galacticPosition } from '../src/lib/galaxymap.ts'
import { toGalactic } from '../src/lib/measure.ts'

const rows = (raw as unknown as { rows: Array<[string, number, number, number, string]> }).rows
const radius = (p: { x: number; y: number }) => Math.hypot(p.x, p.y)

test('longitude/latitude and sky coordinates give the same place in the galaxy', () => {
  for (const [ra, dec, d] of [[101.287, -16.716, 8.6], [279.235, 38.784, 25], [266.405, -28.936, 26000], [10.68, 41.27, 2.5e6]] as const) {
    const { l, b } = toGalactic(ra, dec)
    const a = galacticPosition(ra, dec, d), c = galacticFromLB(l, b, d)
    assert.ok(Math.abs(a.x - c.x) < 1e-6 * Math.max(1, d) && Math.abs(a.y - c.y) < 1e-6 * Math.max(1, d) && Math.abs(a.z - c.z) < 1e-6 * Math.max(1, d))
  }
})

test('the measured tracers are all there, each with a sane parallax and a known arm family', () => {
  assert.equal(MASER_COUNT, 199)
  for (const [name, l, b, plx, code] of rows) {
    assert.match(name, /^G\d{3}\.\d{2}[+-]\d{2}\.\d{2}/, name)
    assert.ok(l >= 0 && l < 360 && Math.abs(b) < 25 && plx > 0.04 && plx < 3, name)               // young regions hug the plane; the nearby Orion Nebula sits 19° below it
    assert.ok(ARM_FAMILIES.some((f) => f.codes.includes(code)), `${name}: arm code ${code}`)
  }
  assert.equal(new Set(rows.map((r) => r[0])).size, rows.length - 1, 'one source, G123.06-06.30, has two separate measurements')
  assert.equal(new Set(masersAsPoints().map((p) => p.id)).size, rows.length, 'ids are unique')
})

test('distance is one over the parallax', () => {
  assert.ok(Math.abs(distanceLy(0.25) - 13_046) < 1)                  // 4 kiloparsecs
  assert.ok(Math.abs(distanceLy(1) - 3_261.56) < 0.01)
})

test('the measured arms land where the arms are: Perseus outside the Sun\'s orbit, Sagittarius and Scutum-Centaurus inside, nearer the centre in that order', () => {
  const mean = (name: string) => { const pts = masersAsPoints().filter((p) => p.arm === name); return pts.reduce((s, p) => s + radius(p.p), 0) / pts.length }
  assert.ok(mean('Perseus') > SUN_GC_LY + 3_000, `Perseus ${mean('Perseus')}`)
  assert.ok(mean('Local (Orion) arm') > SUN_GC_LY - 3_000 && mean('Local (Orion) arm') < SUN_GC_LY + 3_000, `Local ${mean('Local (Orion) arm')}`)
  assert.ok(mean('Sagittarius') < SUN_GC_LY - 3_000, `Sagittarius ${mean('Sagittarius')}`)
  assert.ok(mean('Scutum-Centaurus') < mean('Sagittarius'), 'Scutum-Centaurus is nearer the centre than Sagittarius')
  assert.ok(mean('Norma') < mean('Scutum-Centaurus'), 'Norma is nearer the centre still')
  assert.ok(mean('Outer') > mean('Perseus'), 'the Outer arm is beyond Perseus')
})

test('every point is a map point with its colour and arm, and unknown codes fall back to "Other segments"', () => {
  const pts = masersAsPoints()
  assert.equal(pts.length, 199)
  assert.ok(pts.every((p) => p.kind === 'maser' && p.color.startsWith('#') && p.arm))
  assert.equal(familyOf('zzz').name, 'Other segments')
})
