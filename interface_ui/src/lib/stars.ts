/**
 * The star catalogue for the Ancient sky: 1,637 stars brighter than V = 5.0 from the HYG database v4.1
 * (Hipparcos + Yale Bright Star + Gliese; https://github.com/astronexus/HYG-Database, CC BY-SA 4.0), built by
 * `scripts/build_star_catalogue.py` into `src/data/stars.json`. Positions are J2000 (epoch 2000.0); proper motion is applied
 * linearly by `drift` for the year being viewed. The five registry stars (Sirius, Vega, Betelgeuse, Polaris, Thuban) come
 * from the database, which stays authoritative for their position; the catalogue supplies their proper motion.
 *
 * The JSON is loaded lazily (its own chunk) the first time the Ancient sky or a `find <star>` needs it.
 */

export const CATALOG_ATTRIBUTION = 'Star data: HYG database v4.1 (Hipparcos, Yale Bright Star, Gliese) · CC BY-SA 4.0'

export interface CatalogStar {
  /** Proper name upper-cased (`SIRIUS`), else `HIP<n>` (a few close companions have no Hipparcos number: `RA<deg>D<deg>`). */
  id: string
  /** Proper name, else Bayer/Flamsteed designation ("Gam Dra"), else "HIP 1234". */
  name: string
  proper: boolean
  ra: number
  dec: number
  vmag: number
  color: string
  /** Proper motion, mas/yr (pmra already includes cos δ, as in Hipparcos). */
  pmra: number
  pmdec: number
  /** Distance in light-years. */
  dist: number
  hip: number
  designation: string
}

export interface StarCatalog {
  stars: readonly CatalogStar[]
  byId: ReadonlyMap<string, CatalogStar>
  /** Proper names, for the command parser. */
  names: readonly string[]
  /** Resolve a user query: proper name, `HIP 32349`, or designation ("alp cma"). */
  lookup: (query: string) => CatalogStar | undefined
}

type RawRow = readonly [name: string, ra: number, dec: number, vmag: number, color: string, pmra: number, pmdec: number, dist: number, hip: number, designation: string]

/** Marker size for a star of apparent magnitude `vmag` (brighter = bigger, clamped). */
export function starSize(vmag: number): number {
  return Math.min(0.3, Math.max(0.07, 0.17 - 0.045 * vmag))
}

export function buildCatalog(rows: readonly RawRow[]): StarCatalog {
  const stars: CatalogStar[] = rows.map(([name, ra, dec, vmag, color, pmra, pmdec, dist, hip, designation]) => ({
    id: name ? name.toUpperCase() : hip ? `HIP${hip}` : `RA${ra.toFixed(3)}D${dec.toFixed(3)}`,
    name: name || designation || (hip ? `HIP ${hip}` : `Star at RA ${ra.toFixed(1)}°`),
    proper: !!name, ra, dec, vmag, color: `#${color}`, pmra, pmdec, dist, hip, designation,
  }))
  const byId = new Map<string, CatalogStar>()
  const byKey = new Map<string, CatalogStar>()
  for (const s of stars) {
    byId.set(s.id, s)
    byKey.set(s.id, s)
    if (s.hip) byKey.set(`HIP${s.hip}`, s)
    if (s.designation) byKey.set(s.designation.toUpperCase().replace(/\s+/g, ''), s)
  }
  return {
    stars, byId,
    names: stars.filter((s) => s.proper).map((s) => s.name),
    lookup: (q) => byKey.get(q.trim().toUpperCase().replace(/\s+/g, ' ')) ?? byKey.get(q.trim().toUpperCase().replace(/\s+/g, '')),
  }
}

let catalogPromise: Promise<StarCatalog> | null = null

export function loadCatalog(): Promise<StarCatalog> {
  catalogPromise ??= import('../data/stars.json')
    .then((m) => buildCatalog((m.default as unknown as { rows: RawRow[] }).rows))
    .catch((e) => { catalogPromise = null; throw e })
  return catalogPromise
}

const MAS_TO_RAD = Math.PI / 180 / 3600 / 1000

/**
 * Position (RA, Dec in degrees, J2000 frame) of a star in `year`, by linear proper motion from epoch 2000.0.
 * Done on the tangent plane of the unit sphere so it stays correct near the poles (RA/Dec arithmetic does not).
 * Ignores radial velocity and perspective change, which matter only over many tens of thousands of years.
 */
export function drift(ra: number, dec: number, pmra: number, pmdec: number, year: number): [ra: number, dec: number] {
  const t = year - 2000
  if (!t || (!pmra && !pmdec)) return [ra, dec]
  const a = (ra * Math.PI) / 180, d = (dec * Math.PI) / 180
  const ca = Math.cos(a), sa = Math.sin(a), cd = Math.cos(d), sd = Math.sin(d)
  const e = pmra * MAS_TO_RAD * t, n = pmdec * MAS_TO_RAD * t
  const x = cd * ca - sa * e - sd * ca * n
  const y = cd * sa + ca * e - sd * sa * n
  const z = sd + cd * n
  const r = Math.hypot(x, y, z)
  return [((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, (Math.asin(z / r) * 180) / Math.PI]
}

/** Familiar figures to orient by, as pairs of star ids (proper names upper-cased; registry stars share the same ids). */
export const ASTERISMS: readonly { name: string; lines: readonly (readonly [string, string])[] }[] = [
  { name: 'Orion', lines: [['BETELGEUSE', 'BELLATRIX'], ['BETELGEUSE', 'ALNITAK'], ['BELLATRIX', 'MINTAKA'], ['ALNITAK', 'ALNILAM'],
      ['ALNILAM', 'MINTAKA'], ['ALNITAK', 'SAIPH'], ['MINTAKA', 'RIGEL']] },
  { name: 'Big Dipper', lines: [['DUBHE', 'MERAK'], ['MERAK', 'PHECDA'], ['PHECDA', 'MEGREZ'], ['MEGREZ', 'DUBHE'], ['MEGREZ', 'ALIOTH'],
      ['ALIOTH', 'MIZAR'], ['MIZAR', 'ALKAID']] },
  { name: 'Southern Cross', lines: [['ACRUX', 'GACRUX'], ['MIMOSA', 'IMAI']] },
  { name: 'Cassiopeia', lines: [['CAPH', 'SCHEDAR'], ['SCHEDAR', 'CIH'], ['CIH', 'RUCHBAH'], ['RUCHBAH', 'SEGIN']] },
  { name: 'Summer Triangle', lines: [['VEGA', 'DENEB'], ['DENEB', 'ALTAIR'], ['ALTAIR', 'VEGA']] },
  { name: 'Winter Triangle', lines: [['BETELGEUSE', 'SIRIUS'], ['SIRIUS', 'PROCYON'], ['PROCYON', 'BETELGEUSE']] },
  { name: 'Scorpius', lines: [['GRAFFIAS', 'DSCHUBBA'], ['DSCHUBBA', 'ANTARES'], ['ANTARES', 'SHAULA']] },
]
