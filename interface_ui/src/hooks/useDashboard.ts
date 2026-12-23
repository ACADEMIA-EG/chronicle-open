/** The desktop dashboard's saved layout (panel order, column widths, row split) in this browser's localStorage. */
import { useCallback, useState } from 'react'
import { EMPTY, isCustom, parsePrefs, swapPanels, defaultOrder, type DashPrefs, type PanelKey } from '../lib/dashboard'

const KEY = 'chronos.dashboard'

function read(lite: boolean): DashPrefs {
  try { return parsePrefs(localStorage.getItem(KEY), lite) } catch { return EMPTY }
}

export function useDashboard(lite: boolean) {
  const [prefs, setPrefs] = useState<DashPrefs>(() => read(lite))
  const update = useCallback((fn: (p: DashPrefs) => DashPrefs) => {
    setPrefs((prev) => {
      const next = fn(prev)
      try { if (isCustom(next)) localStorage.setItem(KEY, JSON.stringify(next)); else localStorage.removeItem(KEY) } catch { /* private mode: the layout just won't be remembered */ }
      return next
    })
  }, [])
  return {
    prefs,
    custom: isCustom(prefs),
    order: prefs.order ?? defaultOrder(lite),
    swap: useCallback((a: PanelKey, b: PanelKey) => update((p) => ({ ...p, order: swapPanels(p.order ?? defaultOrder(lite), a, b) })), [update, lite]),
    setColumns: useCallback((left: number, right: number) => update((p) => ({ ...p, left, right })), [update]),
    setSplit: useCallback((split: number) => update((p) => ({ ...p, split })), [update]),
    toggleFold: useCallback((side: 'left' | 'right') => update((p) => (side === 'left' ? { ...p, hideLeft: !p.hideLeft } : { ...p, hideRight: !p.hideRight })), [update]),
    resetColumns: useCallback(() => update((p) => ({ ...p, left: null, right: null })), [update]),
    resetSplit: useCallback(() => update((p) => ({ ...p, split: null })), [update]),
    reset: useCallback(() => update(() => EMPTY), [update]),
  }
}
