import test from 'node:test'
import assert from 'node:assert/strict'
import { AU_LY, KM_PER_AU, SUN, angularSeparation, formatAngle, formatDistance, formatLightTime, fromGalactic, measure, pointFromHelio, pointFromSky, toEcliptic, toGalactic } from '../src/lib/measure.ts'

const close = (a: number, b: number, tol: number, msg?: string) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`)

test('the Sun to a body one AU away is 1 AU, about 8.3 light-minutes', () => {
  const earth = pointFromHelio('EARTH', 'Earth', 'planet', 0.6, -0.8, 0)
  const m = measure(SUN, earth)
  close(m.distanceAu, 1, 1e-9)
  close(m.distanceKm, KM_PER_AU, 1)
  close(m.lightSeconds / 60, 8.317, 0.01)
  assert.equal(m.angleDeg, null) // no angle when one end is the Sun
  assert.equal(formatDistance(m.distanceLy), '1 AU')
  assert.equal(formatLightTime(m.lightSeconds), '8.3 minutes')
})

test('heliocentric ecliptic positions are turned into the equatorial frame (the ecliptic pole sits 23.44° from the celestial pole)', () => {
  const north = pointFromHelio('X', 'X', 'planet', 0, 0, 1)           // straight up out of the ecliptic
  close(north.dec!, 90 - 23.4392911, 1e-6)
  close(north.ra!, 270, 1e-6)
  const equinox = pointFromHelio('Y', 'Y', 'planet', 1, 0, 0)         // toward the vernal equinox: RA 0, Dec 0
  close(equinox.ra!, 0, 1e-9); close(equinox.dec!, 0, 1e-9)
})

test('distances between stars use real 3D geometry, and angles come out as seen from the Sun', () => {
  const a = pointFromSky('A', 'A', 'star', 100, 20, 10)
  const b = pointFromSky('B', 'B', 'star', 100, 20, 30)                 // same direction, 20 light-years further
  const m = measure(a, b)
  close(m.distanceLy, 20, 1e-9)
  close(m.angleDeg!, 0, 1e-6)
  const c = pointFromSky('C', 'C', 'star', 190, -20, 10)
  close(measure(a, c).angleDeg!, angularSeparation(100, 20, 190, -20), 1e-9, 'angle at the Sun equals the sky separation')
  const opposite = measure(pointFromSky('P', 'P', 'star', 0, 0, 5), pointFromSky('Q', 'Q', 'star', 180, 0, 5))
  close(opposite.distanceLy, 10, 1e-9); close(opposite.angleDeg!, 180, 1e-6)
})

test('angular separation: known cases', () => {
  close(angularSeparation(0, 0, 90, 0), 90, 1e-9)
  close(angularSeparation(10, 90, 200, 90), 0, 1e-9)                    // at the pole every RA is the same point
  close(angularSeparation(0, 0, 0, 0.001), 0.001, 1e-9)                 // tiny angles stay accurate
})

test('words for distances and times pick a sensible unit', () => {
  assert.equal(formatDistance(384_400 / 9.4607304725808e12), '384,400 km')
  assert.equal(formatDistance(4.246), '4.25 light-years')
  assert.equal(formatDistance(2_537_000), '2.54 million light-years')
  assert.equal(formatDistance(1.2e10), '12 billion light-years')
  assert.equal(formatLightTime(1.3), '1.3 seconds')
  assert.equal(formatLightTime(4.246 * 365.25 * 86400), '4.25 years')
  assert.equal(formatAngle(0.5), '30′'); assert.equal(formatAngle(27.1), '27.1°')
  assert.ok(AU_LY > 1.58e-5 && AU_LY < 1.59e-5)
})

test('galactic coordinates: the galactic centre and the north galactic pole', () => {
  const gc = fromGalactic(0, 0)
  close(gc.ra, 266.405, 0.01); close(gc.dec, -28.936, 0.01)
  const back = toGalactic(gc.ra, gc.dec)
  close(back.l % 360, 0, 0.01) // l = 0 (or 360)
  close(back.b, 0, 0.01)
  const ngp = toGalactic(192.85948, 27.12825)
  close(ngp.b, 90, 1e-6)
  const andromeda = toGalactic(10.6847, 41.2687)                         // M31 sits at l 121.2, b −21.6
  close(andromeda.l, 121.17, 0.05); close(andromeda.b, -21.57, 0.05)
})

test('ecliptic coordinates: the Sun-line points of the year', () => {
  const equinox = toEcliptic(0, 0)
  close(equinox.lon, 0, 1e-9); close(equinox.lat, 0, 1e-9)
  const solstice = toEcliptic(90, 23.4392911)                           // the summer-solstice point: ecliptic longitude 90°, latitude 0
  close(solstice.lon, 90, 1e-6); close(solstice.lat, 0, 1e-6)
})
