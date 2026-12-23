/**
 * Real-world measurement for the workspace ruler. The 3D scene is schematic (planet orbits are not to scale and star distances are compressed
 * on a log scale), so the ruler never measures scene units: it measures the REAL separation of two objects from their catalogued positions,
 * in one frame (equatorial J2000, Sun at the origin, light-years), and reports distance, light-travel time and the angle between them as seen
 * from the Sun. Objects move; this is the straight-line separation today (or at the date the positions describe).
 */
const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

export const AU_LY = 1.58125074e-5        // one astronomical unit in light-years
export const KM_PER_LY = 9.4607304725808e12
export const KM_PER_AU = 149_597_870.7
const OBLIQUITY = rad(23.4392911)

export type V3 = [number, number, number]

export interface RealPoint {
  id: string
  name: string
  kind: 'planet' | 'moon' | 'star' | 'exoplanet' | 'host' | 'galaxy' | 'other'
  /** Position in light-years: equatorial J2000, Sun at the origin. */
  v: V3
  /** Direction on the sky (J2000), when it has one. */
  ra?: number
  dec?: number
  distLy?: number
}

export function pointFromSky(id: string, name: string, kind: RealPoint['kind'], raDeg: number, decDeg: number, distLy: number): RealPoint {
  const a = rad(raDeg), d = rad(decDeg)
  return { id, name, kind, ra: raDeg, dec: decDeg, distLy, v: [distLy * Math.cos(d) * Math.cos(a), distLy * Math.cos(d) * Math.sin(a), distLy * Math.sin(d)] }
}

/** A body in the solar system from its heliocentric ecliptic position in AU (what the registry stores). */
export function pointFromHelio(id: string, name: string, kind: RealPoint['kind'], xAu: number, yAu: number, zAu: number): RealPoint {
  const x = xAu, y = yAu * Math.cos(OBLIQUITY) - zAu * Math.sin(OBLIQUITY), z = yAu * Math.sin(OBLIQUITY) + zAu * Math.cos(OBLIQUITY)
  const v: V3 = [x * AU_LY, y * AU_LY, z * AU_LY]
  const r = Math.hypot(...v)
  return { id, name, kind, v, distLy: r, ra: r ? ((deg(Math.atan2(v[1], v[0])) + 360) % 360) : undefined, dec: r ? deg(Math.asin(v[2] / r)) : undefined }
}

export const SUN: RealPoint = { id: 'SOL', name: 'Sun', kind: 'star', v: [0, 0, 0], distLy: 0 }

/** Angle between two directions on the sky, in degrees (haversine: stable for tiny angles). */
export function angularSeparation(ra1: number, dec1: number, ra2: number, dec2: number): number {
  const p1 = rad(dec1), p2 = rad(dec2), dl = rad(ra2 - ra1)
  const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2
  return deg(2 * Math.asin(Math.min(1, Math.sqrt(h))))
}

export interface Measurement {
  a: string
  b: string
  distanceLy: number
  distanceKm: number
  distanceAu: number
  lightSeconds: number
  /** Angle between the two as seen from the Sun (null when either is the Sun). */
  angleDeg: number | null
}

export function measure(a: RealPoint, b: RealPoint): Measurement {
  const dLy = Math.hypot(a.v[0] - b.v[0], a.v[1] - b.v[1], a.v[2] - b.v[2])
  const ra = a.v, rb = b.v
  const na = Math.hypot(...ra), nb = Math.hypot(...rb)
  const angle = na > 0 && nb > 0 ? deg(Math.acos(Math.max(-1, Math.min(1, (ra[0] * rb[0] + ra[1] * rb[1] + ra[2] * rb[2]) / (na * nb))))) : null
  return { a: a.name, b: b.name, distanceLy: dLy, distanceKm: dLy * KM_PER_LY, distanceAu: dLy / AU_LY, lightSeconds: dLy * 365.25 * 86400, angleDeg: angle }
}

// ─── Words for the numbers ───────────────────────────────────────────────────────────────────────────────────────────────
const fmt = (v: number, d = 1) => v.toLocaleString('en-US', { maximumFractionDigits: d })

