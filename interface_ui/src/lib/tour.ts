/**
 * Guided tours: a short "show" per theme, told in plain words. Every number in the narration is computed from our own catalogues
 * (distance, light travel time, orbital period...); the few sentences of general knowledge are well-established facts, kept short.
 * Nothing here is model-generated, so a tour is the same offline as online.
 */
import type { EpochId } from '../state'
import { BODY_FACTS, MOONS } from './bodyFacts.ts'
import { CORE_INFO, type CoreLayer } from './core.ts'
import { classify, planetBlurb, planetId, type ExoData } from './exoplanets.ts'
import { GALAXY_BY_ID } from '../data/galaxies.ts'
import { formatDistance as formatMly, formatSize } from './galaxies.ts'
import { formatLightTime } from './measure.ts'
import { REAL_AU } from './planets.ts'
import type { StarCatalog } from './stars.ts'

export type ThemeId = 'solar' | 'stars' | 'galaxies' | 'worlds' | 'earth' | 'sky' | 'satellites'

export interface TourStep {
  id: string
  title: string
  /** What the narrator says: two or three short sentences. */
  text: string
  /** One computed line that makes the scale real ("Light takes 43 minutes to get there"). */
  fact?: string
  epoch: EpochId
  /** The object to fly to (a registry id, a star id, a galaxy id or an exoplanet id). */
  select?: string
  coreLayer?: CoreLayer
  skyYear?: number
  /** How long to stay before moving on (ms), from the length of the text. */
  ms: number
}

export interface Theme { id: ThemeId; label: string; icon: string; blurb: string }

export const THEMES: Theme[] = [
  { id: 'solar', label: 'Our solar system', icon: '☀', blurb: 'The Sun, every planet and a few of the strangest moons' },
  { id: 'stars', label: 'The nearest stars', icon: '✦', blurb: 'A journey outward, star by star, to 1,400 light-years' },
  { id: 'worlds', label: 'Worlds around other stars', icon: '✧', blurb: 'Real planets beyond the Sun, and what we actually know about them' },
  { id: 'galaxies', label: 'Galaxies', icon: '❂', blurb: 'From our neighbour Andromeda to the most distant light ever seen' },
  { id: 'earth', label: 'Inside the Earth', icon: '◍', blurb: 'The core, the mantle and the magnetic field, then the live quakes' },
  { id: 'satellites', label: 'Satellites overhead', icon: '⌁', blurb: 'The swarm in orbit and the space station' },
  { id: 'sky', label: 'The sky through time', icon: '☾', blurb: 'How the pole star changes over 26,000 years' },
]

/** Which scene layers a theme needs switched on while it plays (the person's own choices come back afterwards). */
export const THEME_LAYERS: Record<ThemeId, { stars?: boolean; galaxies?: boolean; exoplanets?: boolean }> = {
  solar: {}, stars: { stars: true }, worlds: { exoplanets: true }, galaxies: { galaxies: true }, earth: {}, satellites: {}, sky: {},
}

// ─── Helpers (pure, tested) ──────────────────────────────────────────────────────────────────────────────────────────────
const LIGHT_SECONDS_PER_AU = 499.0
const words = (t: string) => t.trim().split(/\s+/).length

/** Reading time: about 3 words a second plus a beat for the camera to arrive, kept between 6 and 16 seconds. */
export function stepMs(text: string, fact?: string): number {
  return Math.round(Math.min(16000, Math.max(6000, 3000 + (words(text) + (fact ? words(fact) : 0)) * 330)))
}

/** The calendar year (or BCE year) that light travelling `ly` light-years left its source, as of `nowYear`. */
export function lightLeftYear(ly: number, nowYear: number): string {
  const y = Math.round(nowYear - ly)
  return y > 0 ? `${y}` : `${Math.abs(y - 1)} BCE`
}

/** "The light you see left it …" in words a person can picture. */
export function lightLeft(ly: number, nowYear: number): string {
  if (ly < 1) return 'The light you see left it less than a year ago.'
  if (ly <= 12000) return `The light you see tonight left it in ${lightLeftYear(ly, nowYear)}.`
  if (ly < 300_000) return `The light you see left it ${Math.round(ly / 1000).toLocaleString('en-US')} thousand years ago, during the Ice Ages.`
  if (ly < 66_000_000) return 'The light you see left it before modern humans existed.'
  if (ly < 240_000_000) return 'The light you see left it while dinosaurs still walked the Earth.'
  if (ly < 540_000_000) return 'The light you see left it before the dinosaurs.'
  if (ly < 4_500_000_000) return 'The light you see left it before animals with bones existed.'
  return 'The light you see left it before the Earth had formed.'
}

/** A year length in the unit that reads best. */
export function formatYearLength(days: number): string {
  if (days < 2) return `${(days * 24).toFixed(days * 24 < 24 ? 1 : 0)} hours`
  if (days < 400) return `${Math.round(days)} days`
  const y = days / 365.25
  return `${y.toFixed(y < 20 ? 1 : 0)} years`
}

