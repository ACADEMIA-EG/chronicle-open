/**
 * The workspace's controls: which layers are drawn, which measuring instruments are on, and the presets that switch several at once.
 * Pure data and rules (no DOM) so they are unit-tested; the page keeps them in this browser's localStorage.
 */
import type { Shell } from './orbit'
import type { RealPoint } from './measure'

export interface Layers {
  // our solar system
  sun: boolean; planets: boolean; moons: boolean; spacecraft: boolean
  // beyond it
  stars: boolean; exoplanets: boolean; galaxies: boolean; milkyway: boolean; vectors: boolean
  // live Earth
  quakes: boolean; hazards: boolean; heat: boolean; weather: boolean
}
export type LayerKey = keyof Layers

export interface Instruments {
  axes: boolean
  axesFrame: 'equatorial' | 'ecliptic'
  /** RA/Dec lines on the sky, and the great circles that matter. Directions only: they say nothing about distance. */
  skyGrid: boolean
  celestialEquator: boolean
  ecliptic: boolean
  galacticPlane: boolean
  /** A ring per planet at its (schematic) orbit, labelled with the planet's real distance. */
  orbitRings: boolean
  /** The straight line between the two pinned objects. */
  measureLine: boolean
}

export const LAYER_GROUPS: Array<{ title: string; items: Array<{ key: LayerKey; label: string; hint: string }> }> = [
  { title: 'Solar system', items: [
    { key: 'sun', label: 'Sun', hint: 'The Sun, with its corona' },
    { key: 'planets', label: 'Planets', hint: 'The eight planets (orbits are schematic, not to scale)' },
    { key: 'moons', label: 'Moons', hint: 'Luna and the seven big moons of Jupiter, Saturn and Neptune' },
    { key: 'spacecraft', label: 'Spacecraft', hint: 'The ISS and the James Webb Space Telescope' },
  ] },
  { title: 'Beyond the Sun', items: [
    { key: 'stars', label: 'Bright stars', hint: 'About 1,600 stars in their true directions; distance is compressed on a log scale' },
    { key: 'exoplanets', label: 'Exoplanet systems', hint: 'About 4,800 stars known to have planets; tap one to open its system' },
    { key: 'galaxies', label: 'Galaxies', hint: 'Named galaxies plus about 3,300 from the OpenNGC survey' },
    { key: 'milkyway', label: 'Milky Way band', hint: 'The glow of our own galaxy in its true place on the sky' },
    { key: 'vectors', label: 'Links to nearest', hint: 'Lines from the selected object to its three nearest neighbours' },
  ] },
  { title: 'Live Earth', items: [
    { key: 'quakes', label: 'Earthquakes', hint: 'USGS + EMSC, plotted at depth' },
    { key: 'hazards', label: 'World hazards', hint: 'Cyclones, floods, volcanoes, drought, wildfire (GDACS)' },
    { key: 'heat', label: 'Heat from space', hint: 'New heat sources seen by NASA FIRMS' },
    { key: 'weather', label: 'Weather stations', hint: 'Surface weather and air quality at 43 stations' },
  ] },
]

export const ALL_ON: Layers = { sun: true, planets: true, moons: true, spacecraft: true, stars: true, exoplanets: false, galaxies: true, milkyway: true, vectors: true,
  quakes: true, hazards: true, heat: true, weather: true }
export const NO_INSTRUMENTS: Instruments = { axes: false, axesFrame: 'equatorial', skyGrid: false, celestialEquator: false, ecliptic: false, galacticPlane: false, orbitRings: false, measureLine: true }

export const SHELLS_ALL: Record<Shell, boolean> = { LEO: true, MEO: true, GEO: true, HEO: true }

export interface Preset { name: string; hint: string; layers: Partial<Layers>; instruments?: Partial<Instruments> }

