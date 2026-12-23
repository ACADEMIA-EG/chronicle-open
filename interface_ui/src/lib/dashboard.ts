/**
 * The rearrangeable desktop dashboard: which panel sits in which slot, how wide the side columns are and where the top/bottom split is.
 * Pure helpers (no DOM) so the rules are unit-tested; `hooks/useDashboard.ts` keeps the state in this browser's localStorage.
 */
export type PanelKey = 'temporal' | 'earth' | 'orbital' | 'synthesis'
export type SlotKey = 'tl' | 'bl' | 'tr' | 'br' | 'r'

/** Slots in order: left column top/bottom, then the right column (two slots, or one tall slot in the public lite view). */
export const slotsFor = (lite: boolean): SlotKey[] => (lite ? ['tl', 'bl', 'r'] : ['tl', 'bl', 'tr', 'br'])
export const defaultOrder = (lite: boolean): PanelKey[] => (lite ? ['temporal', 'orbital', 'earth'] : ['temporal', 'orbital', 'earth', 'synthesis'])

export const COL_MIN = 220
export const COL_MAX = 520
export const CENTER_MIN = 380
export const SPLIT_MIN = 0.25
export const SPLIT_MAX = 0.75

export interface DashPrefs {
  /** Panels in slot order; null = the default arrangement. */
  order: PanelKey[] | null
  /** Side column widths in px; null = the stylesheet's default. */
  left: number | null
  right: number | null
  /** Share of the height the top row takes (0.5 = even); null = even. */
  split: number | null
  /** A side column folded away, so the scene gets its width. */
  hideLeft: boolean
  hideRight: boolean
}

export const EMPTY: DashPrefs = { order: null, left: null, right: null, split: null, hideLeft: false, hideRight: false }

/** Which side column a slot is in. */
export const columnOf = (slot: SlotKey): 'left' | 'right' => (slot === 'tl' || slot === 'bl' ? 'left' : 'right')

/** A saved order is only used if it is exactly a permutation of this view's panels (the lite view has fewer). */
export function normalizeOrder(order: unknown, lite: boolean): PanelKey[] | null {
  const want = defaultOrder(lite)
  if (!Array.isArray(order) || order.length !== want.length) return null
  return want.every((p) => order.includes(p)) && new Set(order).size === want.length ? (order as PanelKey[]) : null
}

export function swapPanels(order: PanelKey[], a: PanelKey, b: PanelKey): PanelKey[] {
  const i = order.indexOf(a), j = order.indexOf(b)
  if (i < 0 || j < 0 || i === j) return order
  const next = [...order]
  ;[next[i], next[j]] = [next[j], next[i]]
  return next
}

export const slotOf = (order: PanelKey[], panel: PanelKey, lite: boolean): SlotKey => slotsFor(lite)[Math.max(0, order.indexOf(panel))]

/** The grid cell of a slot (the centre column is the Space view's). */
export function gridArea(slot: SlotKey): { gridColumn: number; gridRow: string } {
  switch (slot) {
    case 'tl': return { gridColumn: 1, gridRow: '1' }
    case 'bl': return { gridColumn: 1, gridRow: '2' }
    case 'tr': return { gridColumn: 3, gridRow: '1' }
    case 'br': return { gridColumn: 3, gridRow: '2' }
    case 'r': return { gridColumn: 3, gridRow: '1 / 3' }
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Keep both side columns in range and leave the centre at least CENTER_MIN wide. */
export function clampColumns(left: number, right: number, total: number, changed: 'left' | 'right'): { left: number; right: number } {
  let l = clamp(left, COL_MIN, COL_MAX), r = clamp(right, COL_MIN, COL_MAX)
  const room = Math.max(COL_MIN * 2, total - CENTER_MIN)
  if (l + r > room) {
    // the column being dragged yields first; if the other one is wide too, it gives way as well
    if (changed === 'left') { l = Math.max(COL_MIN, room - r); r = Math.max(COL_MIN, room - l) } else { r = Math.max(COL_MIN, room - l); l = Math.max(COL_MIN, room - r) }
  }
  return { left: Math.round(l), right: Math.round(r) }
}

export const clampSplit = (v: number): number => Math.round(clamp(v, SPLIT_MIN, SPLIT_MAX) * 1000) / 1000

/** CSS for the grid when the user has customised the sizes (otherwise the stylesheet decides). */
export function gridTemplates(p: DashPrefs, defaults: { left: number; right: number }): { columns?: string; rows?: string } {
  const out: { columns?: string; rows?: string } = {}
  if (p.left != null || p.right != null || p.hideLeft || p.hideRight) out.columns = `${p.hideLeft ? 0 : p.left ?? defaults.left}px minmax(0, 1fr) ${p.hideRight ? 0 : p.right ?? defaults.right}px`
  if (p.split != null) out.rows = `minmax(0, ${(p.split * 2).toFixed(3)}fr) minmax(0, ${((1 - p.split) * 2).toFixed(3)}fr)`
  return out
}

export const isCustom = (p: DashPrefs): boolean => p.order != null || p.left != null || p.right != null || p.split != null || p.hideLeft || p.hideRight

/** Read saved prefs defensively (anything malformed falls back to the defaults). */
export function parsePrefs(raw: string | null, lite: boolean): DashPrefs {
  try {
    const j = raw ? JSON.parse(raw) : null
    if (!j || typeof j !== 'object') return EMPTY
    const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : null)
    return { order: normalizeOrder(j.order, lite), left: num(j.left, COL_MIN, COL_MAX), right: num(j.right, COL_MIN, COL_MAX), split: num(j.split, SPLIT_MIN, SPLIT_MAX), hideLeft: j.hideLeft === true, hideRight: j.hideRight === true }
  } catch { return EMPTY }
}
