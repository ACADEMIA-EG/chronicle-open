/** Pure geometry/astronomy helpers and scene data hooks shared by the epoch scenes (kept out of the component file). */
import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { apiJson } from '../config'
import { usePolling } from '../hooks/usePolling'
import type { Hazard, RegistryNode, SdrPassesResponse, SeismicEvent, Thermal, WeatherStation } from '../types'
import { mergeHeat, useHeatExtras } from './heat'
import { drift, loadCatalog, starSize, type StarCatalog } from './stars'

export const rad = (d: number) => (d * Math.PI) / 180
export const deg = (r: number) => (r * 180) / Math.PI

// ─── Shared helpers ──────────────────────────────────────────────────────────

/** Celestial RA/Dec (degrees) → scene vector; +Y is the J2000 north celestial pole. */
export function raDecToVec(ra: number, dec: number, r: number, out = new THREE.Vector3()): THREE.Vector3 {
  const a = rad(ra), d = rad(dec)
  return out.set(r * Math.cos(d) * Math.cos(a), r * Math.sin(d), -r * Math.cos(d) * Math.sin(a))
}

/** Geographic lat/lon (degrees) → scene vector on a sphere of radius r (+Y north, lon 0 toward +Z). */
export function latLonToVec(lat: number, lon: number, r: number, out = new THREE.Vector3()): THREE.Vector3 {
  const φ = rad(lat), λ = rad(lon)
  return out.set(r * Math.cos(φ) * Math.sin(λ), r * Math.sin(φ), r * Math.cos(φ) * Math.cos(λ))
}

/** Point `dist` radians away from (lat, lon) along `bearing` (great circle). */
export function destination(lat: number, lon: number, bearing: number, dist: number): [number, number] {
  const φ1 = rad(lat), λ1 = rad(lon)
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(dist) + Math.cos(φ1) * Math.sin(dist) * Math.cos(bearing))
  const λ2 = λ1 + Math.atan2(Math.sin(bearing) * Math.sin(dist) * Math.cos(φ1), Math.cos(dist) - Math.sin(φ1) * Math.sin(φ2))
  return [deg(φ2), deg(λ2)]
}

/** Great-circle angle (radians) between two lat/lon points. */
export function angularDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const a = latLonToVec(lat1, lon1, 1), b = latLonToVec(lat2, lon2, 1)
  return Math.acos(Math.min(1, Math.max(-1, a.dot(b))))
}

export function formatYear(year: number): string {
  const y = Math.round(year)
  return y < 0 ? `${Math.abs(y).toLocaleString()} BCE` : y === 0 ? '1 BCE' : `${y.toLocaleString()} CE`
}

// The interstellar scale (ECLIPTIC_TILT_DEG, interstellarRadius, starScenePosition) lives in ./skymath so it can be unit-tested without the browser config.
export { ECLIPTIC_TILT_DEG, interstellarRadius, starScenePosition } from './skymath'

export interface PolePoint { year: number; ra: number; dec: number }
export interface SceneStar {
  id: string; name: string; ra: number; dec: number; color: string; size: number
  vmag?: number; /** light-years */ dist?: number; designation?: string
  /** has a proper name (labelled when bright); registry stars are always proper */
  proper?: boolean
  /** drawn as part of the catalogue point layers rather than as an individual sphere */
  catalog?: boolean
}

const STAR_LOOK: Record<string, { color: string; size: number }> = {
  SIRIUS: { color: '#b0d4ff', size: 0.2 }, POLARIS: { color: '#ffffff', size: 0.17 }, BETELGEUSE: { color: '#ff6644', size: 0.3 },
  THUBAN: { color: '#d8e4ff', size: 0.15 }, VEGA: { color: '#cfe0ff', size: 0.2 },
}

/**
 * Stars for the Ancient sky in `year`. The registry's stars keep their database position (authoritative) and gain the
 * catalogue's proper motion; every other catalogue star is added at its drifted position. Without the catalogue (still
 * loading, or failed) only the registry stars are returned.
 */
