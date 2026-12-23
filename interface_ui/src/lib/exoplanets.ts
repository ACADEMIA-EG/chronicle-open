/**
 * Exoplanets, from the NASA Exoplanet Archive. Size, mass, orbit, temperature and distance are what the archive lists. Everything about what a
 * planet is MADE of is an ESTIMATE from its size and temperature, said plainly as such; only the few worlds in MEASURED have had their air actually read.
 */
export interface ExoPlanet {
  name: string; host: string; method: string; year: number | null; period: number | null; a: number | null; radius: number | null; mass: number | null
  density: number | null; eqt: number | null; insol: number | null; ly: number; ra: number; dec: number; teff: number | null; sptype: string; planets: number
}

export interface ExoHost { id: string; name: string; ra: number; dec: number; ly: number; teff: number | null; sptype: string; planets: ExoPlanet[] }

export interface ExoData { planets: ExoPlanet[]; hosts: ExoHost[]; byId: Map<string, ExoHost>; planetById: Map<string, ExoPlanet>; built: string }

interface Raw { built: string; methods: string[]; cols: string[]; rows: Array<Array<string | number | null>> }

const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '')

export const hostId = (host: string) => `EXO-${host.toUpperCase().replace(/\s+/g, '_')}`
export const planetId = (name: string) => `EXOP-${name.toUpperCase().replace(/\s+/g, '_')}`

export function parseExoplanets(raw: Raw): ExoData {
  const ix = Object.fromEntries(raw.cols.map((c, i) => [c, i])) as Record<string, number>
  const planets: ExoPlanet[] = raw.rows.map((r) => ({
    name: r[ix.name] as string, host: r[ix.host] as string, method: raw.methods[r[ix.method] as number] ?? 'Unknown', year: r[ix.year] as number | null,
    period: r[ix.period] as number | null, a: r[ix.a] as number | null, radius: r[ix.radius] as number | null, mass: r[ix.mass] as number | null,
    density: r[ix.density] as number | null, eqt: r[ix.eqt] as number | null, insol: r[ix.insol] as number | null, ly: r[ix.ly] as number, ra: r[ix.ra] as number,
    dec: r[ix.dec] as number, teff: r[ix.teff] as number | null, sptype: (r[ix.sptype] as string) || '', planets: (r[ix.planets] as number) || 1,
  }))
  const byId = new Map<string, ExoHost>()
  const planetById = new Map<string, ExoPlanet>()
  for (const p of planets) {
    const id = hostId(p.host)
    let h = byId.get(id)
    if (!h) { h = { id, name: p.host, ra: p.ra, dec: p.dec, ly: p.ly, teff: p.teff, sptype: p.sptype, planets: [] }; byId.set(id, h) }
    h.planets.push(p)
    planetById.set(planetId(p.name), p)
  }
  return { planets, hosts: [...byId.values()], byId, planetById, built: raw.built }
}

// ─── What kind of world is it (an estimate from size, mass and heat) ────────────────────────────────────────────────────
export type ExoClass = 'rocky' | 'super-earth' | 'water-world' | 'mini-neptune' | 'ice-giant' | 'gas-giant' | 'hot-jupiter' | 'giant' | 'unknown'

export interface ExoKind { kind: ExoClass; label: string; makeup: string; color: string }

const KINDS: Record<ExoClass, Omit<ExoKind, 'kind'>> = {
  rocky: { label: 'Rocky world', color: '#c9a87c', makeup: 'rock and metal, with at most a thin atmosphere' },
  'super-earth': { label: 'Super-Earth', color: '#9ccf8f', makeup: 'mostly rock and metal, possibly with a substantial atmosphere or ocean' },
  'water-world': { label: 'Possible water world', color: '#5aa9ff', makeup: 'rock with a great deal of water or ice, perhaps a deep ocean under a steamy or hazy sky' },
  'mini-neptune': { label: 'Mini-Neptune', color: '#8fd6e8', makeup: 'a rocky or icy core under a thick hydrogen and helium atmosphere' },
  'ice-giant': { label: 'Ice giant', color: '#4f7dff', makeup: 'hydrogen and helium over a deep layer of water, ammonia and methane' },
  'gas-giant': { label: 'Gas giant', color: '#e0b27a', makeup: 'mostly hydrogen and helium gas' },
  'hot-jupiter': { label: 'Hot Jupiter', color: '#ff7a45', makeup: 'a gas giant baked by its star: hydrogen and helium, possibly with clouds of rock vapour or glass' },
  giant: { label: 'Very large giant', color: '#ffb36b', makeup: 'a gas giant bigger than Jupiter, near the size where objects become brown dwarfs' },
  unknown: { label: 'Unknown type', color: '#aab4c8', makeup: 'too little is known to say' },
}

