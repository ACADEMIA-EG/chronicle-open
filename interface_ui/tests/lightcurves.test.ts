import test from 'node:test'
import assert from 'node:assert/strict'
import raw from '../src/data/lightcurves.json' with { type: 'json' }
import { CURVE_COUNT, CURVE_NAMES, chartGeometry, chartSummary, curveByName, curvesFor, formatDepth, formatPeriod, type LightCurve } from '../src/lib/lightcurves.ts'
import { hostId, planetId } from '../src/lib/exoplanets.ts'
import exoRaw from '../src/data/exoplanets.json' with { type: 'json' }

const curves = (raw as unknown as { curves: Record<string, LightCurve> }).curves
const exoNames = new Set((exoRaw as unknown as { rows: Array<[string]> }).rows.map((r) => r[0]))

test('every curve is real measured data with sensible numbers, for a planet our archive has', () => {
  assert.ok(CURVE_COUNT >= 15, `only ${CURVE_COUNT} curves`)
  for (const [name, c] of Object.entries(curves)) {
    assert.ok(exoNames.has(name), `${name} is not in the archive`)
    assert.ok(['Kepler', 'TESS'].includes(c.mission), name)
    assert.ok(c.snr >= 8 && c.depthPpm > 0 && c.transits >= 2 && c.files >= 1, name)            // only clearly measured dips are kept
    assert.ok(c.periodDays > 0.2 && c.durationHours > 0.3 && c.durationHours < c.periodDays * 24, name)
    assert.ok(c.bins.length >= 30 && c.bins.every((b) => Array.isArray(b) && b.length === 3 && Math.abs(b[0]) <= c.windowHours + 0.01), name)
    const centre = c.bins.filter((b) => Math.abs(b[0]) < c.durationHours * 0.2)
    const outside = c.bins.filter((b) => Math.abs(b[0]) > c.durationHours * 0.8)
    const mean = (xs: number[][]) => xs.reduce((s, b) => s + b[1], 0) / xs.length
    assert.ok(centre.length && outside.length && mean(centre) < -c.depthPpm * 0.5 && Math.abs(mean(outside)) < c.depthPpm * 0.15, `${name}: the curve really dips in the middle and is flat outside`)
    if (c.archiveDepthPct != null && c.archiveDepthPct > 0.05) {                                  // our measurement agrees with the archive's listed depth, within a factor
      const r = c.depthPpm / (c.archiveDepthPct * 10_000)
      assert.ok(r > 0.4 && r < 2.5, `${name}: measured ${c.depthPpm} ppm vs the archive's ${c.archiveDepthPct}%`)
    }
  }
})

test('a planet or its star finds its curve, and anything else finds none', () => {
  const name = CURVE_NAMES[0]
  assert.equal(curvesFor(planetId(name))[0].name, name)
  assert.ok(curvesFor(hostId(curves[name].host)).some((x) => x.name === name))
  assert.deepEqual(curvesFor('MARS'), [])
  assert.deepEqual(curvesFor('EXOP-NOT_A_PLANET_B'), [])
  assert.deepEqual(curvesFor(null), [])
  assert.equal(curveByName('nope'), null)
})

test('numbers are said the way a person would say them', () => {
  assert.equal(formatDepth(7285), '0.73%'); assert.equal(formatDepth(15746), '1.57%'); assert.equal(formatDepth(369), '369 ppm'); assert.equal(formatDepth(1000), '0.1%')
  assert.equal(formatPeriod(4.8855), '4.89 days'); assert.equal(formatPeriod(0.7365), '17.7 hours'); assert.equal(formatPeriod(365.25), '365.3 days')
})

test('the chart puts the dip below the normal level, centred, inside the frame', () => {
  const c = curves[CURVE_NAMES[0]]
  const g = chartGeometry(c, 320, 170)
  assert.ok(g.baselineY > g.topY && g.baselineY < g.bottomY)
  const mid = g.points.reduce((a, p) => (Math.abs(p.x - (g.leftX + g.rightX) / 2) < Math.abs(a.x - (g.leftX + g.rightX) / 2) ? p : a))
  assert.ok(mid.y > g.baselineY + 8, 'the middle of the transit sits below the normal-brightness line')
  assert.ok(g.points.every((p) => p.x >= g.leftX - 0.5 && p.x <= g.rightX + 0.5 && p.y >= g.topY - 0.5 && p.y <= g.bottomY + 0.5))
  assert.ok(g.dipEdges[0] < g.dipEdges[1] && g.dipEdges[0] > g.leftX && g.dipEdges[1] < g.rightX)
  assert.deepEqual(g.ticks.map((t) => t.label)[1], 'mid-transit')
  assert.match(chartSummary(CURVE_NAMES[0], c), /brightness dips by .* when .* passes in front of it/)
})
