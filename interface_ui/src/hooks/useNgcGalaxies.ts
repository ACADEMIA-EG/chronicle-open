/** Loads the OpenNGC galaxy survey (a ~200 KB chunk) the first time it is wanted, then keeps it. */
import { useEffect, useState } from 'react'
import { parseNgc, type NgcData, type NgcRaw } from '../lib/ngc'

let cached: Promise<NgcData> | null = null

export function loadNgc(): Promise<NgcData> {
  cached ??= import('../data/galaxies-ngc.json').then((m) => parseNgc(m.default as unknown as NgcRaw))
  return cached
}

export function useNgcGalaxies(enabled: boolean): NgcData | null {
  const [data, setData] = useState<NgcData | null>(null)
  useEffect(() => {
    if (!enabled || data) return
    let live = true
    loadNgc().then((d) => { if (live) setData(d) }).catch(() => {})
    return () => { live = false }
  }, [enabled, data])
  return data
}
