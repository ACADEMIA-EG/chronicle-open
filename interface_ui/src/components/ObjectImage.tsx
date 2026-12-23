/** A real NASA picture of the selected object, with its credit and a plain line on what kind of picture it is. Tap for the large version. */
import { useEffect, useRef, useState } from 'react'
import { creditLine, imageFor, prettyDate } from '../lib/imagery'

export default function ObjectImage({ id, compact = false }: { id: string | null | undefined; compact?: boolean }) {
  const img = imageFor(id)
  const [failed, setFailed] = useState<string | null>(null)
  const [big, setBig] = useState(false)
  const dlg = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = dlg.current
    if (!d) return
    if (big && !d.open) d.showModal()
    if (!big && d.open) d.close()
  }, [big])
  if (!img) return null
  if (failed === img.nasaId) return <p className="obj-img__fail">The picture could not be loaded (it comes from NASA’s servers). <a href={img.page} target="_blank" rel="noopener noreferrer">Open it at NASA</a></p>
  return (
    <figure className={`obj-img${compact ? ' obj-img--compact' : ''}`}>
      <button type="button" className="obj-img__btn" onClick={() => setBig(true)} aria-label={`Enlarge: ${img.title}`}>
        <img src={compact ? img.small : img.medium} alt={img.title} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(img.nasaId)} />
      </button>
      <figcaption>
        <span className="obj-img__note">{img.note}</span>
        <span className="obj-img__credit">{creditLine(img)} · {prettyDate(img.date)} · <a href={img.page} target="_blank" rel="noopener noreferrer">Source</a></span>
      </figcaption>
      <dialog ref={dlg} className="obj-img__dialog" aria-label={img.title} onClose={() => setBig(false)} onClick={(e) => { if (e.target === dlg.current) setBig(false) }}>
        <div className="obj-img__big">
          <img src={img.large} alt={img.title} referrerPolicy="no-referrer" />
          <p><strong>{img.title}</strong><br />{img.note}<br /><span>{creditLine(img)} · {prettyDate(img.date)} · <a href={img.page} target="_blank" rel="noopener noreferrer">Source at NASA</a></span></p>
          <button type="button" className="chip" onClick={() => setBig(false)}>Close</button>
        </div>
      </dialog>
    </figure>
  )
}