export function buildSkyStars(nodes: RegistryNode[], catalog: StarCatalog | null, year: number): SceneStar[] {
  const seen = new Set<string>()
  const fromDb: SceneStar[] = nodes
    .filter((n) => n.node_type === 'hardware_node' && n.ra != null && n.dec != null)
    .map((n) => {
      const c = catalog?.byId.get(n.node_id.toUpperCase()) ?? catalog?.lookup(n.name)
      if (c) seen.add(c.id)
      const [ra, dec] = c ? drift(n.ra!, n.dec!, c.pmra, c.pmdec, year) : [n.ra!, n.dec!]
      return {
        id: n.node_id, name: n.name, ra, dec, proper: true, vmag: c?.vmag, dist: c?.dist, designation: c?.designation,
        ...(STAR_LOOK[n.node_id] ?? { color: '#ffffff', size: 0.16 }),
      }
    })
  if (!catalog) return fromDb
  const have = new Set(fromDb.map((s) => s.id))
  const extra: SceneStar[] = []
  for (const c of catalog.stars) {
    if (seen.has(c.id) || have.has(c.id)) continue
    const [ra, dec] = drift(c.ra, c.dec, c.pmra, c.pmdec, year)
    extra.push({ id: c.id, name: c.name, ra, dec, color: c.color, size: starSize(c.vmag), vmag: c.vmag, dist: c.dist,
      designation: c.designation, proper: c.proper, catalog: true })
  }
  return [...fromDb, ...extra]
}

let catalogCache: StarCatalog | null = null

/** The star catalogue (lazy chunk), loaded once the first time `enabled` is true; null until then. */
export function useStarCatalog(enabled: boolean): StarCatalog | null {
  const [catalog, setCatalog] = useState<StarCatalog | null>(catalogCache)
  useEffect(() => {
    if (!enabled || catalog) return
    let live = true
    loadCatalog().then((c) => { catalogCache = c; if (live) setCatalog(c) }).catch(() => {})
    return () => { live = false }
  }, [enabled, catalog])
  return catalog
}

let poleTrackCache: PolePoint[] | null = null

/** The pole's path through the J2000 sky, fetched once (one request instead of one per slider tick). */
export function usePoleTrack(enabled: boolean): PolePoint[] | null {
  const [track, setTrack] = useState<PolePoint[] | null>(poleTrackCache)
  useEffect(() => {
    if (!enabled || track) return
    const ctl = new AbortController()
    apiJson<{ points: PolePoint[] }>('/api/epoch/pole-track?start=-13000&end=15000&step=100', { signal: ctl.signal })
      .then((d) => { poleTrackCache = d.points; setTrack(d.points) })
      .catch(() => {})
    return () => ctl.abort()
  }, [enabled, track])
  return track
}

/** Pole position (unit vector in the J2000 frame) for any year, interpolated along the fetched track. */
export function poleAt(track: PolePoint[], year: number, out = new THREE.Vector3()): THREE.Vector3 {
  const first = track[0], last = track[track.length - 1]
  const y = Math.min(Math.max(year, first.year), last.year)
  const step = track[1].year - track[0].year
  const i = Math.min(track.length - 2, Math.floor((y - first.year) / step))
  const t = (y - track[i].year) / step
  const a = raDecToVec(track[i].ra, track[i].dec, 1), b = raDecToVec(track[i + 1].ra, track[i + 1].dec, 1)
  return out.copy(a).lerp(b, t).normalize()
}

/** Faintest star that counts as a "pole star" (a naked-eye marker anyone would have used, not a V=4.6 field star). */
const POLE_STAR_MAX_VMAG = 4

export function nearestStar(stars: SceneStar[], pole: THREE.Vector3): { star: SceneStar; separation: number } | null {
  let best: { star: SceneStar; separation: number } | null = null
  for (const s of stars) {
    if (s.vmag != null && s.vmag > POLE_STAR_MAX_VMAG) continue
    const sep = deg(Math.acos(Math.min(1, Math.max(-1, pole.dot(raDecToVec(s.ra, s.dec, 1))))))
    if (!best || sep < best.separation) best = { star: s, separation: sep }
  }
  return best
}

export const EARTH_R = 2
export const EARTH_RADIUS_KM = 6371
export const DEPTH_EXAGGERATION = 2.2
export const MIN_ELEVATION_DEG = 10 // matches sdr.MIN_ELEVATION_DEG

