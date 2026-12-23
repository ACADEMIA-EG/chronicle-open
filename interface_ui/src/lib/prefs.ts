/** Small display preferences kept in this browser (set from the settings panel). */
import { useSyncExternalStore } from 'react'

export type Quality = 'auto' | 'low'
const KEY = 'chronos.quality'

function load(): Quality {
  try { return localStorage.getItem(KEY) === 'low' ? 'low' : 'auto' } catch { return 'auto' }
}

let quality: Quality = load()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export function setQuality(q: Quality): void {
  quality = q
  try { localStorage.setItem(KEY, q) } catch { /* not remembered */ }
  listeners.forEach((l) => l())
}

/** 'low' draws the 3D scenes at normal pixel density (lighter on batteries and older phones); 'auto' allows retina sharpness. */
export function useQuality(): Quality {
  return useSyncExternalStore(subscribe, () => quality, () => 'auto' as Quality)
}

// ─── Control labels: icons only (default, saves screen) or icons with words ───
export type ControlLabels = 'icons' | 'text'
const LABELS_KEY = 'chronos.controlLabels'
function loadLabels(): ControlLabels { try { return localStorage.getItem(LABELS_KEY) === 'text' ? 'text' : 'icons' } catch { return 'icons' } }
let controlLabels: ControlLabels = loadLabels()
const labelListeners = new Set<() => void>()
const subscribeLabels = (l: () => void) => { labelListeners.add(l); return () => { labelListeners.delete(l) } }

export function setControlLabels(v: ControlLabels): void {
  controlLabels = v
  try { localStorage.setItem(LABELS_KEY, v) } catch { /* not remembered */ }
  labelListeners.forEach((l) => l())
}

/** 'icons': the scene controls show only an icon (the name is in the tooltip and read out by screen readers); 'text': icon and name. */
export function useControlLabels(): ControlLabels {
  return useSyncExternalStore(subscribeLabels, () => controlLabels, () => 'icons' as ControlLabels)
}
