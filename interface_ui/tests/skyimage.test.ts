import test from 'node:test'
import assert from 'node:assert/strict'
import { BANDS, SKY_HOST, saturates, aladinUrl, angularSizeArcmin, clampFov, defaultFovArcmin, formatFov, hasSky, skyUrl } from '../src/lib/skyimage.ts'
import { pointFromSky, pointFromHelio } from '../src/lib/measure.ts'

test('the picture address centres on the object, in the survey asked for, at the field asked for', () => {
  const u = new URL(skyUrl(10.6847, 41.2687, 30, 'optical'))
  assert.equal(u.origin, SKY_HOST)
  assert.equal(u.pathname, '/hips-image-services/hips2fits')
  assert.equal(u.searchParams.get('hips'), 'CDS/P/DSS2/color')
  assert.equal(u.searchParams.get('ra'), '10.68470')
  assert.equal(u.searchParams.get('dec'), '41.26870')
  assert.equal(u.searchParams.get('fov'), '0.50000')                  // 30 arc-minutes = 0.5 degrees
  assert.equal(u.searchParams.get('width'), '512')
  assert.equal(new URL(skyUrl(1, 1, 30, 'near-ir')).searchParams.get('hips'), 'CDS/P/2MASS/color')
  assert.equal(new URL(skyUrl(1, 1, 30, 'mid-ir')).searchParams.get('hips'), 'CDS/P/allWISE/color')
})

test('the field of view is kept sensible, and galaxies get a field that fits their size', () => {
  assert.equal(clampFov(0.1), 1); assert.equal(clampFov(9999), 300)
  assert.equal(new URL(skyUrl(1, 1, 99999, 'optical')).searchParams.get('fov'), '5.00000')
  const andromeda = angularSizeArcmin(220, 2.54)                      // about 220 thousand light-years across, 2.54 million light-years away
  assert.ok(andromeda > 280 && andromeda < 310, `${andromeda}`)         // roughly 3 degrees: the real galaxy spans about that
  assert.equal(defaultFovArcmin('galaxy', andromeda), 300)             // wider than the limit: capped
  assert.equal(defaultFovArcmin('galaxy', 0.4), 4)                     // a tiny far galaxy still gets a usable field
  assert.equal(defaultFovArcmin('galaxy', null), 10)
  assert.equal(defaultFovArcmin('star'), 15)
  assert.equal(defaultFovArcmin('star', null, -1.44), 45)            // Sirius glares: start wider
  assert.equal(defaultFovArcmin('host', null, 11.2), 15)
  assert.equal(saturates(2.0), true); assert.equal(saturates(3.5), false); assert.equal(saturates(null), false)
  assert.equal(formatFov(15), '15′'); assert.equal(formatFov(90), '1.5°')
})

test('only fixed objects with a place on the sky get a picture: not planets, moons or spacecraft', () => {
  assert.equal(hasSky(pointFromSky('S', 'Sirius', 'star', 101.287, -16.716, 8.6)), true)
  assert.equal(hasSky(pointFromSky('H', 'Host', 'host', 10, 20, 100)), true)
  assert.equal(hasSky(pointFromSky('G', 'Andromeda', 'galaxy', 10.68, 41.27, 2.5e6)), true)
  assert.equal(hasSky(pointFromSky('E', 'Planet', 'exoplanet', 10, 20, 100)), true)
  assert.equal(hasSky(pointFromHelio('MARS', 'Mars', 'planet', 1.5, 0.2, 0)), false)
  assert.equal(hasSky(pointFromHelio('IO', 'Io', 'moon', 5.2, 0, 0)), false)
  assert.equal(hasSky(null), false)
  assert.equal(hasSky({ id: 'SOL', name: 'Sun', kind: 'star', v: [0, 0, 0], distLy: 0 }), false)   // the Sun has no place among the stars
})

test('every survey says who made it, so the picture is credited', () => {
  assert.equal(BANDS.length, 3)
  for (const b of BANDS) assert.ok(b.credit.length > 40 && b.survey && b.hips.startsWith('CDS/P/'), b.id)
  const a = new URL(aladinUrl(10.68, -41.27, 30, 'optical'))
  assert.equal(a.searchParams.get('target'), '10.68000 -41.27000')
  assert.equal(a.searchParams.get('survey'), 'CDS/P/DSS2/color')
})