const OFF_BEYOND: Partial<Layers> = { stars: false, exoplanets: false, galaxies: false, milkyway: false, vectors: false }
export const PRESETS: Preset[] = [
  { name: 'Solar system', hint: 'The Sun, planets and moons, with orbit rings and a ruler', layers: { ...OFF_BEYOND, sun: true, planets: true, moons: true, spacecraft: true },
    instruments: { orbitRings: true, axes: false, skyGrid: false } },
  { name: 'Deep space', hint: 'Stars, exoplanet systems, galaxies and the Milky Way, with the sky grid', layers: { sun: true, planets: false, moons: false, spacecraft: false, stars: true, exoplanets: true, galaxies: true, milkyway: true, vectors: true },
    instruments: { skyGrid: true, galacticPlane: true, orbitRings: false } },
  { name: 'Earth watch', hint: 'Only what is live on the planet: quakes, hazards, heat, weather, and the ISS', layers: { ...OFF_BEYOND, sun: false, planets: false, moons: false, spacecraft: true, quakes: true, hazards: true, heat: true, weather: true } },
  { name: 'Clean', hint: 'Almost nothing drawn: planets and the Sun only', layers: { ...OFF_BEYOND, sun: true, planets: true, moons: false, spacecraft: false }, instruments: { axes: false, skyGrid: false, orbitRings: false } },
  { name: 'Everything', hint: 'Every layer on', layers: { ...ALL_ON, exoplanets: true }, instruments: {} },
]

export function applyPreset(p: Preset, layers: Layers, instruments: Instruments): { layers: Layers; instruments: Instruments } {
  return { layers: { ...layers, ...p.layers }, instruments: { ...instruments, ...(p.instruments ?? {}) } }
}

/** True when `layers` is exactly what the preset sets (so the page can show which preset is active). */
export const presetMatches = (p: Preset, layers: Layers): boolean => (Object.entries(p.layers) as Array<[LayerKey, boolean]>).every(([k, v]) => layers[k] === v)

// ─── Which objects belong to which layer ─────────────────────────────────────────────────────────────────────────────────
const PLANET_IDS = new Set(['MERCURY', 'VENUS', 'EARTH', 'MARS', 'JUPITER', 'SATURN', 'URANUS', 'NEPTUNE'])
const MOON_IDS = new Set(['LUNA', 'IO', 'EUROPA', 'GANYMEDE', 'CALLISTO', 'TITAN', 'ENCELADUS', 'TRITON'])
const CRAFT_IDS = new Set(['ISS', 'JWST'])

/** The layer a registry/scene node id belongs to (null = always drawn, e.g. unknown ids). */
export function layerOfNode(id: string): LayerKey | null {
  const u = id.toUpperCase()
  if (u === 'SOL') return 'sun'
  if (PLANET_IDS.has(u)) return 'planets'
  if (MOON_IDS.has(u)) return 'moons'
  if (CRAFT_IDS.has(u)) return 'spacecraft'
  return null
}

// ─── Saving ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface WorkspaceState { layers: Layers; instruments: Instruments; shells: Record<Shell, boolean>; groupsOff: string[] }
export const DEFAULT_STATE: WorkspaceState = { layers: ALL_ON, instruments: NO_INSTRUMENTS, shells: SHELLS_ALL, groupsOff: [] }

const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)

/** Read a saved state defensively: unknown keys are dropped, wrong types fall back to the defaults. */
export function parseState(raw: string | null): WorkspaceState {
  try {
    const j = raw ? JSON.parse(raw) : null
    if (!j || typeof j !== 'object') return DEFAULT_STATE
    const layers = Object.fromEntries((Object.keys(ALL_ON) as LayerKey[]).map((k) => [k, bool(j.layers?.[k], ALL_ON[k])])) as unknown as Layers
    const ins = j.instruments ?? {}
    const instruments: Instruments = {
      axes: bool(ins.axes, false), axesFrame: ins.axesFrame === 'ecliptic' ? 'ecliptic' : 'equatorial', skyGrid: bool(ins.skyGrid, false), celestialEquator: bool(ins.celestialEquator, false),
      ecliptic: bool(ins.ecliptic, false), galacticPlane: bool(ins.galacticPlane, false), orbitRings: bool(ins.orbitRings, false), measureLine: bool(ins.measureLine, true),
    }
    const shells = Object.fromEntries((Object.keys(SHELLS_ALL) as Shell[]).map((k) => [k, bool(j.shells?.[k], true)])) as Record<Shell, boolean>
    const groupsOff = Array.isArray(j.groupsOff) ? j.groupsOff.filter((g: unknown): g is string => typeof g === 'string').slice(0, 40) : []
    return { layers, instruments, shells, groupsOff }
  } catch { return DEFAULT_STATE }
}

