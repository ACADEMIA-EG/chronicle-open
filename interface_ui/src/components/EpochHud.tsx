/**
 * HTML card that explains the active epoch scene and carries its controls
 * (year scrubber for the ancient sky, quake list for Earth, pass list for validation).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { EpochId } from '../state'
import { ControlChip } from './ControlChip'
import { SHELL_COLOR, SHELL_LABEL, type OrbitalCatalog, type Shell } from '../lib/orbit'
import type { SwarmStats } from './scenes'
import { CATALOG_ATTRIBUTION } from '../lib/stars'
import { CORE_INFO, type CoreLayer } from '../lib/core'
import { useDraggable } from '../hooks/useDraggable'
import { ANOMALY_COLOR, HAZARD_COLOR, depthColor, formatYear, issVisible, nearestStar, poleAt, type EarthData, type PolePoint, type SceneStar } from '../lib/sky'
import { cap, eventTitle } from '../lib/text'

interface EpochHudProps {
  epoch: Exclude<EpochId, 'CURRENT'>
  year: number
  onYear: (year: number) => void
  stars: SceneStar[]
  track: PolePoint[] | null
  selectedId: string | null
  earth: EarthData
  selectedQuake: string | null
  onSelectQuake: (id: string | null) => void
  selectedHazard: string | null
  onSelectHazard: (id: string | null) => void
  coreLayer: CoreLayer | null
  onCoreLayer: (layer: CoreLayer | null) => void
  catalog: OrbitalCatalog | null
  shells: Record<Shell, boolean>
  onToggleShell: (s: Shell) => void
  swarm: SwarmStats
  selectedSat: number | null
  onClearSat: () => void
  wide: boolean
  onWide: () => void
}

const YEAR_MIN = -13000
const YEAR_MAX = 15000
/** Play mode: years advance this fast, in steps small enough to look smooth but few enough (~12/s) not to re-render the whole app every frame. */
const PLAY_YEARS_PER_SECOND = 300
const PLAY_TICK_MS = 80

const PRESETS: { year: number; label: string }[] = [
  { year: -12000, label: '12,000 BCE · Vega' },
  { year: -2560, label: '2560 BCE · Thuban' },
  { year: 2026, label: 'Today · Polaris' },
  { year: 13600, label: '~13,600 · Vega again' },
]

function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(t)
  }, [intervalMs])
  return now
}