export interface IssState { lat: number; lon: number; altKm: number }

export const HAZARD_COLOR: Record<string, string> = { green: '#4ade80', orange: '#ffa31a', red: '#ff3b3b' }

export interface EarthData {
  hazards: Hazard[]
  thermal: Thermal[]
  quakes: SeismicEvent[]
  weather: WeatherStation[]
  iss: IssState | null
  passes: SdrPassesResponse | null
}

export function useEarthData(active: boolean, wantPasses: boolean): EarthData {
  const [quakes, setQuakes] = useState<SeismicEvent[]>([])
  const [hazards, setHazards] = useState<Hazard[]>([])
  const [thermal, setThermal] = useState<Thermal[]>([])
  const [weather, setWeather] = useState<WeatherStation[]>([])
  const [iss, setIss] = useState<IssState | null>(null)
  const [passes, setPasses] = useState<SdrPassesResponse | null>(null)
  usePolling(async (signal) => {
    const [q, blasts, o, hz, th, wx] = await Promise.all([
      apiJson<{ events: SeismicEvent[] }>('/api/telemetry/seismic?limit=250', { signal }),
      apiJson<{ events: SeismicEvent[] }>('/api/telemetry/seismic?anomalies=true&limit=40', { signal }),
      apiJson<{ nodes: RegistryNode[] }>('/api/nodes/orbital', { signal }),
      apiJson<{ hazards: Hazard[] }>('/api/hazards', { signal }).catch(() => ({ hazards: [] as Hazard[] })),
      apiJson<{ anomalies: Thermal[] }>('/api/thermal?hours=48', { signal }).catch(() => ({ anomalies: [] as Thermal[] })),
      apiJson<{ stations: WeatherStation[] }>('/api/weather', { signal }).catch(() => ({ stations: [] as WeatherStation[] })),
    ])
    setHazards(hz.hazards)
    setWeather(wx.stations)
    setThermal(th.anomalies)
    // Anomalies are rare and must never scroll off the globe behind 250 routine quakes, so they are fetched on their own and merged.
    const merged = new Map<string, SeismicEvent>()
    for (const e of [...blasts.events, ...q.events]) merged.set(e.id, e)
    setQuakes([...merged.values()].filter((e) => e.latitude != null && e.longitude != null))
    const n = o.nodes.find((x) => x.node_id === 'ISS')
    setIss(n?.latitude != null && n.longitude != null ? { lat: n.latitude, lon: n.longitude, altKm: n.altitude_km ?? 420 } : null)
  }, 20_000, active)
  usePolling(async (signal) => {
    setPasses(await apiJson<SdrPassesResponse>('/api/sdr/passes', { signal }))
  }, 120_000, active && wantPasses)
  const extras = useHeatExtras(active)
  const allHeat = useMemo(() => mergeHeat(thermal, extras.items), [thermal, extras.items])
  return { quakes, hazards, thermal: allHeat, weather, iss, passes }
}

/** Ground range (radians) at which a satellite at `altKm` is still above `minEl` degrees for an observer. */
export function footprintRadius(altKm: number, minEl = MIN_ELEVATION_DEG): number {
  const e = rad(minEl)
  return Math.acos((EARTH_RADIUS_KM * Math.cos(e)) / (EARTH_RADIUS_KM + altKm)) - e
}

export const ANOMALY_COLOR = '#ff3df2'

/** Anomalies (explosions, blasts, collapses) are magenta regardless of depth; natural quakes are coloured by depth. */
export function eventColor(q: Pick<SeismicEvent, 'anomaly' | 'depth_km'>): string {
  return q.anomaly ? ANOMALY_COLOR : depthColor(q.depth_km)
}

export function depthColor(depthKm: number | null): string {
  const d = depthKm ?? 0
  return d < 70 ? '#ff5a5f' : d < 300 ? '#ffb020' : '#4aa3ff'
}

/** Is the ISS above the station's horizon (≥ min elevation) right now? */
export function issVisible(iss: IssState | null, station: { lat: number; lon: number } | null): boolean {
  return !!iss && !!station && angularDistance(iss.lat, iss.lon, station.lat, station.lon) < footprintRadius(iss.altKm)
}

