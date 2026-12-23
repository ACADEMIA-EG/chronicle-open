/**
 * Measured transmission spectra: how much of its star's light a planet blocks at each colour (wavelength), from the NASA Exoplanet Archive's
 * published results (scripts/build_spectra.py). One reference per planet, only planets that have one; the chart draws those numbers, never a model.
 */
import raw from '../data/spectra.json' with { type: 'json' }
import { hostId, planetId } from './exoplanets.ts'

export interface Spectrum {
  /** The paper the numbers come from, e.g. "Sing et al. 2016". */
  reference: string
  link: string
  wavelengthMin: number
  wavelengthMax: number
  /** [wavelength in micrometres, depth in parts per million of the star's light, uncertainty in ppm] */
  points: Array<[number, number, number]>
}

const SPECTRA = (raw as unknown as { spectra: Record<string, Spectrum> }).spectra
export const SPECTRUM_NAMES: readonly string[] = Object.keys(SPECTRA)
export const SPECTRUM_COUNT = SPECTRUM_NAMES.length
export const spectrumByName = (name: string): Spectrum | null => SPECTRA[name] ?? null

/** The spectrum for a selected planet (EXOP-…), or the spectra of a host star's planets (EXO-…). Host stars carry the planet's name in the title. */
export function spectraFor(id: string | null | undefined): Array<{ name: string; spectrum: Spectrum }> {
  if (!id) return []
  const u = id.toUpperCase()
  if (u.startsWith('EXOP-')) return SPECTRUM_NAMES.filter((n) => planetId(n) === u).map((n) => ({ name: n, spectrum: SPECTRA[n] }))
  if (u.startsWith('EXO-')) return SPECTRUM_NAMES.filter((n) => hostId(n.replace(/ [b-z]$/i, '')) === u).map((n) => ({ name: n, spectrum: SPECTRA[n] }))
  return []
}

/** "2.1%" or "640 ppm". */
export function formatDepth(ppm: number): string {
  const pct = ppm / 10_000
  return pct >= 0.1 ? `${+pct.toFixed(2)}%` : `${Math.round(ppm).toLocaleString('en-US')} ppm`
}

/** "1.4 µm" */
export const formatWavelength = (um: number): string => `${+um.toPrecision(um < 10 ? 2 : 3)} µm`

export interface SpecPoint { x: number; y: number; yTop: number; yBottom: number }
export interface SpecChart { points: SpecPoint[]; leftX: number; rightX: number; topY: number; bottomY: number; xTicks: Array<{ x: number; label: string }>; yTicks: Array<{ y: number; label: string }> }

const X_TICKS = [0.3, 0.5, 1, 1.5, 2, 3, 5, 10, 20]

/** Where everything goes on a w × h chart. Wavelength is on a log scale (the data spans from visible light to the infrared); a bigger dip is higher. */
export function chartGeometry(s: Spectrum, w: number, h: number, m: { l: number; r: number; t: number; b: number } = { l: 8, r: 8, t: 12, b: 26 }): SpecChart {
  const leftX = m.l, rightX = w - m.r, topY = m.t, bottomY = h - m.b
  const lo = Math.log(s.wavelengthMin), hi = Math.log(Math.max(s.wavelengthMax, s.wavelengthMin * 1.05))
  const xs = (um: number) => leftX + ((Math.log(um) - lo) / (hi - lo)) * (rightX - leftX)
  const dMin = Math.min(...s.points.map((p) => p[1] - p[2])), dMax = Math.max(...s.points.map((p) => p[1] + p[2]))
  const pad = (dMax - dMin) * 0.06 || 1
  const yLo = Math.max(0, dMin - pad), yHi = dMax + pad
  const ys = (ppm: number) => bottomY - ((ppm - yLo) / (yHi - yLo)) * (bottomY - topY)
  const points = s.points.map((p) => ({ x: xs(p[0]), y: ys(p[1]), yTop: ys(p[1] + p[2]), yBottom: ys(p[1] - p[2]) }))
  const xTicks = X_TICKS.filter((t) => t >= s.wavelengthMin && t <= s.wavelengthMax).map((t) => ({ x: xs(t), label: `${t}` }))
  const yTicks = [yLo, (yLo + yHi) / 2, yHi].map((v) => ({ y: ys(v), label: formatDepth(v) }))
  return { points, leftX, rightX, topY, bottomY, xTicks, yTicks }
}

export function chartSummary(name: string, s: Spectrum): string {
  const lo = Math.min(...s.points.map((p) => p[1])), hi = Math.max(...s.points.map((p) => p[1]))
  return `Measured spectrum of ${name}: the share of its star's light it blocks at ${s.points.length} colours from ${formatWavelength(s.wavelengthMin)} to ${formatWavelength(s.wavelengthMax)}, between ${formatDepth(lo)} and ${formatDepth(hi)} (${s.reference}).`
}
