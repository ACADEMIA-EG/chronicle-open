/** The fold buttons' icon: a window with the side column shaded and an arrow that points the way it will move (out to fold it away, in to bring it back). */
export default function FoldIcon({ side, folded }: { side: 'left' | 'right'; folded: boolean }) {
  const colX = side === 'left' ? 3 : 12
  const d = (side === 'left' ? -1 : 1) * (folded ? -1 : 1)        // -1 points left, +1 points right
  const cx = side === 'left' ? 12.5 : 7.5
  return (
    <svg viewBox="0 0 20 16" width="20" height="16" aria-hidden="true">
      <rect x="1" y="1" width="18" height="14" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <rect x={colX} y="3.5" width="5" height="9" rx="1" fill="currentColor" opacity={folded ? 0.25 : 0.85} />
      <path d={`M${cx - d * 1.4} 5.5 L${cx + d * 1.4} 8 L${cx - d * 1.4} 10.5`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
