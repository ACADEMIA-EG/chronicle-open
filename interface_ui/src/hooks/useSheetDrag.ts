import { useRef } from 'react'
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react'

/** Visible height of a collapsed ("peek") sheet: just its drag strip and header. */
export const SHEET_PEEK_PX = 56
/** Release within this fraction of a snap point and the sheet settles on it; anywhere else it stays where it was dropped. */
const SNAP_RANGE = 0.05
const SNAPS = [0.5, 1]
const DRAG_THRESHOLD_PX = 5

interface Options {
  /** The element whose height the sheet is a fraction of. */
  areaRef: RefObject<HTMLElement | null>
  frac: number
  onChange: (frac: number, final: boolean) => void
  onDragging: (dragging: boolean) => void
}

/**
 * Pointer handlers that turn an element into a bottom-sheet drag handle: drag to any height, tap to toggle
 * between peek and half. Pointer capture only starts once the finger has moved, so taps on buttons inside the
 * handle (e.g. the refresh button in a header) still work.
 */
export function useSheetDrag({ areaRef, frac, onChange, onDragging }: Options) {
  const drag = useRef<{ y: number; frac: number; h: number; moved: boolean } | null>(null)
  const clampFrac = (f: number, h: number) => Math.min(1, Math.max(SHEET_PEEK_PX / h, f))

  return {
    onPointerDown(e: ReactPointerEvent<HTMLElement>) {
      const h = areaRef.current?.getBoundingClientRect().height
      if (!h || (e.pointerType === 'mouse' && e.button !== 0)) return
      drag.current = { y: e.clientY, frac, h, moved: false }
      // Capture up front (a mouse that jumps off the strip would otherwise lose the drag), except on buttons, which need their click.
      if (!(e.target as HTMLElement).closest('button, a, input, select')) e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove(e: ReactPointerEvent<HTMLElement>) {
      const d = drag.current
      if (!d) return
      const dy = d.y - e.clientY
      if (!d.moved) {
        if (Math.abs(dy) < DRAG_THRESHOLD_PX) return
        d.moved = true
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId)
        onDragging(true)
      }
      onChange(clampFrac(d.frac + dy / d.h, d.h), false)
    },
    onPointerUp(e: ReactPointerEvent<HTMLElement>) {
      const d = drag.current
      drag.current = null
      if (!d) return
      if (!d.moved) {
        // A tap on the bare strip toggles; taps on buttons inside the header are theirs.
        if ((e.target as HTMLElement).closest('button, a, input, select')) return
        onChange(frac > 0.3 ? SHEET_PEEK_PX / d.h : 0.5, true)
        return
      }
      const f = clampFrac(d.frac + (d.y - e.clientY) / d.h, d.h)
      const snap = [SHEET_PEEK_PX / d.h, ...SNAPS].find((s) => Math.abs(s - f) < SNAP_RANGE)
      onChange(snap ?? f, true)
      onDragging(false)
    },
    onPointerCancel() {
      if (drag.current?.moved) onChange(frac, true)
      drag.current = null
      onDragging(false)
    },
  }
}
