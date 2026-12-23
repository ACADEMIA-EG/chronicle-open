/**
 * A Gaia star-density layer for the Milky Way map: how many Gaia DR3 stars with a good distance lie in each 500-light-year square of the galactic plane
 * around the Sun (scripts/build_gaia_density.py). The data are counts from a random sample of Gaia's ~1.8 billion sources, scaled up; never individual stars.
 *
 * What it is NOT: the shape of the galaxy. Gaia only measures distances well to a few thousand light-years, dust hides the plane beyond that, and the Sun sits
 * in the middle of the data, so the patch is round and bright near us because that is where we can see, not because the galaxy is.
 */
import raw from '../data/gaia_density.json' with { type: 'json' }
import { SUN_GC_LY } from './galaxymap.ts'

interface Raw { source: string; built: string; cellLy: number; extentLy: number; sample: number; total: number; sampled: number; cells: Array<[number, number, number]> }
const D = raw as unknown as Raw

export const GAIA = { source: D.source, built: D.built, cellLy: D.cellLy, extentLy: D.extentLy, sample: D.sample, total: D.total, sampled: D.sampled, cellCount: D.cells.length }
/** Gaia stars (with a distance good to ~20%) estimated across the whole patch: sampled count scaled up by TOTAL / SAMPLE. */
export const GAIA_ESTIMATED_STARS = Math.round((D.sampled * D.total) / D.sample)

/** Estimated stars in a cell. */
export const cellStars = (n: number): number => (n * D.total) / D.sample

/** Where a cell sits in the galaxy-centred frame (x toward the Sun's side, y along l = 90°): its two opposite corners in light-years. */
export function cellBounds(ix: number, iy: number): { x0: number; x1: number; y0: number; y1: number } {
  const c = D.cellLy
  // heliocentric X = ix·c … (ix+1)·c becomes galaxy x = SUN − X
  return { x0: SUN_GC_LY - (ix + 1) * c, x1: SUN_GC_LY - ix * c, y0: iy * c, y1: (iy + 1) * c }
}

/** Log colour ramp for a cell: dark blue (few) → teal → pale yellow (many); alpha rises with density so sparse cells fade into the background. */
export function densityColor(n: number, max: number): [number, number, number, number] {
  if (n <= 0 || max <= 0) return [0, 0, 0, 0]
  const t = Math.min(1, Math.log1p(n) / Math.log1p(max))
  const r = Math.round(40 + 215 * t ** 1.6), g = Math.round(70 + 170 * t), b = Math.round(150 + 40 * (1 - t) - 60 * t ** 2)
  return [r, g, b, Math.round(255 * (0.15 + 0.7 * t))]
}

const MAX = Math.max(...D.cells.map((c) => c[2]))
let image: HTMLCanvasElement | null = null

/** A small canvas (one pixel per cell) of the density, for drawing scaled and smoothed. Null outside a browser. */
export function densityImage(): HTMLCanvasElement | null {
  if (image) return image
  if (typeof document === 'undefined') return null
  const half = D.extentLy / D.cellLy, side = half * 2
  const cv = document.createElement('canvas'); cv.width = side; cv.height = side
  const g = cv.getContext('2d'); if (!g) return null
  const img = g.createImageData(side, side)
  for (const [ix, iy, n] of D.cells) {
    // pixel column = iy + half, row = ix + half  (top-left origin; the map draws it between cellBounds' extremes)
    const [r, gr, b, a] = densityColor(n, MAX), i = ((ix + half) * side + (iy + half)) * 4
    img.data[i] = r; img.data[i + 1] = gr; img.data[i + 2] = b; img.data[i + 3] = a
  }
  g.putImageData(img, 0, 0)
  image = cv
  return cv
}
