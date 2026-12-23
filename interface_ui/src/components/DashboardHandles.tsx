/**
 * Drag handles on the desktop grid's seams: the two column edges resize the side columns, and one line across each side column moves the
 * top/bottom split. Double-click a handle to put that seam back. They live in the grid container (absolutely positioned) so they never
 * cover a panel's scrollbar.
 */
import { useCallback, useEffect, useState, type PointerEvent as RPointerEvent, type RefObject } from 'react'
import { clampColumns, clampSplit } from '../lib/dashboard'

interface Metrics { cols: number[]; rows: number[]; padL: number; padR: number; rect: DOMRect }

function measure(el: HTMLElement): Metrics {
  const cs = getComputedStyle(el)
  return { cols: cs.gridTemplateColumns.split(' ').map(parseFloat), rows: cs.gridTemplateRows.split(' ').map(parseFloat),
    padL: parseFloat(cs.paddingLeft) || 0, padR: parseFloat(cs.paddingRight) || 0, rect: el.getBoundingClientRect() }
}

export default function DashboardHandles({ mainRef, lite, version, hideLeft = false, hideRight = false, onColumns, onSplit, onResetColumns, onResetSplit }: {
  hideLeft?: boolean
  hideRight?: boolean
  mainRef: RefObject<HTMLElement | null>
  lite: boolean
  /** Changes whenever the saved layout changes, so the handles re-measure. */
  version: string
  onColumns: (left: number, right: number) => void
  onSplit: (split: number) => void
  onResetColumns: () => void
  onResetSplit: () => void
}) {
  const [m, setM] = useState<Metrics | null>(null)
  useEffect(() => {
    const el = mainRef.current
    if (!el) return
    const update = () => setM(measure(el))
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [mainRef, version])

  const drag = useCallback((onMove: (e: PointerEvent, mm: Metrics) => void) => (e: RPointerEvent<HTMLElement>) => {
    const el = mainRef.current
    if (!el || e.button !== 0) return
    e.preventDefault()
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => onMove(ev, measure(el))
    const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up) }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
    target.addEventListener('pointercancel', up)
  }, [mainRef])

  if (!m || m.cols.length < 3 || m.rows.length < 2) return null
  const [l, , r] = m.cols
  const total = m.rect.width - m.padL - m.padR
  const leftEdge = m.padL + l, rightEdge = m.rect.width - m.padR - r
  const rowY = m.rows[0]

  const dragLeft = drag((ev, mm) => { const c = clampColumns(ev.clientX - mm.rect.left - mm.padL, mm.cols[2], mm.rect.width - mm.padL - mm.padR, 'left'); onColumns(c.left, c.right) })
  const dragRight = drag((ev, mm) => { const c = clampColumns(mm.cols[0], mm.rect.right - mm.padR - ev.clientX, mm.rect.width - mm.padL - mm.padR, 'right'); onColumns(c.left, c.right) })
  const dragSplit = drag((ev, mm) => onSplit(clampSplit((ev.clientY - mm.rect.top) / mm.rect.height)))
  void total

  return (
    <>
      {!hideLeft && <div className="dash-handle dash-handle--v" role="separator" aria-orientation="vertical" aria-label="Resize the left column (double-click to reset)"
        style={{ left: leftEdge - 4 }} onPointerDown={dragLeft} onDoubleClick={onResetColumns} />}
      {!hideRight && <div className="dash-handle dash-handle--v" role="separator" aria-orientation="vertical" aria-label="Resize the right column (double-click to reset)"
        style={{ left: rightEdge - 4 }} onPointerDown={dragRight} onDoubleClick={onResetColumns} />}
      {!hideLeft && <div className="dash-handle dash-handle--h" role="separator" aria-orientation="horizontal" aria-label="Move the split between the top and bottom panels (double-click to reset)"
        style={{ top: rowY - 4, left: m.padL, width: l }} onPointerDown={dragSplit} onDoubleClick={onResetSplit} />}
      {!lite && !hideRight && (
        <div className="dash-handle dash-handle--h" role="separator" aria-orientation="horizontal" aria-label="Move the split between the top and bottom panels (double-click to reset)"
          style={{ top: rowY - 4, left: rightEdge + 1, width: r }} onPointerDown={dragSplit} onDoubleClick={onResetSplit} />
      )}
    </>
  )
}
