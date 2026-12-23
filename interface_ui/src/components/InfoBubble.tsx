/**
 * A short explanation that stays out of the way. Each panel gets one: a small circle in its bottom-right corner that opens a card
 * (drag it by its title, minimise it back to the circle, or close it altogether). The ⓘ button in the panel header toggles it.
 * Place the bubble inside the panel's section (the nearest positioned ancestor), not inside its scrolling content.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { setBubble, useBubble } from '../lib/infoBubbles'

const CIRCLE = 34
const MARGIN = 8

export function InfoToggle({ id, label = 'Explain this panel' }: { id: string; label?: string }) {
  const st = useBubble(id)
  return (
    <button type="button" className="info-toggle" aria-pressed={st.mode === 'open'} aria-label={label} title={label}
      onClick={() => setBubble(id, { mode: st.mode === 'open' ? 'closed' : 'open' })}>ⓘ</button>
  )
}

export default function InfoBubble({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const st = useBubble(id)
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ px: number; py: number; ox: number; oy: number; moved: boolean } | null>(null)
  const [live, setLive] = useState<{ x: number; y: number } | null>(null) // the offset while a drag is in progress
  const [box, setBox] = useState({ W: 0, H: 0, w: CIRCLE, h: CIRCLE })

  // keep the bubble inside its panel as the panel (or the card's content) changes size
  useEffect(() => {
    const el = ref.current, parent = el?.offsetParent as HTMLElement | null
    if (!el || !parent) return
    const read = () => setBox({ W: parent.clientWidth, H: parent.clientHeight, w: el.offsetWidth, h: el.offsetHeight })
    read()
    const ro = new ResizeObserver(read)
    ro.observe(parent)
    ro.observe(el)
    return () => ro.disconnect()
  }, [st.mode])

  const clampX = (v: number) => Math.min(0, Math.max(v, -(box.W - box.w - 2 * MARGIN)))
  const clampY = (v: number) => Math.min(0, Math.max(v, -(box.H - box.h - 2 * MARGIN)))
  const off = live ?? { x: st.x, y: st.y }
  const x = box.W ? clampX(off.x) : off.x, y = box.H ? clampY(off.y) : off.y

  const down = (e: ReactPointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button')) return
    drag.current = { px: e.clientX, py: e.clientY, ox: x, oy: y, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const move = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.px, dy = e.clientY - d.py
    if (!d.moved && Math.hypot(dx, dy) < 5) return
    d.moved = true
    setLive({ x: clampX(d.ox + dx), y: clampY(d.oy + dy) })
  }
  const up = (circle: boolean) => () => {
    const d = drag.current
    drag.current = null
    if (d?.moved && live) setBubble(id, { x: live.x, y: live.y })
    else if (d && circle) setBubble(id, { mode: 'open' }) // a tap on the circle opens the card
    setLive(null)
  }

  if (st.mode === 'closed') return null
  const style = { right: MARGIN, bottom: MARGIN, transform: `translate(${x}px, ${y}px)` }

  if (st.mode === 'min') {
    return (
      <div ref={ref} className="info-circle" style={{ ...style, touchAction: 'none' }} role="button" tabIndex={0} aria-label={`${title}: show the short explanation`}
        title="About this panel (tap to read, drag to move)" onPointerDown={down} onPointerMove={move} onPointerUp={up(true)} onPointerCancel={() => { drag.current = null; setLive(null) }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setBubble(id, { mode: 'open' }) }}>ⓘ</div>
    )
  }
  return (
    <div ref={ref} className="info-card" style={style} role="dialog" aria-label={title}>
      <div className="info-card__head" style={{ touchAction: 'none', cursor: 'grab' }} onPointerDown={down} onPointerMove={move} onPointerUp={up(false)} onPointerCancel={() => { drag.current = null; setLive(null) }}>
        <span>{title}</span>
        <button type="button" className="icon-btn icon-btn--sm" onClick={() => setBubble(id, { mode: 'min' })} aria-label="Minimise to a circle" title="Minimise to a circle">–</button>
        <button type="button" className="icon-btn icon-btn--sm" onClick={() => setBubble(id, { mode: 'closed' })} aria-label="Close" title="Close (the ⓘ in the panel header brings it back)">✕</button>
      </div>
      <div className="info-card__body">{children}</div>
    </div>
  )
}
