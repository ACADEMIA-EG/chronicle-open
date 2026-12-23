/** Loads the exoplanet archive snapshot (a 700 KB chunk) the first time it is wanted, then keeps it. */
import { useEffect, useState } from 'react'
import { parseExoplanets, type ExoData } from '../lib/exoplanets'

let cached: Promise<ExoData> | null = null

export function loadExoplanets(): Promise<ExoData> {
  cached ??= import('../data/exoplanets.json').then((m) => parseExoplanets(m.default as never))
  return cached
}

export function useExoplanets(enabled: boolean): ExoData | null {
  const [data, setData] = useState<ExoData | null>(null)
  useEffect(() => {
    if (!enabled || data) return
    let live = true
    loadExoplanets().then((d) => { if (live) setData(d) }).catch(() => {})
    return () => { live = false }
  }, [enabled, data])
  return data
}
