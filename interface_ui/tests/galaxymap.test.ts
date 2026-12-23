import test from 'node:test'
import assert from 'node:assert/strict'
import { ARMS, DISC_RADIUS_LY, SUN_GC_LY, armPoints, fitView, galacticPosition, nearest, niceScale, project, spurPoints, summarize, unproject, type MapStar } from '../src/lib/galaxymap.ts'

const dist = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const SUN = { x: SUN_GC_LY, y: 0, z: 0 }

test('a star keeps its real distance from the Sun when placed in the galaxy', () => {
  for (const [ra, dec, d] of [[101.287, -16.716, 8.6], [279.235, 38.784, 25], [10.68, 41.27, 2.5e6]] as const) assert.ok(Math.abs(dist(galacticPosition(ra, dec, d), SUN) - d) < 1e-6 * Math.max(1, d))
})

test('the galactic centre lies 26,000 light-years from the Sun, toward Sagittarius; the north pole is up', () => {
  const gc = galacticPosition(266.405, -28.936, SUN_GC_LY)                // RA/Dec of Sgr A*, at the Sun-centre distance
  assert.ok(Math.hypot(gc.x, gc.y, gc.z) < 60, `lands at the centre, got ${JSON.stringify(gc)}`)
  const pole = galacticPosition(192.859, 27.128, 1000)                    // the north galactic pole
  assert.ok(Math.abs(pole.z - 1000) < 1 && Math.abs(pole.x - SUN_GC_LY) < 1)
})

test('l = 90° (the direction the Sun moves) is toward positive y, and shows on the left of the top view', () => {
  const p = galacticPosition(318.0, 48.3, 1000)                           // about l = 90°, b ≈ 0
  assert.ok(p.y > 900, `y=${p.y}`)
  const v = fitView('top', 400, 400, 5000)                                // the Sun's neighbourhood: the Sun is at the middle
  const [sx0] = project(v, 400, 400, SUN)
  assert.ok(Math.abs(sx0 - 200) < 1e-6)
  assert.ok(project(v, 400, 400, p)[0] < sx0, 'toward l = 90° is to the left')
  assert.ok(project(v, 400, 400, { x: SUN_GC_LY - 1000, y: 0, z: 0 })[1] < 200, 'toward the centre is up')
})

test('project and unproject undo each other in both views', () => {
  for (const mode of ['top', 'side'] as const) {
    const v = { ...fitView(mode, 500, 700), cx: 1234, cy: -987, scale: 0.0123 }
    const p = { x: 31000, y: -4200, z: 350 }
    const [sx, sy] = project(v, 500, 700, p)
    const [a, b] = unproject(v, 500, 700, sx, sy)
    assert.ok(Math.abs(a - p.x) < 1e-6 && Math.abs(b - (mode === 'top' ? p.y : p.z)) < 1e-6, mode)
  }
})

test('the scale bar is a round length near the target width', () => {
  assert.deepEqual([niceScale(0.0036).ly, niceScale(0.0036).label], [20_000, '20,000 light-years'])
  assert.equal(niceScale(1).ly, 100)
  assert.equal(niceScale(0.09).ly, 1_000)
  const s = niceScale(0.05); assert.ok(Math.abs(s.px - 90) < 45)
})

test('the arms are four quarter-turn copies of one spiral, between the Sagittarius and Perseus arms there is room for the Sun', () => {
  assert.equal(ARMS.length, 4)
  for (let i = 1; i < 4; i++) assert.ok(Math.abs(ARMS[i].crossing / ARMS[i - 1].crossing - 1.38) < 1e-9)
  assert.ok(ARMS[1].crossing < SUN_GC_LY && SUN_GC_LY < ARMS[2].crossing)              // the Sun sits between Sagittarius and Perseus
  const pts = armPoints(ARMS[2].crossing)
  const radii = pts.map((p) => Math.hypot(p.x, p.y))
  assert.ok(radii.every((r, i) => i === 0 || r > radii[i - 1]), 'radius only grows outward')
  assert.ok(Math.abs(radii[0] - 6_500) < 1 && Math.abs(radii.at(-1)! - 48_000) < 1 && radii.at(-1)! < DISC_RADIUS_LY)
  const turns = Math.log(48_000 / 6_500) / (Math.log(1.38) / (Math.PI / 2)) / (2 * Math.PI)
  assert.ok(turns > 1.3 && turns < 1.8, `about one and a half turns, got ${turns}`)
  assert.ok(pts.some((p) => Math.abs(p.y) < 400 && Math.abs(p.x - ARMS[2].crossing) < 400), 'it crosses the Sun ray at its crossing radius')
  const spur = spurPoints(); assert.ok(spur.some((p) => dist(p, SUN) < 700))
})

test('the sample summary says how little of the galaxy the catalogues hold', () => {
  const mk = (id: string, kind: 'star' | 'host', d: number): MapStar => ({ id, name: id, kind, color: '#fff', p: { x: SUN_GC_LY - d, y: 0, z: 0 }, distLy: d, l: 0, b: 0 })
  const s = summarize([mk('a', 'star', 10), mk('b', 'star', 400), mk('c', 'host', 5_200)])
  assert.deepEqual([s.stars, s.hosts, s.farthestLy], [2, 1, 5_200])
  assert.ok(s.widthShare > 0.09 && s.widthShare < 0.11)                                 // 5,200 of 52,000
  assert.equal(summarize([]).farthestLy, 0)
})

test('tapping picks the nearest point within reach, and nothing when none is close', () => {
  const v = fitView('top', 400, 400, 5000)
  const mk = (id: string, y: number): MapStar => ({ id, name: id, kind: 'star', color: '#fff', p: { x: SUN_GC_LY, y, z: 0 }, distLy: Math.abs(y), l: 0, b: 0 })
  const pts = [mk('left', 1000), mk('right', -1000)]
  const [lx, ly] = project(v, 400, 400, pts[0].p)
  assert.equal(nearest(pts, v, 400, 400, lx + 3, ly + 2)?.id, 'left')
  assert.equal(nearest(pts, v, 400, 400, 200, 40), null)
})

import { SCALE_MAX, minScale, panBy, zoomAt } from '../src/lib/galaxymap.ts'
test('zoom keeps the point under the finger still; drag moves the map with the finger; zoom is limited', () => {
  for (const mode of ['top', 'side'] as const) {
    const v = fitView(mode, 400, 600)
    const world = { x: 20000, y: 5000, z: 300 }
    const [sx, sy] = project(v, 400, 600, world)
    const z = zoomAt(v, 400, 600, sx, sy, 3)
    const [sx2, sy2] = project(z, 400, 600, world)
    assert.ok(Math.abs(sx2 - sx) < 1e-6 && Math.abs(sy2 - sy) < 1e-6, `${mode}: the point stays put`)
    assert.ok(Math.abs(z.scale / v.scale - 3) < 1e-9)
    const moved = panBy(v, 30, -20)
    const [mx, my] = project(moved, 400, 600, world)
    assert.ok(Math.abs(mx - (sx + 30)) < 1e-6 && Math.abs(my - (sy - 20)) < 1e-6, `${mode}: the map follows the finger`)
  }
  const v = fitView('top', 400, 600)
  assert.equal(zoomAt(v, 400, 600, 200, 300, 1e9).scale, SCALE_MAX)
  assert.equal(zoomAt(v, 400, 600, 200, 300, 1e-9).scale, minScale(400, 600))
})