/** Radius in Earth radii; falls back on the mass when no radius is listed. */
function sizeOf(p: ExoPlanet): number | null {
  if (p.radius != null) return p.radius
  if (p.mass == null) return null
  return p.mass < 2 ? Math.cbrt(p.mass) : p.mass < 10 ? 1.4 * Math.pow(p.mass, 0.27) : p.mass < 130 ? 4 + (p.mass - 10) * 0.05 : 11
}

export function classify(p: ExoPlanet): ExoKind {
  const r = sizeOf(p)
  let kind: ExoClass
  if (r == null) kind = 'unknown'
  else if (r < 1.25) kind = 'rocky'
  else if (r < 1.75) kind = p.density != null && p.density >= 2 && p.density < 4 && (p.eqt ?? 999) < 700 ? 'water-world' : 'super-earth'
  else if (r < 2.7) kind = p.density != null && p.density >= 4.5 ? 'super-earth' : p.density != null && p.density >= 1.5 && (p.eqt ?? 999) < 600 ? 'water-world' : 'mini-neptune' // dense = rock, not gas
  else if (r < 6) kind = 'ice-giant'
  else if (r < 22) kind = (p.period != null && p.period < 10) || (p.eqt ?? 0) > 1300 ? 'hot-jupiter' : 'gas-giant' // hot Jupiters are often inflated well past Jupiter's width
  else kind = 'giant'
  return { kind, ...KINDS[kind] }
}

/** Could liquid water exist on the surface of a rocky world here? An estimate from the heat received; it also depends on an atmosphere we cannot see. */
export type WaterZone = 'possible' | 'giant-in-zone' | 'too-hot' | 'too-cold' | 'unknown'

export function waterZone(p: ExoPlanet): WaterZone {
  const heat = p.insol != null ? (p.insol < 0.25 ? 'cold' : p.insol > 1.5 ? 'hot' : 'ok') : p.eqt != null ? (p.eqt < 200 ? 'cold' : p.eqt > 320 ? 'hot' : 'ok') : null
  if (heat == null) return 'unknown'
  if (heat === 'cold') return 'too-cold'
  if (heat === 'hot') return 'too-hot'
  const r = sizeOf(p)
  return r != null && r > 2.7 ? 'giant-in-zone' : 'possible'
}

export const WATER_TEXT: Record<WaterZone, string> = {
  possible: 'In the temperate zone, so liquid water on the surface is possible if it has the right atmosphere (an estimate: nobody has seen).',
  'giant-in-zone': 'In the temperate zone, but a giant has no surface; any large moons could be a different story.',
  'too-hot': 'Too hot for liquid water on the surface.',
  'too-cold': 'Too cold for liquid water on the surface (water would be ice).',
  unknown: 'Not enough is known about its heat to say.',
}

/** The few worlds whose air has actually been read (JWST and Hubble, 2010s to 2024), as plain summaries. Always shown apart from the estimates. */
export const MEASURED: Record<string, { found: string; note: string }> = {
  'WASP-39 b': { found: 'carbon dioxide, water vapour, sodium and potassium; sulphur dioxide made by sunlight', note: 'JWST, 2022–23: the first clear carbon dioxide in an exoplanet’s air' },
  'WASP-96 b': { found: 'water vapour and sodium, with clouds', note: 'JWST, 2022' },
  'WASP-107 b': { found: 'water vapour, carbon dioxide and sulphur dioxide, with very little methane', note: 'JWST, 2023–24' },
  'K2-18 b': { found: 'methane and carbon dioxide', note: 'JWST, 2023: a hint of a gas called dimethyl sulphide is disputed' },
  'HD 189733 b': { found: 'water vapour, carbon dioxide and carbon monoxide; hydrogen sulphide reported', note: 'Hubble and JWST' },
  'HD 209458 b': { found: 'sodium, water vapour and carbon monoxide, with hydrogen streaming away', note: 'Hubble and ground telescopes' },
  'TRAPPIST-1 b': { found: 'no thick atmosphere (probably bare rock)', note: 'JWST, 2023: its dayside is about 500 K' },
  '55 Cnc e': { found: 'possibly a thick atmosphere rich in carbon monoxide or carbon dioxide over a lava surface', note: 'JWST, 2024: tentative' },
  'GJ 1214 b': { found: 'no clear molecules: thick clouds or haze', note: 'Hubble and JWST' },
  'WASP-43 b': { found: 'water vapour, with thick clouds on the night side', note: 'Hubble and JWST' },
}

// ─── Names ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A planet or host star named by `text` ("Kepler-186 f", "trappist 1", "proxima cen b"), else null. */
export function findExo(data: ExoData, text: string): { host: ExoHost; planet: ExoPlanet | null } | null {
  const q = norm(text).replace('centauri', 'cen') // the archive abbreviates it
  if (q.length < 3) return null
  for (const p of data.planets) if (norm(p.name) === q) return { host: data.byId.get(hostId(p.host))!, planet: p }
  for (const h of data.hosts) if (norm(h.name) === q) return { host: h, planet: null }
  return null
}

