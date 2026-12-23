/**
 * The Milky Way map: where the stars and planet-host stars in our catalogues really sit in the galaxy, drawn on a map of the whole disc.
 *
 * What is real: the positions of the catalogued stars (direction and distance, converted to galactic coordinates), the Sun's place, the
 * galactic centre's direction and distance. What is NOT: the spiral arms, the bar and the glow are an ARTIST'S IMPRESSION (arm names and positions
 * are approximate), and no catalogue here holds more than a speck of the galaxy's hundreds of billions of stars, so the sample is only ever a small
 * cluster round the Sun. The map says so in words.
 *
 * Frame: galactic Cartesian, light-years, centred on the galactic centre. +x runs from the centre toward the Sun's side (the Sun is at x = SUN_GC_LY),
 * +y is the direction of the Sun's motion (galactic longitude 90°), +z is toward the north galactic pole.
 */
import { toGalactic } from './measure.ts'

export const SUN_GC_LY = 26_000
export const DISC_RADIUS_LY = 52_000          // the visible disc is about 100,000 light-years across
export const DISC_THICKNESS_LY = 1_000        // the thin disc is about 1,000 light-years thick

export interface GPoint { x: number; y: number; z: number }

/** A star's position in the galaxy-centred frame, from its sky direction (J2000, degrees) and its distance from the Sun (light-years). */
export function galacticPosition(raDeg: number, decDeg: number, distLy: number): GPoint {
  const { l, b } = toGalactic(raDeg, decDeg)
  const L = (l * Math.PI) / 180, B = (b * Math.PI) / 180
  // heliocentric: X toward the galactic centre (l = 0), Y toward l = 90°, Z toward the north galactic pole
  const X = distLy * Math.cos(B) * Math.cos(L), Y = distLy * Math.cos(B) * Math.sin(L), Z = distLy * Math.sin(B)
  return { x: SUN_GC_LY - X, y: Y, z: Z }
}

/** A point from galactic longitude/latitude (degrees) and distance (light-years), in the galaxy-centred frame. */
export function galacticFromLB(lDeg: number, bDeg: number, distLy: number): GPoint {
  const L = (lDeg * Math.PI) / 180, B = (bDeg * Math.PI) / 180
  return { x: SUN_GC_LY - distLy * Math.cos(B) * Math.cos(L), y: distLy * Math.cos(B) * Math.sin(L), z: distLy * Math.sin(B) }
}

export type MapMode = 'top' | 'side'

export interface MapView {
  mode: MapMode
  /** The world point at the middle of the screen (light-years, galaxy-centred). */
  cx: number
  cy: number
  /** Pixels per light-year. */
  scale: number
}

/**
 * World → screen. Top view: the galaxy seen from above the north pole with the centre up from the Sun (Sun low, galactic longitude 90° to the left).
 * Side view: edge-on, centre on the left of the Sun, north up.
 */
export function project(v: MapView, w: number, h: number, p: GPoint): [number, number] {
  if (v.mode === 'top') return [w / 2 + (-(p.y) - v.cx) * v.scale, h / 2 + (p.x - v.cy) * v.scale]
  return [w / 2 + (p.x - v.cx) * v.scale, h / 2 - (p.z - v.cy) * v.scale]
}

/** Screen → the two world coordinates the view shows: [x, y] in the top view, [x, z] in the side view. */
export function unproject(v: MapView, w: number, h: number, sx: number, sy: number): [number, number] {
  if (v.mode === 'top') return [(sy - h / 2) / v.scale + v.cy, -(((sx - w / 2) / v.scale) + v.cx)]
  return [(sx - w / 2) / v.scale + v.cx, -((sy - h / 2) / v.scale) + v.cy]
}

/** The view that shows the whole disc with a little margin, or the Sun's neighbourhood out to `radiusLy`. */
export function fitView(mode: MapMode, w: number, h: number, radiusLy = DISC_RADIUS_LY * 1.08, onSun = radiusLy < DISC_RADIUS_LY * 0.5): MapView {
  const span = Math.max(1, Math.min(w, h))
  // the Sun is the middle of a neighbourhood view; the galactic centre is the middle of the whole-galaxy view
  const near = onSun
  if (mode === 'top') return { mode, cx: 0, cy: near ? SUN_GC_LY : 0, scale: span / (2 * radiusLy) }
  return { mode, cx: near ? SUN_GC_LY : 0, cy: 0, scale: span / (2 * radiusLy) }
}

/** A round length for the scale bar (1, 2 or 5 times a power of ten) that is about `targetPx` wide. */
export function niceScale(pxPerLy: number, targetPx = 90): { ly: number; px: number; label: string } {
  const raw = targetPx / pxPerLy
  const pow = Math.pow(10, Math.floor(Math.log10(raw)))
  const ly = [1, 2, 5, 10].map((m) => m * pow).reduce((best, c) => (Math.abs(c - raw) < Math.abs(best - raw) ? c : best))
  return { ly, px: ly * pxPerLy, label: `${ly.toLocaleString('en-US')} light-years` }
}

