import test from 'node:test'
import assert from 'node:assert/strict'
import raw from '../src/data/spectra.json' with { type: 'json' }
import exoRaw from '../src/data/exoplanets.json' with { type: 'json' }
import { SPECTRUM_COUNT, SPECTRUM_NAMES, chartGeometry, spectraFor, spectrumByName, formatDepth, type Spectrum } from '../src/lib/spectra.ts'
import { planetId } from '../src/lib/exoplanets.ts'

const spectra = (raw as unknown as { spectra: Record<string, Spectrum> }).spectra
const exoNames = new Set((exoRaw as unknown as { rows: Array<[string]> }).rows.map((r) => r[0]))

test('every spectrum is measured data with sensible numbers, for a planet our archive has', () => {
  assert.ok(SPECTRUM_COUNT >= 30, `only ${SPECTRUM_COUNT}`)
  let known = 0
  for (const [name, s] of Object.entries(spectra)) {
    if (exoNames.has(name)) known++
    assert.ok(s.points.length >= 8 && s.points.length <= 80, `${name}: ${s.points.length} points`)
    assert.ok(s.reference.length > 3, name)
    assert.ok(s.points.every((p) => p.length === 3 && p[0] >= s.wavelengthMin - 1e-6 && p[0] <= s.wavelengthMax + 1e-6 && p[1] > 0 && p[1] <= 100_000 && p[2] >= 0), `${name}: a point is out of range`)
    assert.ok(s.wavelengthMin >= 0.1 && s.wavelengthMax <= 30, name)
  }
  assert.ok(known >= SPECTRUM_COUNT * 0.8, `only ${known} of ${SPECTRUM_COUNT} are in our archive`)   // the rest are shown nowhere, so they only cost bytes
})

test('a planet finds its spectrum, its star finds its planets, anything else finds none', () => {
  const name = SPECTRUM_NAMES.find((n) => exoNames.has(n))!
  assert.equal(spectraFor(planetId(name))[0].name, name)
  assert.equal(spectrumByName(name), spectra[name])
  assert.equal(spectraFor('SOL').length, 0)
  assert.equal(spectraFor(null).length, 0)
})

test('the chart keeps every point inside the frame, with wavelength to the right', () => {
  const s = spectra[SPECTRUM_NAMES[0]]
  const g = chartGeometry(s, 320, 176)
  assert.equal(g.points.length, s.points.length)
  for (const p of g.points) assert.ok(p.x >= g.leftX - 0.01 && p.x <= g.rightX + 0.01 && p.y >= g.topY - 0.01 && p.y <= g.bottomY + 0.01)
  assert.ok(g.points[g.points.length - 1].x > g.points[0].x)
  assert.equal(formatDepth(15000), '1.5%')
  assert.equal(formatDepth(640), '640 ppm')
})
