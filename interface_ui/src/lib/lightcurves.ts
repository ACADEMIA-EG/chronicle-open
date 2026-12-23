/**
 * Real transit light curves: how a star's brightness dips as one of its planets passes in front of it, measured by Kepler or TESS and folded on
 * the planet's orbit (scripts/build_lightcurves.py). Only planets whose dip is measured clearly are included; for every other planet there is none.
 * The numbers are measured brightness, parts per million below the star's normal level, binned: the chart draws that data, not a model.
 */
import raw from '../data/lightcurves.json' with { type: 'json' }
import { hostId, planetId } from './exoplanets.ts'

export interface LightCurve {
  host: string
  mission: 'Kepler' | 'TESS'
  /** How many light-curve files (Kepler quarters or TESS sectors) were combined. */
  files: number
  periodDays: number
  durationHours: number
  /** The depth the NASA Exoplanet Archive lists, in percent, when it lists one. */
  archiveDepthPct: number | null
  radiusEarth: number | null
  windowHours: number
  /** The dip we measured, in parts per million. */
  depthPpm: number
  snr: number
  /** How many separate transits went into it. */
  transits: number
  /** [hours from mid-transit, parts per million relative to normal (negative = dimmer), the bin's uncertainty in ppm] */
  bins: Array<[number, number, number]>
}

const CURVES = (raw as unknown as { curves: Record<string, LightCurve> }).curves

export const CURVE_NAMES: readonly string[] = Object.keys(CURVES)
export const CURVE_COUNT = CURVE_NAMES.length
export const curveByName = (name: string): LightCurve | null => CURVES[name] ?? null

/** The curve(s) for a selected object: a planet (EXOP-…) gets its own; a host star (EXO-…) gets those of its planets that have one. */
export function curvesFor(id: string | null | undefined): Array<{ name: string; curve: LightCurve }> {
  if (!id) return []
  const u = id.toUpperCase()
  if (u.startsWith('EXOP-')) return CURVE_NAMES.filter((n) => planetId(n) === u).map((n) => ({ name: n, curve: CURVES[n] }))
  if (u.startsWith('EXO-')) return CURVE_NAMES.filter((n) => hostId(CURVES[n].host) === u).map((n) => ({ name: n, curve: CURVES[n] }))
  return []
}

/** "0.76%" for a dip of 7,570 ppm; "369 ppm" below a tenth of a percent. */
export function formatDepth(ppm: number): string {
  const pct = ppm / 10_000
  return pct >= 0.1 ? `${+(pct.toFixed(pct >= 1 ? 2 : 2))}%` : `${Math.round(ppm).toLocaleString('en-US')} ppm`
}

/** "3.5 days" / "8.2 hours" for an orbit. */
export const formatPeriod = (days: number): string => (days < 1 ? `${+(days * 24).toFixed(1)} hours` : `${+days.toFixed(days < 10 ? 2 : 1)} days`)

export interface ChartPoint { x: number; y: number; yTop: number; yBottom: number; ppm: number }
export interface Chart { points: ChartPoint[]; baselineY: number; leftX: number; rightX: number; topY: number; bottomY: number; dipEdges: [number, number]; ticks: Array<{ x: number; label: string }> }

/** Where everything goes on a w × h chart with the given margins. Dimmer is lower; the star's normal level is the line near the top. */
export function chartGeometry(c: LightCurve, w: number, h: number, m: { l: number; r: number; t: number; b: number } = { l: 8, r: 8, t: 12, b: 26 }): Chart {
  const leftX = m.l, rightX = w - m.r, topY = m.t, bottomY = h - m.b
  const xs = (hours: number) => leftX + ((hours + c.windowHours) / (2 * c.windowHours)) * (rightX - leftX)
  const lo = Math.min(0, ...c.bins.map((b) => b[1] - b[2]))
  const hi = Math.max(0, ...c.bins.map((b) => b[1] + b[2]))
  const pad = (hi - lo) * 0.06 || 1
  const ys = (ppm: number) => topY + ((hi + pad - ppm) / (hi - lo + 2 * pad)) * (bottomY - topY)
  return {
    points: c.bins.map(([hr, ppm, err]) => ({ x: xs(hr), y: ys(ppm), yTop: ys(ppm + err), yBottom: ys(ppm - err), ppm })),
    baselineY: ys(0), leftX, rightX, topY, bottomY,
    dipEdges: [xs(-c.durationHours / 2), xs(c.durationHours / 2)],
    ticks: [-c.windowHours, 0, c.windowHours].map((hr) => ({ x: xs(hr), label: hr === 0 ? 'mid-transit' : `${hr > 0 ? '+' : '−'}${+Math.abs(hr).toFixed(1)} h` })),
  }
}

/** A sentence a screen reader can use in place of the chart. */
export const chartSummary = (name: string, c: LightCurve): string =>
  `${c.host}'s brightness dips by ${formatDepth(c.depthPpm)} for about ${+c.durationHours.toFixed(1)} hours when ${name} passes in front of it, from ${c.transits.toLocaleString('en-US')} transits measured by ${c.mission}.`
