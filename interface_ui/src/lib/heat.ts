/**
 * "Show small ones": the Earth panel keeps the heat-from-space picture clean (only the sizeable new sources), and lets the user switch on the
 * rest per region. The small ones are live only (served from the server's memory, refreshed every 3 h); the choice is remembered in this browser.
 */
import { useState, useSyncExternalStore } from 'react'
import { apiJson } from '../config'
import { usePolling } from '../hooks/usePolling'
import type { Thermal } from '../types'

const KEY = 'chronos.heat'

export interface HeatPrefs { small: boolean; regions: string[] }
export interface HeatRegion { key: string; label: string; count: number }
export interface HeatView { items: Thermal[]; regions: HeatRegion[]; total: number; matching: number; updated: string | null }

function load(): HeatPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<HeatPrefs> | null
    if (v && Array.isArray(v.regions)) return { small: !!v.small, regions: v.regions.filter((x): x is string => typeof x === 'string').slice(0, 12) }
  } catch { /* private mode or bad JSON: start from the defaults */ }
  return { small: false, regions: [] }
}

let prefs: HeatPrefs = load()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export function setHeatPrefs(next: Partial<HeatPrefs>): void {
  prefs = { ...prefs, ...next }
  try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch { /* not remembered */ }
  listeners.forEach((l) => l())
}

/** Add or remove one region, working from the latest choice (so quick successive taps never overwrite each other). */
export function toggleHeatRegion(key: string): void {
  setHeatPrefs({ regions: prefs.regions.includes(key) ? prefs.regions.filter((k) => k !== key) : [...prefs.regions, key] })
}

export function useHeatPrefs(): HeatPrefs {
  return useSyncExternalStore(subscribe, () => prefs, () => prefs)
}

const EMPTY: HeatView = { items: [], regions: [], total: 0, matching: 0, updated: null }

/** The small ones for the chosen regions, plus every region with its count (asked for even when nothing is chosen, so the chips can show counts). */
export function useHeatExtras(active: boolean): HeatView {
  const p = useHeatPrefs()
  const [view, setView] = useState<HeatView>(EMPTY)
  const q = p.small ? p.regions.join(',') : ''
  usePolling(async (signal) => {
    const d = await apiJson<{ items: Thermal[]; regions: HeatRegion[]; total: number; matching: number; updated: string | null }>(
      `/api/thermal/all?regions=${encodeURIComponent(q)}`, { signal })
    setView({ items: d.items, regions: d.regions, total: d.total, matching: d.matching, updated: d.updated })
  }, 300_000, active, q)
  return view
}

/** Stored (sizeable) sources first, then the extras that are not already among them. */
export function mergeHeat(stored: Thermal[], extra: Thermal[]): Thermal[] {
  const seen = new Set(stored.map((t) => t.id))
  return [...stored, ...extra.filter((t) => !seen.has(t.id))]
}
