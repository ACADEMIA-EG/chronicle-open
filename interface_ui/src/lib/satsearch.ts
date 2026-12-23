/** Pure helpers for finding and describing satellites (no browser or config imports, so they unit-test under node). */
import type { CatalogSat, Shell } from './orbit.ts'

const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Satellites matching a typed name or NORAD number, best first: exact, name starts with, every word starts a name word, then plain contains. */
export function searchSats(sats: CatalogSat[], query: string, limit = 8): CatalogSat[] {
  const q = norm(query)
  if (!q) return []
  if (/^\d{3,9}$/.test(q)) return sats.filter((s) => String(s.norad) === q).slice(0, limit)
  const words = q.split(' ')
  const scored: Array<[number, CatalogSat]> = []
  for (const s of sats) {
    const n = norm(s.name)
    const nameWords = n.split(' ')
    const rank = n === q ? 0 : n.startsWith(q) ? 1 : words.every((w) => nameWords.some((nw) => nw.startsWith(w))) ? 2 : words.every((w) => n.includes(w)) ? 3 : -1
    if (rank >= 0) scored.push([rank, s])
  }
  // among equals, the lower NORAD number (older, usually better known: the ISS before its debris)
  return scored.sort((a, b) => a[0] - b[0] || a[1].norad - b[1].norad).slice(0, limit).map((x) => x[1])
}

export const SHELL_PLAIN: Record<Shell, string> = {
  LEO: 'close to Earth, circling in about 90 minutes: the space station, Earth-watching and Starlink satellites',
  MEO: 'halfway out, circling in about 12 hours: navigation satellites such as GPS and Galileo',
  GEO: 'so far out that they match Earth\'s spin and hover over one spot: TV and weather satellites',
  HEO: 'stretched orbits that swing far out and fall back in',
}

export const GROUP_PLAIN: Record<string, string> = {
  STATIONS: 'space stations', BRIGHTEST: 'the brightest, easiest to spot by eye', WEATHER: 'weather satellites', SCIENCE: 'science missions',
  GPS: 'US navigation', GALILEO: 'European navigation', GLONASS: 'Russian navigation', BEIDOU: 'Chinese navigation',
  GEOSTATIONARY: 'fixed over one spot on the equator', AMATEUR: 'amateur-radio satellites', STARLINK: 'Starlink internet',
}