/** A distance in the unit a person would pick: km, AU, light-years, thousands/millions/billions of light-years. */
export function formatDistance(ly: number): string {
  const km = ly * KM_PER_LY, au = ly / AU_LY
  if (km < 1e6) return `${fmt(km, 0)} km`
  if (au < 1000) return `${fmt(au, au < 10 ? 3 : 1)} AU`
  if (ly < 1000) return `${fmt(ly, ly < 10 ? 2 : 1)} light-years`
  if (ly < 1e6) return `${fmt(ly, 0)} light-years`
  if (ly < 1e9) return `${fmt(ly / 1e6, ly < 1e7 ? 2 : 1)} million light-years`
  return `${fmt(ly / 1e9, 2)} billion light-years`
}

/** How long light takes to cover it. */
export function formatLightTime(seconds: number): string {
  if (seconds < 1) return `${fmt(seconds * 1000, 0)} milliseconds`
  if (seconds < 120) return `${fmt(seconds, 1)} seconds`
  if (seconds < 7200) return `${fmt(seconds / 60, 1)} minutes`
  if (seconds < 172800) return `${fmt(seconds / 3600, 1)} hours`
  const years = seconds / (365.25 * 86400)
  if (years < 2) return `${fmt(seconds / 86400, 1)} days`
  if (years < 1000) return `${fmt(years, years < 10 ? 2 : 1)} years`
  if (years < 1e6) return `${fmt(years, 0)} years`
  return `${fmt(years / 1e6, 2)} million years`
}

export const formatAngle = (d: number): string => (d < 1 ? `${fmt(d * 60, 1)}′` : `${fmt(d, 1)}°`)

// ─── Galactic coordinates ────────────────────────────────────────────────────────────────────────────────────────────────
// Rotation from equatorial J2000 to galactic (the IAU definition: north galactic pole at RA 192.85948°, Dec +27.12825°, l of the north celestial pole 122.93192°).
const NGP_RA = rad(192.85948), NGP_DEC = rad(27.12825), L_NCP = rad(122.93192)

export function toGalactic(raDeg: number, decDeg: number): { l: number; b: number } {
  const a = rad(raDeg), d = rad(decDeg)
  const sinb = Math.sin(d) * Math.sin(NGP_DEC) + Math.cos(d) * Math.cos(NGP_DEC) * Math.cos(a - NGP_RA)
  const y = Math.cos(d) * Math.sin(a - NGP_RA)
  const x = Math.sin(d) * Math.cos(NGP_DEC) - Math.cos(d) * Math.sin(NGP_DEC) * Math.cos(a - NGP_RA)
  return { l: (deg(L_NCP - Math.atan2(y, x)) % 360 + 360) % 360, b: deg(Math.asin(Math.max(-1, Math.min(1, sinb)))) }
}

export function fromGalactic(lDeg: number, bDeg: number): { ra: number; dec: number } {
  const l = rad(lDeg), b = rad(bDeg)
  const sind = Math.sin(b) * Math.sin(NGP_DEC) + Math.cos(b) * Math.cos(NGP_DEC) * Math.cos(L_NCP - l)
  const y = Math.cos(b) * Math.sin(L_NCP - l)
  const x = Math.sin(b) * Math.cos(NGP_DEC) - Math.cos(b) * Math.sin(NGP_DEC) * Math.cos(L_NCP - l)
  return { ra: (deg(NGP_RA + Math.atan2(y, x)) % 360 + 360) % 360, dec: deg(Math.asin(Math.max(-1, Math.min(1, sind)))) }
}

/** Ecliptic longitude and latitude of a J2000 direction. */
export function toEcliptic(raDeg: number, decDeg: number): { lon: number; lat: number } {
  const a = rad(raDeg), d = rad(decDeg)
  const lat = Math.asin(Math.sin(d) * Math.cos(OBLIQUITY) - Math.cos(d) * Math.sin(OBLIQUITY) * Math.sin(a))
  const lon = Math.atan2(Math.sin(a) * Math.cos(OBLIQUITY) + Math.tan(d) * Math.sin(OBLIQUITY), Math.cos(a))
  return { lon: (deg(lon) + 360) % 360, lat: deg(lat) }
}

export const formatRA = (raDeg: number): string => {
  const h = raDeg / 15, hh = Math.floor(h), mm = Math.floor((h - hh) * 60), ss = Math.round(((h - hh) * 60 - mm) * 60)
  return `${hh}h ${String(mm).padStart(2, '0')}m ${String(ss).padStart(2, '0')}s`
}
export const formatDec = (decDeg: number): string => {
  const s = decDeg < 0 ? '−' : '+', a = Math.abs(decDeg), dd = Math.floor(a), mm = Math.floor((a - dd) * 60)
  return `${s}${dd}° ${String(mm).padStart(2, '0')}′`
}
