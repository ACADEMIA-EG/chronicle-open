/**
 * The guided tour: asks what you want to see, then plays a short show over the scene: the camera flies to each stop and a card tells it
 * in plain words with one real, computed number. Pause, step back/forward or stop at any time; with reduced motion it starts paused.
 * The host (dashboard or workspace) applies each step to its own scene.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useExoplanets } from '../hooks/useExoplanets'
import { useStarCatalog } from '../lib/sky'
import ObjectImage from './ObjectImage'
import { THEMES, THEME_LAYERS, buildTour, type ThemeId, type TourStep } from '../lib/tour'

export interface TourLayers { stars?: boolean; galaxies?: boolean; exoplanets?: boolean }

const COMPACT_KEY = 'chronos.tourCompact'
const readCompact = () => { try { return localStorage.getItem(COMPACT_KEY) === '1' } catch { return false } }
const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export default function Tour({ onStep, onLayers, onClose }: {
  /** Show this stop in the scene (epoch, object to fly to, Earth layer, sky year). */
  onStep: (s: TourStep) => void
  /** Layers the theme needs switched on while it plays (null when the tour ends). */
  onLayers: (l: TourLayers | null) => void
  onClose: () => void
}) {
  const [theme, setTheme] = useState<ThemeId | null>(null)
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  // Folded down to a one-line strip so the scene has the screen; remembered for next time.
  const [compact, setCompact] = useState(readCompact)
  const card = useRef<HTMLDivElement>(null)
  const stars = useStarCatalog(true)
  const exo = useExoplanets(theme === 'worlds')
  const year = new Date().getFullYear()
  const tour = useMemo(() => (theme ? buildTour(theme, { stars, exo, year }) : null), [theme, stars, exo, year])
  const steps = useMemo(() => tour?.steps ?? [], [tour])
  const ended = !!tour && tour.ready && index >= steps.length
  const step = tour?.ready && index < steps.length ? steps[index] : null

  useEffect(() => { card.current?.focus() }, [theme])

  // show the current stop in the scene
  useEffect(() => { if (step) onStep(step) }, [step, onStep])

  // move on by itself after the stop has had its time
  useEffect(() => {
    if (!step || paused) return
    const t = window.setTimeout(() => setIndex((i) => i + 1), step.ms)
    return () => window.clearTimeout(t)
  }, [step, paused])

  const close = useCallback(() => { onLayers(null); onClose() }, [onLayers, onClose])
  const begin = (id: ThemeId) => { setTheme(id); setIndex(0); setPaused(reduced()); onLayers(THEME_LAYERS[id]) }
  const back = () => setIndex((i) => Math.max(0, i - 1))
  const next = () => setIndex((i) => Math.min(steps.length, i + 1))
  const fold = (v: boolean) => { setCompact(v); try { localStorage.setItem(COMPACT_KEY, v ? '1' : '0') } catch { /* not remembered */ } }
  const again = () => { setTheme(null); onLayers(null) }

  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); close() }
    else if (e.key === 'ArrowRight' && theme) next()
    else if (e.key === 'ArrowLeft' && theme) back()
  }

  return (
    <div ref={card} className={`tour-card${compact && step ? ' tour-card--compact' : ''}`} role="region" aria-label="Guided tour" tabIndex={-1} onKeyDown={key}>
      {!theme && (
        <>
          <div className="tour-card__head">
            <h2 className="tour-card__title">What do you want to see?</h2>
            <button type="button" className="icon-btn" onClick={close} aria-label="Close the tour" title="Close">✕</button>
          </div>
          <p className="tour-card__sub">Pick a tour. It flies you there and explains each stop; stop it whenever you like.</p>
          <div className="tour-picks">
            {THEMES.map((t) => (
              <button key={t.id} type="button" className="tour-pick" onClick={() => begin(t.id)}>
                <span className="tour-pick__icon" aria-hidden="true">{t.icon}</span>
                <span className="tour-pick__text"><strong>{t.label}</strong><small>{t.blurb}</small></span>
              </button>
            ))}
            <button type="button" className="tour-pick tour-pick--surprise" onClick={() => begin(THEMES[Math.floor(Math.random() * THEMES.length)].id)}>
              <span className="tour-pick__icon" aria-hidden="true">✺</span>
              <span className="tour-pick__text"><strong>Surprise me</strong><small>A random one</small></span>
            </button>
          </div>
        </>
      )}

      {theme && tour && !tour.ready && <p className="tour-card__sub" role="status">Loading the catalogue…</p>}

      {theme && step && compact && (
        <>
          <div className="tour-strip">
            <button type="button" className="tour-strip__title" onClick={() => fold(false)} aria-label={`${step.title}, stop ${index + 1} of ${steps.length}. Open the tour card`} title="Open the tour card">
              <span>{index + 1}/{steps.length}</span><strong>{step.title}</strong>
            </button>
            <button type="button" className="icon-btn" onClick={back} disabled={index === 0} aria-label="Previous stop" title="Previous">◀</button>
            <button type="button" className="icon-btn" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Play' : 'Pause'} title={paused ? 'Play' : 'Pause'}>{paused ? '▶' : '❚❚'}</button>
            <button type="button" className="icon-btn" onClick={next} aria-label="Next stop" title="Next">▶▶</button>
            <button type="button" className="icon-btn" onClick={() => fold(false)} aria-label="Open the tour card" title="Open the card">▴</button>
            <button type="button" className="icon-btn" onClick={close} aria-label="Stop the tour" title="Stop">✕</button>
          </div>
          <div className="tour-bar" aria-hidden="true"><i key={`${theme}-${index}`} style={{ animationDuration: `${step.ms}ms`, animationPlayState: paused ? 'paused' : 'running' }} /></div>
        </>
      )}

      {theme && step && !compact && (
        <>
          <div className="tour-card__head">
            <span className="tour-card__count">{THEMES.find((t) => t.id === theme)?.label} · {index + 1} / {steps.length}</span>
            <span className="tour-card__btns">
              <button type="button" className="icon-btn" onClick={() => fold(true)} aria-label="Fold the card down" title="Fold down: see the scene">▾</button>
              <button type="button" className="icon-btn" onClick={close} aria-label="Stop the tour" title="Stop">✕</button>
            </span>
          </div>
          <h2 className="tour-card__title" aria-live="polite">{step.title}</h2>
          <p className="tour-card__text">{step.text}</p>
          <ObjectImage id={step.select} compact />
          {step.fact && <p className="tour-card__fact">{step.fact}</p>}
          <div className="tour-bar" aria-hidden="true"><i key={`${theme}-${index}`} style={{ animationDuration: `${step.ms}ms`, animationPlayState: paused ? 'paused' : 'running' }} /></div>
          <div className="tour-controls">
            <button type="button" className="icon-btn" onClick={back} disabled={index === 0} aria-label="Previous stop" title="Previous">◀</button>
            <button type="button" className="icon-btn tour-controls__main" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Play' : 'Pause'} title={paused ? 'Play' : 'Pause'}>{paused ? '▶' : '❚❚'}</button>
            <button type="button" className="icon-btn" onClick={next} aria-label="Next stop" title="Next">▶▶</button>
          </div>
        </>
      )}

      {ended && theme && (
        <>
          <div className="tour-card__head">
            <h2 className="tour-card__title">That was “{THEMES.find((t) => t.id === theme)?.label}”.</h2>
            <button type="button" className="icon-btn" onClick={close} aria-label="Close the tour" title="Close">✕</button>
          </div>
          <p className="tour-card__sub">Tap anything in the scene to read about it, or go again.</p>
          <div className="tour-end">
            <button type="button" className="chip" onClick={again}>Another tour</button>
            <button type="button" className="chip" onClick={() => begin(theme)}>Replay</button>
            <button type="button" className="chip" onClick={close}>Keep exploring</button>
          </div>
        </>
      )}
    </div>
  )
}
