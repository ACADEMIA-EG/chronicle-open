/** "See it in the sky": a real survey photograph (optical, near-infrared or mid-infrared) centred on the selected star or galaxy, loaded only when asked. */
import { useState } from 'react'
import type { RealPoint } from '../lib/measure'
import { BANDS, FOV_MAX_ARCMIN, FOV_MIN_ARCMIN, SERVICE_CREDIT, aladinUrl, clampFov, defaultFovArcmin, formatFov, hasSky, saturates, skyUrl, type SkyBand } from '../lib/skyimage'

export default function SkyImage({ point, sizeArcmin, magnitude }: { point: RealPoint | null | undefined; sizeArcmin?: number | null; magnitude?: number | null }) {
  // the caller gives this a key per object, so each object starts shut at its own default field of view
  const [open, setOpen] = useState(false)
  const [band, setBand] = useState<SkyBand>('optical')
  const [fov, setFov] = useState<number | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  if (!hasSky(point)) return null
  const field = fov ?? defaultFovArcmin(point.kind, sizeArcmin, magnitude)
  const info = BANDS.find((b) => b.id === band) ?? BANDS[0]
  const src = skyUrl(point.ra, point.dec, field, band)
  const label = point.kind === 'exoplanet' ? `${point.name}'s star` : point.name
  return (
    <section className="sky" aria-label="Sky survey picture">
      <button type="button" className="chip sky__toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        🔭 {open ? 'Hide the sky picture' : 'See it in the sky'}
      </button>
      {open && (
        <div className="sky__body">
          <div className="sky__bands" role="group" aria-label="Kind of light">
            {BANDS.map((b) => <button key={b.id} type="button" className="chip" aria-pressed={band === b.id} onClick={() => { setBand(b.id); setFailed(null) }}>{b.label}</button>)}
          </div>
          <div className="sky__frame">
            {failed === src
              ? <p className="sky__fail" role="alert">The sky picture could not be loaded (it comes from the CDS servers in Strasbourg). <a href={aladinUrl(point.ra, point.dec, field, band)} target="_blank" rel="noopener noreferrer">Open it in Aladin</a></p>
              : <img src={src} alt={`${info.label} survey picture of the sky around ${label}, ${formatFov(field)} across`} width={512} height={512} decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(src)} />}
            <i className="sky__tick sky__tick--n" aria-hidden="true" /><i className="sky__tick sky__tick--s" aria-hidden="true" /><i className="sky__tick sky__tick--e" aria-hidden="true" /><i className="sky__tick sky__tick--w" aria-hidden="true" />
          </div>
          <div className="sky__zoom" role="group" aria-label="Field of view">
            <button type="button" className="chip" disabled={field <= FOV_MIN_ARCMIN} onClick={() => setFov(clampFov(field / 2))} aria-label="Zoom in">＋ Closer</button>
            <span>{formatFov(field)} across</span>
            <button type="button" className="chip" disabled={field >= FOV_MAX_ARCMIN} onClick={() => setFov(clampFov(field * 2))} aria-label="Zoom out">－ Wider</button>
          </div>
          <p className="sky__caption">
            A real photograph of the sky, centred on {label} (the marks around the middle point at it). {info.survey}. <a href={aladinUrl(point.ra, point.dec, field, band)} target="_blank" rel="noopener noreferrer">Explore it in Aladin</a>
          </p>
          {point.kind !== 'galaxy' && saturates(magnitude) && <p className="sky__warn" role="note">This star is so bright that it saturates the survey plates, so expect glare, spikes and odd colours around it. That is the survey, not the sky; fainter stars nearby show up better when you zoom out.</p>}
          <details className="sky__credit"><summary>Credits</summary><p>{info.credit} {SERVICE_CREDIT}</p></details>
        </div>
      )}
    </section>
  )
}