// ─── The artist's impression: arms ─────────────────────────────────────────────────────────────────────────────────────
/** Four logarithmic spiral arms, each a quarter turn from the next (radius grows 1.38 times per quarter turn: a pitch of about 11.6°). Approximate. */
const ARM_STEP = 1.38
const ARM_K = Math.log(ARM_STEP) / (Math.PI / 2)
/** Where each arm crosses the line from the galactic centre through the Sun (light-years from the centre): about 16,500, 22,800, 31,500 and 43,500. */
export const ARMS = [
  { name: 'Scutum-Centaurus', crossing: 16_500 },
  { name: 'Sagittarius', crossing: 16_500 * ARM_STEP },
  { name: 'Perseus', crossing: 16_500 * ARM_STEP ** 2 },
  { name: 'Outer', crossing: 16_500 * ARM_STEP ** 3 },
] as const

/** Each arm starts near the ends of the bar and fades out toward the rim: about one and a half turns, as in the usual pictures. */
export const ARM_INNER_LY = 6_500
export const ARM_OUTER_LY = 48_000

/** An arm as points (top view, galaxy-centred). φ runs counter-clockwise from the Sun's direction, the way trailing arms wind out. */
export function armPoints(crossing: number, steps = 160, innerLy = ARM_INNER_LY, outerLy = ARM_OUTER_LY): GPoint[] {
  const out: GPoint[] = []
  const phiMin = Math.log(innerLy / crossing) / ARM_K, phiMax = Math.log(outerLy / crossing) / ARM_K
  for (let i = 0; i <= steps; i++) {
    const phi = phiMin + ((phiMax - phiMin) * i) / steps
    const r = crossing * Math.exp(ARM_K * phi)
    // φ = 0 is the ray from the centre through the Sun (+x); counter-clockwise as seen from the north pole is toward -y on this frame's top view
    out.push({ x: r * Math.cos(phi), y: -r * Math.sin(phi), z: 0 })
  }
  return out
}

/** The short local spur the Sun sits in, between the Sagittarius and Perseus arms. */
export function spurPoints(steps = 24): GPoint[] {
  const out: GPoint[] = []
  for (let i = 0; i <= steps; i++) {
    const phi = -0.2 + (0.4 * i) / steps
    const r = SUN_GC_LY * Math.exp(ARM_K * phi)
    out.push({ x: r * Math.cos(phi), y: -r * Math.sin(phi), z: 0 })
  }
  return out
}

/** The central bar: an ellipse about 9,000 light-years long, its near end about 27° toward the Sun's side of the Sun-centre line (approximate). */
export const BAR = { halfLengthLy: 9_000, halfWidthLy: 2_400, angleDeg: 27 }

// ─── The real sample ───────────────────────────────────────────────────────────────────────────────────────────────────
export interface MapStar { id: string; name: string; kind: 'star' | 'host' | 'maser'; color: string; p: GPoint; distLy: number; l: number; b: number; /** For measured arm tracers: the arm's name. */ arm?: string }

export interface SampleSummary { stars: number; hosts: number; masers: number; farthestLy: number; widthShare: number }

/** What the sample covers, in numbers for the footnote: how many points, the farthest one's distance, and its share of the disc's width. */
export function summarize(points: readonly MapStar[]): SampleSummary {
  const farthest = points.reduce((m, s) => Math.max(m, s.distLy), 0)
  return { stars: points.filter((s) => s.kind === 'star').length, hosts: points.filter((s) => s.kind === 'host').length, masers: points.filter((s) => s.kind === 'maser').length, farthestLy: farthest, widthShare: farthest / DISC_RADIUS_LY }
}

/** The point nearest to a screen position within `maxPx`, or null. */
export function nearest(points: readonly MapStar[], v: MapView, w: number, h: number, sx: number, sy: number, maxPx = 16): MapStar | null {
  let best: MapStar | null = null, bestD = maxPx * maxPx
  for (const s of points) {
    const [px, py] = project(v, w, h, s.p)
    const d = (px - sx) ** 2 + (py - sy) ** 2
    if (d < bestD) { bestD = d; best = s }
  }
  return best
}

/** The nearest scale limits: out far enough to see the whole disc comfortably, in far enough to separate the closest stars (60 px per light-year). */
export const SCALE_MAX = 60
export const minScale = (w: number, h: number): number => fitView('top', w, h, DISC_RADIUS_LY * 1.6).scale

/** Zoom by `factor` keeping the world point under (sx, sy) where it is. */
export function zoomAt(v: MapView, w: number, h: number, sx: number, sy: number, factor: number): MapView {
  const scale = Math.min(SCALE_MAX, Math.max(minScale(w, h), v.scale * factor))
  const [a, b] = unproject(v, w, h, sx, sy)
  return v.mode === 'top'
    ? { ...v, scale, cx: -b - (sx - w / 2) / scale, cy: a - (sy - h / 2) / scale }
    : { ...v, scale, cx: a - (sx - w / 2) / scale, cy: b + (sy - h / 2) / scale }
}

/** Slide the view by a drag of (dx, dy) screen pixels. */
export function panBy(v: MapView, dx: number, dy: number): MapView {
  return v.mode === 'top' ? { ...v, cx: v.cx - dx / v.scale, cy: v.cy - dy / v.scale } : { ...v, cx: v.cx - dx / v.scale, cy: v.cy + dy / v.scale }
}
