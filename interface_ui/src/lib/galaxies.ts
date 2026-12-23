/** Helpers for the galaxy catalogue: where to draw each one, how to find one by name, and how to say how far away it is. */
import { GALAXIES, type Galaxy } from '../data/galaxies.ts'
import { starScenePosition } from './skymath.ts'
import type * as THREE from 'three'

const norm = (t: string) => t.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

const INDEX = new Map<string, Galaxy>()
for (const g of GALAXIES) for (const a of [g.name, ...g.aliases]) INDEX.set(norm(a), g)

/** A galaxy named exactly by `text` ("Andromeda", "M31", "the Whirlpool"), else null. */
export function findGalaxy(text: string): Galaxy | null {
  const q = norm(text).replace(/^the /, '').replace(/ galaxy$/, '')
  return INDEX.get(q) ?? INDEX.get(`${q} galaxy`) ?? null
}

/** Scene position: true direction, distance on the same log scale as the stars (a million light-years sits beyond the 1,000 light-year ring). */
export function galaxyPosition(g: Galaxy, out?: THREE.Vector3): THREE.Vector3 {
  return starScenePosition(g.ra, g.dec, g.mly * 1e6, out)
}

export function formatDistance(mly: number): string {
  if (mly < 1) return `${Math.round(mly * 1000)} thousand light-years`
  if (mly >= 1000) return `${(mly / 1000).toFixed(mly >= 10000 ? 1 : 2).replace(/\.?0+$/, '')} billion light-years`
  return `${mly < 10 ? mly.toFixed(1).replace(/\.0$/, '') : Math.round(mly)} million light-years`
}

export function formatSize(kly: number): string {
  return kly >= 1000 ? `${(kly / 1000).toFixed(1).replace(/\.0$/, '')} million light-years across` : `${kly < 10 ? kly : Math.round(kly)} thousand light-years across`
}

/** The line shown under a selected galaxy's name. */
export function galaxyType(g: Galaxy): string {
  return `GALAXY · ${g.kind} · ${formatDistance(g.mly)}`
}

/** Pixel size of the soft glow drawn for a galaxy: bigger objects are bigger, but every one stays findable. */
export function galaxyPx(g: Galaxy): number {
  if (g.survey) return Math.max(7, Math.min(20, 6 + 5 * Math.log10(Math.max(g.kly, 1))))   // thousands of these: small, so the named ones stay the stars of the show
  return Math.max(20, Math.min(64, (16 + 14 * Math.log10(Math.max(g.kly, 1))) * (g.kly >= 1000 ? 0.75 : 1)))
}

export function galaxyColor(g: Galaxy): string {
  switch (g.kind) {
    case 'elliptical': case 'lenticular': return '#ffd9a0'
    case 'irregular': case 'dwarf': return '#9fd0ff'
    case 'starburst': case 'merger': return '#ff9fd0'
    case 'ring': return '#a0f0ff'
    case 'radio galaxy': return '#ffa070'
    case 'cluster': return '#ffcc88'
    case 'quasar': return '#ffffff'
    default: return '#b4ccff'
  }
}

/** Width of a galaxy's disc in scene units: big enough to be worth flying to, on a log scale of its real size. */
export function galaxyDiscSize(g: Galaxy): number {
  return g.kind === 'quasar' ? 3.2 : Math.max(1.6, 1.2 + 2.3 * Math.log10(Math.max(g.kly, 1)))
}

/** How far the camera stops when flying to a galaxy: close enough that its disc fills the view. */
export function galaxyFlyDistance(g: Galaxy): number {
  return galaxyDiscSize(g) * 1.5
}

/** Angle between our line of sight and the galaxy's axis, in degrees (0 = seen face-on, 90 = edge-on); real values where well known, else a stable guess. */
const KNOWN_INCLINATION: Record<string, number> = {
  'GAL-M31': 77, 'GAL-M33': 54, 'GAL-M81': 58, 'GAL-M51': 22, 'GAL-M101': 18, 'GAL-M74': 7, 'GAL-M83': 24, 'GAL-M104': 84, 'GAL-NGC891': 89, 'GAL-NGC4565': 88,
  'GAL-NGC4631': 86, 'GAL-M82': 80, 'GAL-NGC1300': 30, 'GAL-NGC1365': 40, 'GAL-M64': 60, 'GAL-M63': 55, 'GAL-NGC253': 78, 'GAL-NGC3115': 85, 'GAL-CARTWHEEL': 30, 'GAL-HOAG': 10,
}
export function galaxyInclination(g: Galaxy, hash01: number): number {
  if (g.axis != null) return (Math.acos(Math.min(1, Math.max(g.axis, 0.08))) * 180) / Math.PI   // a flat disc looks as thin as it is tilted
  return KNOWN_INCLINATION[g.id] ?? 15 + 60 * hash01
}

/** The order of the guided tour: a few of the most beautiful and most telling, near to far. */
export const GALAXY_TOUR = ['GAL-LMC', 'GAL-M31', 'GAL-M33', 'GAL-M81', 'GAL-M51', 'GAL-M104', 'GAL-M101', 'GAL-NGC4038', 'GAL-NGC1365', 'GAL-CENA', 'GAL-M87', 'GAL-CARTWHEEL',
  'GAL-CYGNUS-A', 'GAL-COMA', 'GAL-3C273', 'GAL-JADES-Z14'] as const