/** Kepler's third law: a planet at `au` takes au^1.5 years to go round the Sun. */
export const orbitDays = (au: number): number => Math.pow(au, 1.5) * 365.25

const step = (s: Omit<TourStep, 'ms'>): TourStep => ({ ...s, ms: stepMs(s.text, s.fact) })

// ─── The scripts ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface TourData { stars: StarCatalog | null; exo: ExoData | null; year: number }

function solar(): TourStep[] {
  const out: TourStep[] = [step({ id: 'sol', title: 'The Sun', epoch: 'CURRENT', select: 'SOL',
    text: 'Everything here orbits one star. The Sun holds 99.8% of all the matter in the solar system, which is why everything else goes round it.',
    fact: `Its light takes ${formatLightTime(LIGHT_SECONDS_PER_AU)} to reach Earth.` })]
  for (const id of ['MERCURY', 'VENUS', 'EARTH', 'MARS', 'JUPITER', 'SATURN', 'URANUS', 'NEPTUNE']) {
    const au = REAL_AU[id]
    const name = id.charAt(0) + id.slice(1).toLowerCase()
    const trip = id === 'EARTH' ? 'One trip round the Sun is a year.' : `A year there lasts ${formatYearLength(orbitDays(au))} of ours.`
    out.push(step({ id: id.toLowerCase(), title: name, epoch: 'CURRENT', select: id, text: BODY_FACTS[id]?.gloss ?? '',
      fact: `${au} AU from the Sun: sunlight takes ${formatLightTime(au * LIGHT_SECONDS_PER_AU)} to get there. ${trip}` }))
  }
  for (const id of ['EUROPA', 'TITAN', 'ENCELADUS']) {
    const m = MOONS[id]
    if (m) out.push(step({ id: id.toLowerCase(), title: m.name, epoch: 'CURRENT', select: id, text: BODY_FACTS[id]?.gloss ?? '', fact: `A moon of ${m.parent.charAt(0) + m.parent.slice(1).toLowerCase()}.` }))
  }
  return out.filter((s) => s.text)
}

const STAR_LINES: Record<string, string> = {
  'RIGIL KENTAURUS': 'Part of Alpha Centauri, the closest star system to ours. Its small red companion, Proxima, is the very nearest star to the Sun.',
  SIRIUS: 'The brightest star in the night sky: about 25 times as bright as the Sun, and close enough to be dazzling. A faint white dwarf, the burnt-out core of an old star, circles it.',
  VEGA: 'Once the pole star, and it will be again in about 11,600 years. About 40 times as bright as the Sun, and spinning so fast it bulges at its equator.',
  ARCTURUS: 'An orange giant about 25 times the Sun’s width, a star at a later stage of life than ours. It moves unusually fast against the stars around it.',
  POLARIS: 'The North Star. It sits almost exactly above Earth’s north pole, so the whole sky seems to turn around it.',
  BETELGEUSE: 'A red supergiant near the end of its life, hundreds of times wider than the Sun. One day it will explode as a supernova, probably within the next hundred thousand years.',
  RIGEL: 'A blue supergiant roughly 100,000 times as bright as the Sun, so hot that it shines blue-white.',
  DENEB: 'One of the most luminous stars we can see with the naked eye. It is so far away that it still looks as bright as its closer neighbours.',
}

function stars(d: TourData): TourStep[] {
  if (!d.stars) return []
  const out: TourStep[] = []
  for (const id of ['RIGIL KENTAURUS', 'SIRIUS', 'VEGA', 'ARCTURUS', 'POLARIS', 'BETELGEUSE', 'RIGEL', 'DENEB']) {
    const s = d.stars.byId.get(id)
    if (!s) continue
    out.push(step({ id: id.toLowerCase().replace(/\s+/g, '-'), title: s.name, epoch: 'CURRENT', select: s.id, text: STAR_LINES[id],
      fact: `${s.dist < 10 ? s.dist.toFixed(1) : Math.round(s.dist).toLocaleString('en-US')} light-years away. ${lightLeft(s.dist, d.year)}` }))
  }
  return out
}

const WORLDS: Array<[string, string]> = [
  ['Proxima Cen b', 'The closest known planet outside our solar system, orbiting the nearest star to the Sun.'],
  ['TRAPPIST-1 e', 'One of seven rocky planets round a small red star, all of them closer to it than Mercury is to the Sun.'],
  ['51 Peg b', 'The first planet ever found around a Sun-like star, in 1995. A giant that hugs its star far closer than Mercury does.'],
  ['55 Cnc e', 'A rocky world so close to its star that its year is shorter than a day on Earth, and its sunlit side is probably molten.'],
  ['HD 189733 b', 'A giant where astronomers have measured the colour (a deep blue) and fierce winds, from over 60 light-years away.'],
  ['Kepler-452 b', 'Nicknamed Earth’s cousin: a year of about 385 days around a Sun-like star. Almost everything else about it is unknown.'],
  ['K2-18 b', 'The Webb telescope has seen hints of carbon-bearing gases in its air. What they mean is still being debated.'],
]

