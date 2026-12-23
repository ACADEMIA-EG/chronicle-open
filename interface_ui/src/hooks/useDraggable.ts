import { useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'

/**
 * Lets a floating card be dragged by a handle. Spread `grip` on the handle element and `style` on the card.
 * Buttons inside the handle keep working (a drag never starts on them); a double-tap on the handle puts the card back.
 */
export function useDraggable() {
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
  const grip = {
    onPointerDown(e: ReactPointerEvent<HTMLElement>) {
      if ((e.target as HTMLElement).closest('button, a, input, select')) return
      drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove(e: ReactPointerEvent<HTMLElement>) {
      const d = drag.current
      if (d) setOffset({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y })
    },
    onPointerUp() { drag.current = null },
    onPointerCancel() { drag.current = null },
    onDoubleClick(e: ReactPointerEvent<HTMLElement> | React.MouseEvent<HTMLElement>) {
      if (!(e.target as HTMLElement).closest('button, a, input, select')) setOffset({ x: 0, y: 0 })
    },
    style: { touchAction: 'none', cursor: 'grab' } as CSSProperties,
  }
  const style: CSSProperties = { transform: `translate(${offset.x}px, ${offset.y}px)` }
  return { grip, style }
}