// ─── What the page and the 3D scene say to each other ───────────────────────────────────────────────────────────────────
/** What the scene knows about the selected object, for the Inspect tab (the page never reaches into the scene). */
export interface InspectInfo {
  id: string
  name: string
  type: string
  color: string
  /** Real catalogued position, when the object has one (the ruler measures these, never scene units). */
  point: RealPoint | null
  rows: Array<[string, string]>
  blurb?: string
  /** Apparent size on the sky in arc-minutes, for galaxies (picks the sky picture's field of view). */
  sizeArcmin?: number | null
  /** Apparent magnitude of a catalogue star (lower = brighter): very bright stars blow out the sky-survey pictures. */
  vmag?: number | null
}

/** The workspace's controls, passed to EntityLifecycle: it draws what the page says and reports the selection back. */
export interface WorkspaceControls {
  layers: Layers
  instruments: Instruments
  shells: Record<Shell, boolean>
  onShell: (s: Shell) => void
  /** Satellite catalogue groups to hide on the Validation globe. */
  groupsOff: string[]
  pan: boolean
  anchored: boolean
  homeKey: number
  /** Object ids pinned as A and B (drawn as rings with the dashed ruler between them). */
  pins: [string | null, string | null]
  measureLabel: string | null
  /** An on-screen move request (touch devices have no keyboard): pan right/up and zoom in, in steps of a fraction of the view distance. `n` changes with each press. */
  nudge: { n: number; dx: number; dy: number; dz: number } | null
  onInspect: (info: InspectInfo | null) => void
}

/** The plain-text note that goes with a question asked from the workspace: what is selected, what is pinned, what is measured. Numbers come from the catalogue. */
export function workspaceNote(sel: InspectInfo | null, a: { name: string } | null, b: { name: string } | null, measureText: string | null, layers: Layers): string {
  const on = (Object.keys(layers) as LayerKey[]).filter((k) => layers[k])
  const bits = [sel ? `selected ${sel.name} (${sel.type})` : 'nothing selected']
  if (a) bits.push(`pin A ${a.name}`)
  if (b) bits.push(`pin B ${b.name}`)
  if (a && b && measureText) bits.push(`measured ${measureText}`)
  bits.push(`layers on: ${on.join(', ') || 'none'}`)
  return bits.join('; ').slice(0, 600)
}

/** A user's notes as a Markdown file (newest first as typed), for export. */
export interface Note { id: number; at: string; about: string | null; text: string }
export function notesToMarkdown(notes: Note[], title = 'Chronicle workspace notes'): string {
  const body = notes.map((n) => `## ${n.at}${n.about ? ` · ${n.about}` : ''}\n\n${n.text.trim()}\n`).join('\n')
  return `# ${title}\n\n${body || '_No notes yet._\n'}`
}

/** Notes, saved defensively like the rest of the state. */
export function parseNotes(raw: string | null): Note[] {
  try {
    const j = raw ? JSON.parse(raw) : null
    if (!Array.isArray(j)) return []
    return j.filter((n): n is Note => !!n && typeof n.id === 'number' && typeof n.at === 'string' && typeof n.text === 'string' && (n.about === null || typeof n.about === 'string')).slice(0, 500)
  } catch { return [] }
}