// ─── Looks and positions ────────────────────────────────────────────────────────────────────────────────────────────────
/** A star's colour from its surface temperature (a blackbody-like ramp from red dwarfs to blue giants). */
export function starColor(teff: number | null): string {
  const t = teff ?? 5500
  return t < 3500 ? '#ff9a6b' : t < 4500 ? '#ffb877' : t < 5500 ? '#ffd9a0' : t < 6500 ? '#fff4e0' : t < 8500 ? '#dfe8ff' : '#b8ceff'
}

/** Orbit radius in scene units from the distance in AU: log-compressed so a hot Jupiter and a far giant share one picture. */
export function orbitRadius(aAu: number | null): number {
  const a = aAu ?? 0.1
  return 0.4 * (1 + 1.6 * Math.log10(1 + a / 0.03))
}

/** Colour multiplier for a star's magma surface: red dwarfs are redder, hot stars bluer. */
export function starTint(teff: number | null): [number, number, number] {
  const t = teff ?? 5800
  return t < 3500 ? [1.0, 0.55, 0.38] : t < 4500 ? [1.0, 0.75, 0.52] : t < 5500 ? [1.0, 0.9, 0.72] : t < 6500 ? [1.0, 1.0, 0.95] : t < 8500 ? [0.82, 0.92, 1.12] : [0.7, 0.82, 1.25]
}

export function planetSize(radiusEarth: number | null): number {
  return 0.045 + 0.06 * Math.log10(1 + (radiusEarth ?? 2))
}

/** Time-lapse angular speed (radians per second of scene time): short orbits go round fast. */
export function orbitSpeed(periodDays: number | null): number {
  return 1.2 / Math.pow(Math.max(periodDays ?? 30, 0.3), 0.6)
}

export function orbitPhase(name: string): number {
  let h = 2166136261
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619)
  return ((h >>> 0) % 6283) / 1000
}

/** Offset of a planet from its star at scene time t (the star at the origin of its own little system). */
export function planetOffset(p: ExoPlanet, t: number): { x: number; y: number; z: number } {
  return orbitPoint(orbitRadius(p.a), orbitPhase(p.name) + t * orbitSpeed(p.period))
}

/** Orbits are drawn tilted toward the viewer so a system never reads edge-on. */
const ORBIT_TILT = 0.55
export function orbitPoint(r: number, th: number): { x: number; y: number; z: number } {
  return { x: Math.cos(th) * r, y: Math.sin(th) * r * Math.sin(ORBIT_TILT), z: Math.sin(th) * r * Math.cos(ORBIT_TILT) }
}

/** How far the camera should sit to frame a whole system: three and a half times its outermost orbit. */
export function systemFlyDistance(planets: readonly ExoPlanet[]): number {
  return Math.max(2, Math.max(...planets.map((p) => orbitRadius(p.a)), 0.5) * 3.6)
}

/** The rows of the details card for a planet. */
export function planetRows(p: ExoPlanet): Array<[string, string]> {
  const k = classify(p)
  const rows: Array<[string, string]> = [['Kind (estimate)', k.label]]
  if (p.radius != null) rows.push(['Size', `${p.radius.toFixed(p.radius < 10 ? 2 : 1)} × Earth's width`])
  if (p.mass != null) rows.push(['Mass', p.mass >= 318 ? `${(p.mass / 318).toFixed(2)} × Jupiter` : `${p.mass.toFixed(p.mass < 10 ? 2 : 1)} × Earth`])
  if (p.density != null) rows.push(['Density', `${p.density.toFixed(1)} g/cm³`])
  if (p.eqt != null) rows.push(['Temperature', `about ${Math.round(p.eqt)} K (${Math.round(p.eqt - 273)} °C), from its star's heat`])
  if (p.period != null) rows.push(['Year', p.period < 2 ? `${(p.period * 24).toFixed(1)} hours` : p.period < 400 ? `${p.period.toFixed(1)} days` : `${(p.period / 365.25).toFixed(1)} years`])
  if (p.a != null) rows.push(['From its star', `${p.a.toFixed(p.a < 1 ? 3 : 2)} AU (Earth = 1)`])
  rows.push(['Star', `${p.host}${p.sptype ? `, type ${p.sptype}` : ''}${p.teff ? `, ${Math.round(p.teff).toLocaleString()} K` : ''}`])
  rows.push(['Distance', `${Math.round(p.ly).toLocaleString()} light-years`])
  rows.push(['Found', `${p.year ?? 'unknown'}, by ${p.method.toLowerCase()}`])
  return rows
}

/** The note under a planet: liquid-water estimate, then measured air if any, else the typical makeup (clearly an estimate). */
export function planetBlurb(p: ExoPlanet): string {
  const k = classify(p)
  const water = WATER_TEXT[waterZone(p)]
  const m = MEASURED[p.name]
  const air = m ? `MEASURED air: ${m.found}. (${m.note}.)` : `Its air has not been measured. Worlds of this kind are typically ${k.makeup}: an estimate, not a measurement.`
  return `${water} ${air}`
}
