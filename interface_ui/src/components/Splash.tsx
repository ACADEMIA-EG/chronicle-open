/**
 * Boot splash. index.html paints the same markup before JS loads; this overlay takes over when React mounts,
 * shows the Epoch Boot lines as they print, and fades out once the sequence has finished.
 */
import { useEffect, useState } from 'react'

interface SplashProps {
  lines: string[]
  done: boolean
}

const MIN_MS = 700   // never flash: always visible at least this long
const FADE_MS = 500  // keep in sync with .splash transition in index.html
const MAX_MS = 2500  // a slow or dead boot endpoint must never trap the user behind the splash
const MAX_LOG = 6

export default function Splash({ lines, done }: SplashProps) {
  const [minElapsed, setMinElapsed] = useState(false)
  const [forced, setForced] = useState(false)
  const [gone, setGone] = useState(false)
  const leaving = forced || (done && minElapsed)

  useEffect(() => {
    const t = window.setTimeout(() => setMinElapsed(true), MIN_MS)
    const cap = window.setTimeout(() => setForced(true), MAX_MS)
    return () => { window.clearTimeout(t); window.clearTimeout(cap) }
  }, [])

  useEffect(() => {
    if (!leaving) return
    const t = window.setTimeout(() => setGone(true), FADE_MS)
    return () => window.clearTimeout(t)
  }, [leaving])

  if (gone) return null
  return (
    <div className={`splash ${leaving ? 'splash--out' : ''}`} role="status" aria-label="Chronicle starting">
      <img className="splash__logo" src="/icon.svg" alt="" />
      <div className="splash__title">CHRONICLE</div>
      <div className="splash__log" aria-hidden="true">
        {lines.slice(-MAX_LOG).map((l, i) => <div key={`${lines.length}-${i}`}>{l}</div>)}
      </div>
    </div>
  )
}