function worlds(d: TourData): TourStep[] {
  if (!d.exo) return []
  const out: TourStep[] = []
  for (const [name, line] of WORLDS) {
    const p = d.exo.planetById.get(planetId(name))
    if (!p) continue
    const bits = [`${classify(p).label} (an estimate from its size and heat)`, `${Math.round(p.ly).toLocaleString('en-US')} light-years away`]
    if (p.period != null) bits.push(`a year lasts ${formatYearLength(p.period)}`)
    out.push(step({ id: name.toLowerCase().replace(/\W+/g, '-'), title: p.name, epoch: 'CURRENT', select: planetId(name), text: `${line} ${planetBlurb(p)}`, fact: `${bits.join(' · ')}.` }))
  }
  return out
}

const GALAXY_STOPS = ['GAL-LMC', 'GAL-M31', 'GAL-M51', 'GAL-M104', 'GAL-NGC4038', 'GAL-M87', 'GAL-3C273', 'GAL-JADES-Z14']

function galaxies(d: TourData): TourStep[] {
  const out: TourStep[] = []
  for (const id of GALAXY_STOPS) {
    const g = GALAXY_BY_ID.get(id)
    if (!g) continue
    out.push(step({ id: id.toLowerCase(), title: g.name, epoch: 'CURRENT', select: id, text: `${g.note}. About ${formatSize(g.kly)}.`,
      fact: `${formatMly(g.mly)} away. ${lightLeft(g.mly * 1e6, d.year)}` }))
  }
  return out
}

function earth(): TourStep[] {
  const out: TourStep[] = (['inner', 'outer', 'mantle', 'crust', 'field'] as CoreLayer[]).map((l) => step({
    id: `earth-${l}`, title: CORE_INFO[l].label, epoch: 'HARDWARE', coreLayer: l, text: CORE_INFO[l].motion, fact: CORE_INFO[l].facts[0],
  }))
  out.push(step({ id: 'earth-live', title: 'And now, live', epoch: 'HARDWARE', text: 'Every dot on the globe is a real earthquake from the last day, placed at its true depth. Tap one to open it.' }))
  return out
}

function satellites(): TourStep[] {
  return [
    step({ id: 'sat-swarm', title: 'The swarm', epoch: 'VALIDATION', text: 'Each dot is a real satellite. Their positions are calculated from public orbit data, so you are looking at roughly where they are right now.' }),
    step({ id: 'sat-iss', title: 'The space station', epoch: 'VALIDATION', select: 'ISS', text: 'The International Space Station circles the Earth about every 92 minutes, some 420 km up, at 27,600 km/h. Crews have lived aboard continuously for more than 25 years.' }),
    step({ id: 'sat-geo', title: 'The high ring', epoch: 'VALIDATION', text: 'Out at 35,786 km, a satellite takes exactly one day to go round, so it hangs over one spot. Weather and broadcast satellites sit here.' }),
  ]
}

function sky(d: TourData): TourStep[] {
  const wobble = 'The Earth’s axis slowly wobbles, once every 26,000 years, so the star the sky turns around changes.'
  return [
    step({ id: 'sky-12000', title: '12,000 years ago', epoch: 'ANCIENT', skyYear: -12000, text: `Vega, not Polaris, marked the north pole of the sky. ${wobble}` }),
    step({ id: 'sky-2560', title: '2560 BCE', epoch: 'ANCIENT', skyYear: -2560, text: 'When the Great Pyramid was being built, the pole star was Thuban, in Draco. Watch the sky’s centre drift away from it as time moves on.' }),
    step({ id: 'sky-now', title: 'Today', epoch: 'ANCIENT', skyYear: d.year, text: 'Polaris is the pole star now, within about a degree of the true pole. It will be at its closest in the 2100s.' }),
    step({ id: 'sky-13600', title: 'About 13,600 CE', epoch: 'ANCIENT', skyYear: 13600, text: 'Vega returns as the pole star, half a wobble from where it was in 12,000 BCE. Same sky, same stars, only the pointer has moved.' }),
  ]
}

/** The steps of a tour, and whether everything it needs has loaded (a tour waits for its catalogue rather than starting empty). */
export function buildTour(theme: ThemeId, d: TourData): { steps: TourStep[]; ready: boolean } {
  const steps = theme === 'solar' ? solar() : theme === 'stars' ? stars(d) : theme === 'worlds' ? worlds(d) : theme === 'galaxies' ? galaxies(d)
    : theme === 'earth' ? earth() : theme === 'satellites' ? satellites() : sky(d)
  const ready = theme === 'stars' ? !!d.stars : theme === 'worlds' ? !!d.exo : true
  return { steps, ready }
}
