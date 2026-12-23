/** Orbital shell catalogue: public TLEs served by the Core Engine, propagated in the browser (SGP4 via satellite.js). */
import { useEffect, useState } from 'react'
import { apiJson } from '../config'

export type Shell = 'LEO' | 'MEO' | 'GEO' | 'HEO'

export interface CatalogSat {
  name: string
  norad: number
  group: string
  shell: Shell
  altKm: number
  incDeg: number
  periodMin: number
  line1: string
  line2: string
}

export interface OrbitalCatalog {
  ready: boolean
  refreshing: boolean
  count: number
  ageS: number | null
  /** 'snapshot' = bundled elements (live source unreachable); elementsAgeDays = median age of the TLEs. */
  source: 'live' | 'snapshot'
  elementsAgeDays: number | null
  groups: Record<string, number>
  shells: Record<string, number>
  sats: CatalogSat[]
}

interface Raw {
  ready: boolean; refreshing: boolean; count: number; age_s: number | null; source: 'live' | 'snapshot'; elements_age_days: number | null
  groups: Record<string, number>; shells: Record<string, number>
  sats: [string, number, string, Shell, number, number, number, string, string][]
}

export const SHELL_COLOR: Record<Shell, string> = { LEO: '#00ffee', MEO: '#ffd23f', GEO: '#ff7bd5', HEO: '#ffffff' }
export const SHELL_LABEL: Record<Shell, string> = { LEO: 'Low (<2,000 km)', MEO: 'Medium (GPS, Galileo…)', GEO: 'Geostationary (35,786 km)', HEO: 'High / elliptical' }

const REFRESH_MS = 3 * 3600_000
const NOT_READY_RETRY_MS = 6_000
let cache: { at: number; value: OrbitalCatalog } | null = null
let inflight: Promise<OrbitalCatalog> | null = null

export function fetchCatalog(signal?: AbortSignal): Promise<OrbitalCatalog> {
  if (cache && Date.now() - cache.at < REFRESH_MS) return Promise.resolve(cache.value)
  inflight ??= apiJson<Raw>('/api/orbital/catalog', { signal })
    .then((r) => {
      const value: OrbitalCatalog = {
        ready: r.ready, refreshing: r.refreshing, count: r.count, ageS: r.age_s, source: r.source, elementsAgeDays: r.elements_age_days, groups: r.groups, shells: r.shells,
        sats: r.sats.map(([name, norad, group, shell, altKm, incDeg, periodMin, line1, line2]) => ({ name, norad, group, shell, altKm, incDeg, periodMin, line1, line2 })),
      }
      if (value.ready) cache = { at: Date.now(), value }
      return value
    })
    .finally(() => { inflight = null })
  return inflight
}

/** One shared fetch for every consumer; polls every few seconds only while the server is still warming its first catalogue. */
export function useOrbitalCatalog(enabled: boolean): OrbitalCatalog | null {
  const [catalog, setCatalog] = useState<OrbitalCatalog | null>(cache?.value ?? null)
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    let timer: number | undefined
    const load = () => {
      fetchCatalog().then((c) => {
        if (cancelled) return
        setCatalog(c)
        timer = window.setTimeout(load, c.ready ? REFRESH_MS : NOT_READY_RETRY_MS)
      }).catch(() => { if (!cancelled) timer = window.setTimeout(load, 15_000) })
    }
    load()
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [enabled])
  return catalog
}