function countdown(ms: number): string {
  if (ms <= 0) return 'now'
  const m = Math.round(ms / 60_000)
  return m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)} h ${m % 60} min`
}

function Ancient({ year, onYear, stars, track, selectedId, details }: Pick<EpochHudProps, 'year' | 'onYear' | 'stars' | 'track' | 'selectedId'> & { details: boolean }) {
  const near = useMemo(() => (track ? nearestStar(stars, poleAt(track, year)) : null), [track, stars, year])
  const selected = stars.find((s) => s.id === selectedId)
  // Playing belongs to the star that was selected when it started: selecting another star ends it without an effect.
  const [play, setPlay] = useState<{ sel: string | null } | null>(null)
  const playing = play !== null && play.sel === selectedId
  const setPlaying = (on: boolean) => setPlay(on ? { sel: selectedId } : null)
  const yearRef = useRef(year)
  useEffect(() => { yearRef.current = year })

  // Play: sweep the years (looping at the end) until stopped; picking a year, a preset or a star stops it too.
  useEffect(() => {
    if (!playing) return
    let y = yearRef.current >= YEAR_MAX ? YEAR_MIN : yearRef.current
    let emitted = y
    const timer = window.setInterval(() => {
      if (Math.abs(yearRef.current - emitted) > 100) { setPlay(null); return } // someone else (a command) moved the year
      y += (PLAY_YEARS_PER_SECOND * PLAY_TICK_MS) / 1000
      if (y > YEAR_MAX) y = YEAR_MIN
      emitted = Math.round(y / 10) * 10
      onYear(emitted)
    }, PLAY_TICK_MS)
    return () => window.clearInterval(timer)
  }, [playing, onYear])
  const pickYear = (y: number) => { setPlaying(false); onYear(y) }

  return (
    <>
      <div className="epoch-hud__title">Ancient sky <span>Epoch II</span></div>
      {details && <p className="epoch-hud__text">
        Earth's axis wobbles once every ~25,800 years, so the pole star changes. The stars are fixed (J2000 sky); the
        <strong style={{ color: 'var(--epoch-green)' }}> green marker</strong> is where the axis pointed in the chosen year, riding the blue arc.
      </p>}
      <div className="epoch-hud__yearrow">
        <label className="epoch-hud__year" htmlFor="sky-year">{formatYear(year)}</label>
        <button type="button" className="chip epoch-hud__play" aria-pressed={playing} onClick={() => setPlaying(!playing)}>
          {playing ? '❚❚ Pause' : '▶ Play'}
        </button>
      </div>
      <input
        id="sky-year" className="epoch-hud__range" type="range" min={YEAR_MIN} max={YEAR_MAX} step={10} value={year}
        onChange={(e) => pickYear(Number(e.target.value))} aria-label="Year"
      />
      <div className="epoch-hud__chips">
        {PRESETS.map((p) => (
          <button key={p.year} type="button" className="chip" onClick={() => pickYear(p.year)}>{p.label}</button>
        ))}
      </div>
      {near && (
        <div className="epoch-hud__fact">
          Pole star then: <strong>{near.star.name}</strong>
          <span>{near.separation < 6 ? ` · ${near.separation.toFixed(1)}° from the pole` : ` · nearest tracked star, ${near.separation.toFixed(0)}° away`}</span>
        </div>
      )}
      {selected && (
        <div className="epoch-hud__fact"><div>
          <strong>{selected.name}</strong>
          {selected.designation && selected.designation !== selected.name ? ` (${selected.designation})` : ''}
          {selected.vmag != null ? ` · mag ${selected.vmag.toFixed(2)}` : ''}
          {selected.dist != null ? ` · ${selected.dist < 100 ? selected.dist.toFixed(1) : Math.round(selected.dist).toLocaleString()} light-years away` : ''}
          <span> · in {formatYear(year)}: RA {selected.ra.toFixed(2)}°, Dec {selected.dec.toFixed(2)}° (J2000 frame)</span>
        </div></div>
      )}
      {details && <div className="epoch-hud__fact epoch-hud__credit">{stars.some((s) => s.catalog) ? `${stars.length.toLocaleString()} stars. ${CATALOG_ATTRIBUTION}` : 'Loading the star catalogue…'}</div>}
      {!track && <div className="epoch-hud__fact">Loading the pole's path…</div>}
    </>
  )
}

function Hardware({ earth, selectedQuake, onSelectQuake, selectedHazard, onSelectHazard, coreLayer, onCoreLayer, details }: Pick<EpochHudProps, 'earth' | 'selectedQuake' | 'onSelectQuake' | 'selectedHazard' | 'onSelectHazard' | 'coreLayer' | 'onCoreLayer'> & { details: boolean }) {
  const strongest = useMemo(
    () => [...earth.quakes].sort((a, b) => Number(!!b.anomaly) - Number(!!a.anomaly) || (b.magnitude ?? 0) - (a.magnitude ?? 0)).slice(0, 3),
    [earth.quakes],
  )
  const sel = earth.quakes.find((q) => q.id === selectedQuake)
  const hazard = earth.hazards.find((h) => h.id === selectedHazard)
  const anomalyCount = useMemo(() => earth.quakes.filter((q) => q.anomaly).length, [earth.quakes])
  return (
    <>
      <div className="epoch-hud__title">Inside the Earth <span>Epoch III</span></div>
      {details && <p className="epoch-hud__text">
        Live USGS + EMSC quakes inside a translucent Earth; depth is exaggerated ×2.2, so subduction zones show as sloping bands.
        Pick a layer below to watch how it moves.
      </p>}
      <div className="epoch-hud__chips" role="group" aria-label="Earth layers">
        {(Object.keys(CORE_INFO) as CoreLayer[]).map((l) => (
          <button key={l} type="button" className={`chip ${coreLayer === l ? 'chip--on' : ''}`} aria-pressed={coreLayer === l} onClick={() => onCoreLayer(coreLayer === l ? null : l)}>
            {CORE_INFO[l].label}
          </button>
        ))}
      </div>
      {coreLayer && (
        <div className="epoch-hud__fact epoch-hud__fact--sel">
          <strong>{CORE_INFO[coreLayer].label}</strong>
          <span style={{ flexBasis: '100%' }}>{CORE_INFO[coreLayer].motion}</span>
          {CORE_INFO[coreLayer].facts.map((f) => <span key={f} style={{ flexBasis: '100%' }}>• {f}</span>)}
          <span style={{ flexBasis: '100%', fontStyle: 'italic' }}>{CORE_INFO[coreLayer].note}</span>
          <button type="button" className="epoch-hud__x" onClick={() => onCoreLayer(null)} aria-label="Clear layer">✕</button>
        </div>
      )}
      <div className="epoch-hud__legend">
        <span><i style={{ background: depthColor(10) }} />&lt;70 km</span>
        <span><i style={{ background: depthColor(150) }} />70–300</span>
        <span><i style={{ background: depthColor(500) }} />&gt;300 km</span>
        <span><i style={{ background: ANOMALY_COLOR }} />explosion / anomaly</span>
      </div>
      <div className="epoch-hud__fact">
        {earth.quakes.length} events plotted · rings pulse for the last 90 min
        {anomalyCount > 0 && <strong style={{ color: ANOMALY_COLOR }}>· {anomalyCount} anomalous</strong>}
      </div>
      {earth.hazards.length > 0 && (
        <div className="epoch-hud__fact">
          {earth.hazards.length} world hazards (GDACS)
          {(['red', 'orange', 'green'] as const).map((a) => {
            const n = earth.hazards.filter((h) => h.alert === a).length
            return n > 0 && <strong key={a} style={{ color: HAZARD_COLOR[a] }}>· {n} {a}</strong>
          })}
        </div>
      )}
      {hazard ? (
        <div className="epoch-hud__fact epoch-hud__fact--sel">
          <strong style={{ color: HAZARD_COLOR[hazard.alert] }}>{hazard.name}</strong> · {hazard.kind}
          <span style={{ flexBasis: '100%' }}>{cap(hazard.plain)}</span>
          <button type="button" className="epoch-hud__x" onClick={() => onSelectHazard(null)} aria-label="Clear selection">✕</button>
        </div>
      ) : earth.hazards.slice(0, 3).map((h) => (
        <button key={h.id} type="button" className="epoch-hud__row" onClick={() => onSelectHazard(h.id)}>
          <strong style={{ color: HAZARD_COLOR[h.alert] }}>{h.alert}</strong>
          <span>{h.name}</span>
        </button>
      ))}
      {sel ? (
        <div className="epoch-hud__fact epoch-hud__fact--sel">
          <strong>M{sel.magnitude?.toFixed(1) ?? '?'}</strong> {sel.place ?? 'unknown'} · {sel.depth_km?.toFixed(0) ?? '?'} km deep
          <span style={{ flexBasis: '100%' }}>{eventTitle(sel)}</span>
          {sel.plain && <span style={{ flexBasis: '100%' }}>{cap(sel.plain)}</span>}
          <button type="button" className="epoch-hud__x" onClick={() => onSelectQuake(null)} aria-label="Clear selection">✕</button>
        </div>
      ) : (
        strongest.map((q) => (
          <button key={q.id} type="button" className="epoch-hud__row" onClick={() => onSelectQuake(q.id)}>
            <strong style={q.anomaly ? { color: ANOMALY_COLOR } : undefined}>M{q.magnitude?.toFixed(1) ?? '?'}</strong>
            <span>{q.anomaly ? `${q.kind} · ` : ''}{q.place ?? 'unknown'}</span>
          </button>
        ))
      )}
    </>
  )
}

function Validation({ earth, details, catalog, shells, onToggleShell, swarm, selectedSat, onClearSat, wide, onWide }: Pick<EpochHudProps, 'earth' | 'catalog' | 'shells' | 'onToggleShell' | 'swarm' | 'selectedSat' | 'onClearSat' | 'wide' | 'onWide'> & { details: boolean }) {
  const now = useNow()
  const station = earth.passes?.ground_station ?? null
  const upcoming = (earth.passes?.passes ?? []).filter((p) => Date.parse(p.los) > now).slice(0, 3)
  const visible = issVisible(earth.iss, station)
  const sat = catalog?.sats.find((s) => s.norad === selectedSat)
  return (
    <>
      <div className="epoch-hud__title">Validation <span>Epoch V</span></div>
      {details && <p className="epoch-hud__text">
        Every dot is a real satellite, propagated live from public orbital elements. The white ring is where something is above the ground
        station's horizon (≥10°); the cyan ring is the ISS's footprint. Tap a dot to see its orbit.
      </p>}
      {catalog?.ready ? (
        <>
          <div className="epoch-hud__fact">
            <strong>{catalog.count.toLocaleString()}</strong> objects tracked
            {station && <span>· {swarm.visible} above your horizon now</span>}
          </div>
          {catalog.elementsAgeDays != null && (catalog.source === 'snapshot' || catalog.elementsAgeDays > 4) && (
            <div className="epoch-hud__fact epoch-hud__fact--dim">
              Orbital elements are ~{Math.round(catalog.elementsAgeDays)} days old{catalog.source === 'snapshot' ? ' (bundled snapshot: the live source is unreachable from here)' : ''}; positions drift a little as they age.
            </div>
          )}
          <div className="epoch-hud__chips">
            {(Object.keys(SHELL_COLOR) as Shell[]).filter((s) => (catalog.shells[s] ?? 0) > 0).map((s) => (
              <ControlChip key={s} icon={<><i style={{ background: SHELL_COLOR[s] }} />{catalog.shells[s]}</>} label={s} pressed={shells[s]} onClick={() => onToggleShell(s)} title={`${s}: ${SHELL_LABEL[s]} (${catalog.shells[s]} objects)`} />
            ))}
            <ControlChip icon={wide ? '⤡' : '⤢'} label={wide ? 'Zoom in' : 'Zoom out'} onClick={onWide} title={wide ? 'Zoom in on the ground station' : 'Zoom out to see the geostationary ring'} />
          </div>
        </>
      ) : (
        <div className="epoch-hud__fact">{catalog?.refreshing || !catalog ? 'Fetching the orbital catalogue…' : 'Orbital catalogue unavailable right now.'}</div>
      )}
      {sat && (
        <div className="epoch-hud__fact epoch-hud__fact--sel">
          <strong>{sat.name}</strong> · {sat.group.toLowerCase()} · {sat.shell}
          <span style={{ flexBasis: '100%' }}>≈{sat.altKm.toLocaleString()} km up · {sat.incDeg.toFixed(1)}° inclination · {sat.periodMin.toFixed(0)} min orbit · NORAD {sat.norad}</span>
          <button type="button" className="epoch-hud__x" onClick={onClearSat} aria-label="Clear selection">✕</button>
        </div>
      )}
      <div className="epoch-hud__fact">
        ISS {earth.iss ? (visible ? <strong style={{ color: 'var(--epoch-green)' }}>above the horizon now</strong> : 'below the horizon') : 'position unavailable'}
      </div>
      {upcoming.map((p) => (
        <div key={p.id} className="epoch-hud__row epoch-hud__row--static">
          <strong>{p.node_id}</strong>
          <span>{countdown(Date.parse(p.aos) - now)} · peak {p.max_el_deg.toFixed(0)}°
            {p.aos_doppler_hz != null && ` · ${p.aos_doppler_hz >= 0 ? '+' : ''}${p.aos_doppler_hz.toFixed(0)} Hz`}</span>
        </div>
      ))}
    </>
  )
}

function Primordial({ details }: { details: boolean }) {
  return (
    <>
      <div className="epoch-hud__title">Primordial <span>Epoch I</span></div>
      {details && <p className="epoch-hud__text">The boot log of the universe: everything expands and cools from one hot, dense state. This scene is illustrative.</p>}
      <div className="epoch-hud__fact">13.787 Gyr since the Big Bang <span>· Planck 2018</span></div>
      <div className="epoch-hud__fact">CMB released ~380,000 yr in; now 2.7255 K <span>· COBE/FIRAS</span></div>
      <div className="epoch-hud__fact">Expansion H₀ 67.4 km/s/Mpc <span>· local measurements say ~73: the Hubble tension</span></div>
      <div className="epoch-hud__fact">Solar system forms ~4.57 Gyr ago</div>
      <div className="epoch-hud__fact epoch-hud__fact--dim">Reference constants, not live-ingested.</div>
    </>
  )
}

const DETAILS_KEY = 'chronos.hudDetails'

export default function EpochHud(props: EpochHudProps) {
  const [details, setDetails] = useState(() => {
    const roomy = window.innerWidth >= 768 // phones start with the explanation folded away
    try { const v = localStorage.getItem(DETAILS_KEY); return v === null ? roomy : v === '1' } catch { return roomy }
  })
  const toggle = () => {
    setDetails((d) => {
      try { localStorage.setItem(DETAILS_KEY, d ? '0' : '1') } catch { /* private mode */ }
      return !d
    })
  }
  const { grip, style } = useDraggable()
  const [closedFor, setClosedFor] = useState<string | null>(null) // closed per epoch: switching epoch brings its panel back
  if (closedFor === props.epoch) {
    return <button type="button" className="chip epoch-hud__reopen" onClick={() => setClosedFor(null)}>▣ Show panel</button>
  }
  return (
    <aside className="epoch-hud" aria-label={`${props.epoch} epoch`} style={style}>
      <div className="epoch-hud__grip" {...grip} title="Drag to move (double-tap to reset)"><span /></div>
      <button type="button" className="epoch-hud__close" onClick={() => setClosedFor(props.epoch)} aria-label="Close panel" title="Close">✕</button>
      <button type="button" className="epoch-hud__info" onClick={toggle} aria-pressed={details} aria-label="Toggle explanation" title="Explanation">ⓘ</button>
      {props.epoch === 'ANCIENT' && <Ancient {...props} details={details} />}
      {props.epoch === 'HARDWARE' && <Hardware {...props} details={details} />}
      {props.epoch === 'VALIDATION' && <Validation {...props} details={details} />}
      {props.epoch === 'PRIMORDIAL' && <Primordial details={details} />}
    </aside>
  )
}
