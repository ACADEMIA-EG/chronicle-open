/**
 * State of the info bubbles (one per panel): open as a card, minimised to a draggable circle, or closed.
 * Remembered in this browser; x/y are the bubble's offset from its home corner (bottom-right of its panel), never positive.
 */
import { useSyncExternalStore } from 'react'

export type BubbleMode = 'open' | 'min' | 'closed'
export interface BubbleState { mode: BubbleMode; x: number; y: number }

const KEY = 'chronos.info'
const DEFAULT: BubbleState = { mode: 'min', x: 0, y: 0 } // first visit: a quiet circle, nothing in the way

function load(): Record<string, BubbleState> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Partial<BubbleState>>
    const out: Record<string, BubbleState> = {}
    for (const [k, v] of Object.entries(raw)) {
      if (v && (v.mode === 'open' || v.mode === 'min' || v.mode === 'closed')) out[k] = { mode: v.mode, x: Number.isFinite(v.x) ? Math.min(0, v.x as number) : 0, y: Number.isFinite(v.y) ? Math.min(0, v.y as number) : 0 }
    }
    return out
  } catch { return {} }
}

let all = load()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export const getBubble = (id: string): BubbleState => all[id] ?? DEFAULT

export function setBubble(id: string, patch: Partial<BubbleState>): void {
  all = { ...all, [id]: { ...getBubble(id), ...patch } }
  try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* not remembered */ }
  listeners.forEach((l) => l())
}

export function useBubble(id: string): BubbleState {
  return useSyncExternalStore(subscribe, () => getBubble(id), () => DEFAULT)
}
