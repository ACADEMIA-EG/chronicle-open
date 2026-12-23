/**
 * Viewport 3 — Local Node (Earth)
 * Orthographic globe with live USGS quakes + ISS ground position, and seismic telemetry.
 */

import { useContext, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { apiJson } from '../config'
import { usePolling } from '../hooks/usePolling'
import { PanelActiveContext } from '../lib/refresh'
import { HAZARD_COLOR } from '../lib/sky'
import type { CoreLayer } from '../lib/core'
import { HOME_DAYS, homeUntilText, loadHome, locate, saveHome, tempColor, type Home } from '../lib/home'
import type { Hazard, HomePass, SeismicEvent, TelemetryStats, Thermal, WeatherStation } from '../types'
import { mergeHeat, setHeatPrefs, toggleHeatRegion, useHeatExtras, useHeatPrefs } from '../lib/heat'
import { cap, eventTitle } from '../lib/text'

// Reference structure of the planet (textbook values, not telemetry).
const EARTH_LAYERS: { name: string; depth: string; status: string; layer: CoreLayer }[] = [
  { name: 'Inner Core', depth: '5,150 km', status: 'SOLID', layer: 'inner' },
  { name: 'Outer Core', depth: '2,890 km', status: 'LIQUID', layer: 'outer' },
  { name: 'Mantle', depth: '35 km', status: 'CONVECTING', layer: 'mantle' },
  { name: 'Crust', depth: '0 km', status: 'MONITORED', layer: 'crust' },
  { name: 'Magnetosphere', depth: '~65,000 km', status: 'SHIELDING', layer: 'field' },
]

const R = 68
const C = 100
const DEFAULT_TILT = 15
const SPIN_DEG_PER_S = 6
const SPIN_RESUME_MS = 4000
const rad = (d: number) => d * (Math.PI / 180)

/** Orthographic projection → [x, y] or null when on the far side. */
function project(lat: number, lon: number, lon0: number, tiltDeg = DEFAULT_TILT, k = 1): [number, number] | null {
  const φ = rad(lat), λ = rad(lon - lon0), t = rad(tiltDeg)
  const cosc = Math.sin(t) * Math.sin(φ) + Math.cos(t) * Math.cos(φ) * Math.cos(λ)
  if (cosc < 0) return null
  const x = R * k * Math.cos(φ) * Math.sin(λ)
  const y = R * k * (Math.cos(t) * Math.sin(φ) - Math.sin(t) * Math.cos(φ) * Math.cos(λ))
  return [C + x, C - y]
}

/** Polyline path through (lat, lon) points, broken wherever the line passes behind the globe. */
function pathThrough(pts: Iterable<[number, number]>, lon0: number, tilt: number, out: string[], k = 1) {
  let d = ''
  for (const [lat, lon] of pts) {
    const p = project(lat, lon, lon0, tilt, k)
    if (!p) { if (d) { out.push(d); d = '' } continue }
    d += `${d ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`
  }
  if (d) out.push(d)
}

function graticule(lon0: number, tilt: number, k: number): string {
  const segs: string[] = []
  for (let lon = -180; lon < 180; lon += 30) pathThrough(Array.from({ length: 37 }, (_, i) => [-90 + i * 5, lon] as [number, number]), lon0, tilt, segs, k)
  for (let lat = -60; lat <= 60; lat += 30) pathThrough(Array.from({ length: 73 }, (_, i) => [lat, -180 + i * 5] as [number, number]), lon0, tilt, segs, k)
  return segs.join('')
}

/** Land outlines (flat [lon, lat, lon, lat…] rings from the lazy coast.json) projected for the current view. */
function coastPath(rings: readonly (readonly number[])[], lon0: number, tilt: number, k: number): string {
  const segs: string[] = []
  for (const r of rings) {
    pathThrough((function* () { for (let i = 0; i + 1 < r.length; i += 2) yield [r[i + 1], r[i]] as [number, number] })(), lon0, tilt, segs, k)
  }
  return segs.join('')
}

const magColor = (m: number) => (m >= 6 ? '#ff3333' : m >= 4.5 ? '#ff9d00' : '#ffd166')
const fmt = (v: number | null | undefined, digits = 0) => (v === null || v === undefined ? '—' : v.toFixed(digits))

function countdown(ms: number): string {
  const d = ms - Date.now()
  if (d <= 0) return 'overhead now'
  const m = Math.round(d / 60_000)
  return m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)} h ${m % 60} min`
}

function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}

type EarthTab = 'now' | 'heat' | 'home' | 'inside'
const EARTH_TABS: Array<{ key: EarthTab; label: string }> = [
  { key: 'now', label: 'Quakes' }, { key: 'heat', label: 'Heat' }, { key: 'home', label: 'Weather' }, { key: 'inside', label: 'Inside' },
]
const EARTH_TAB_KEY = 'chronos.earthTab'
function readEarthTab(): EarthTab {
  try { const v = localStorage.getItem(EARTH_TAB_KEY); if (v === 'now' || v === 'heat' || v === 'home' || v === 'inside') return v } catch { /* private mode */ }
  return 'now'
}

export default function LocalNode({ onInspect, onInspectHazard, onInspectHeat, onShow3D, onLayer, onRelease, focusPlace }: {
  /** The pop-up was closed: the home scene shows everything again. */
  onRelease?: () => void
  focusPlace?: { name: string; lat: number; lon: number; key: number } | null
  onInspectHeat?: (t: Thermal) => void
  onInspect?: (q: SeismicEvent) => void; onInspectHazard?: (h: Hazard) => void; onShow3D?: (q: SeismicEvent) => void; onLayer?: (l: CoreLayer) => void
}) {
  const [stats, setStats] = useState<TelemetryStats | null>(null)
  const [quakes, setQuakes] = useState<SeismicEvent[]>([])
  const [iss, setIss] = useState<{ lat: number; lon: number } | null>(null)
  const [hazards, setHazards] = useState<Hazard[]>([])
  const [stations, setStations] = useState<WeatherStation[]>([])
  const [selectedWx, setSelectedWx] = useState<WeatherStation | null>(null)
  const [home, setHome] = useState<Home | null>(loadHome)
  const [homeWx, setHomeWx] = useState<WeatherStation | null>(null)
  const [homePasses, setHomePasses] = useState<HomePass[]>([])
  const [homeNote, setHomeNote] = useState<string | null>(null)
  const [selectedHaz, setSelectedHaz] = useState<Hazard | null>(null)
  const [thermal, setThermal] = useState<Thermal[]>([])
  const [selectedHeat, setSelectedHeat] = useState<Thermal | null>(null)
  const [section, setSection] = useState<EarthTab>(readEarthTab)
  const pickSection = (t: EarthTab) => { setSection(t); try { localStorage.setItem(EARTH_TAB_KEY, t) } catch { /* not remembered */ } }
  const heatPrefs = useHeatPrefs()
  const heatExtra = useHeatExtras(true)
  const [heatAll, setHeatAll] = useState(false)
  const storedHeat = useMemo(() => new Set(thermal.map((t) => t.id)), [thermal])
  const extraHeat = useMemo(() => heatExtra.items.filter((t) => !storedHeat.has(t.id)), [heatExtra.items, storedHeat])

  usePolling(async (signal) => {
    const [s, q, orbital, hz, wx, th] = await Promise.all([
      apiJson<TelemetryStats>('/api/telemetry/stats', { signal }),
      apiJson<{ events: SeismicEvent[] }>('/api/telemetry/seismic?limit=25', { signal }),
      apiJson<{ nodes: Array<{ node_id: string; latitude: number | null; longitude: number | null }> }>('/api/nodes/orbital', { signal }),
      apiJson<{ hazards: Hazard[] }>('/api/hazards', { signal }).catch(() => ({ hazards: [] as Hazard[] })),
      apiJson<{ stations: WeatherStation[] }>('/api/weather', { signal }).catch(() => ({ stations: [] as WeatherStation[] })),
      apiJson<{ anomalies: Thermal[] }>('/api/thermal?hours=48', { signal }).catch(() => ({ anomalies: [] as Thermal[] })),
    ])
    setHazards(hz.hazards)
    setThermal(th.anomalies)
    setStations(wx.stations)
    setStats(s)
    setQuakes(q.events)
    const node = orbital.nodes.find((n) => n.node_id === 'ISS')
    setIss(node?.latitude != null && node.longitude != null ? { lat: node.latitude, lon: node.longitude } : null)
  }, 20_000)

  // Home: weather and the next satellite passes where the visitor is (the server uses the coordinates for the lookup only).
  usePolling(async (signal) => {
    if (!home) return
    const q = `lat=${home.lat}&lon=${home.lon}`
    const [w, p] = await Promise.all([
      apiJson<WeatherStation>(`/api/weather/point?${q}`, { signal }).catch(() => null),
      apiJson<{ passes: HomePass[] }>(`/api/sdr/passes/home?${q}`, { signal }).catch(() => ({ passes: [] as HomePass[] })),
    ])
    setHomeWx(w)
    setHomePasses(p.passes.filter((x) => Date.parse(x.los) > Date.now()).slice(0, 3))
  }, 600_000, !!home, home)
  const setMyHome = async () => {
    setHomeNote('Asking your device…')
    try {
      const h = await locate()
      saveHome(h)
      setHome(loadHome())  // re-read: the saved copy carries its 30-day date
      setHomeNote(null)
    } catch (e) {
      setHomeNote(e instanceof Error ? e.message : 'Could not get your location.')
    }
  }
  const forgetHome = () => { saveHome(null); setHome(null); setHomeWx(null); setHomePasses([]); setHomeNote(null) }

  // The view starts facing the latest quake (else the ISS, else Greenwich), then turns slowly; drag to turn it yourself.
  const startLon = useRef<number | null>(null)
  const [view, setView] = useState({ lon: 0, tilt: DEFAULT_TILT })
  useEffect(() => {
    if (startLon.current === null && (quakes[0]?.longitude != null || iss)) {
      startLon.current = quakes[0]?.longitude ?? iss?.lon ?? 0
      setView((v) => ({ ...v, lon: startLon.current! }))
    }
  }, [quakes, iss])
  const [zoom, setZoom] = useState(1)
  const [selected, setSelected] = useState<SeismicEvent | null>(null)
  const { lon: lon0, tilt } = view
  const viewNow = useRef({ lon: 0, tilt: DEFAULT_TILT, zoom: 1 })
  useEffect(() => { viewNow.current = { lon: view.lon, tilt: view.tilt, zoom } })

  const panelActive = useContext(PanelActiveContext)
  const dragging = useRef<{ x: number; y: number; lon: number; tilt: number } | null>(null)
  // 'resume' = start the idle countdown at the next frame; 'hold' = stay still (an event is being inspected)
  const spinPause = useRef<'none' | 'resume' | 'hold'>('none')
  const idleSince = useRef(0)

  // Fly to a point (or back out): ease lon / tilt / zoom over 700 ms.
  const fly = (to: { lon: number; tilt: number; zoom: number }) => {
    const from = { ...viewNow.current }
    const dLon = ((to.lon - from.lon + 540) % 360) - 180 // shortest way round
    let t0: number | null = null
    const step = (now: number) => {
      t0 ??= now
      const u = Math.min(1, (now - t0) / 700), e = 1 - (1 - u) ** 3
      setView({ lon: ((from.lon + dLon * e + 540) % 360) - 180, tilt: from.tilt + (to.tilt - from.tilt) * e })
      setZoom(from.zoom + (to.zoom - from.zoom) * e)
      if (u < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }
  const popRef = useRef<HTMLDivElement>(null)
  // The pop-up can be dragged anywhere over the globe by its header (it returns to the bottom for each new event).
  const [popOffset, setPopOffset] = useState({ x: 0, y: 0 })
  // A place was pointed at ("show me Qatar"): turn the globe to it and mark it
  const [pin, setPin] = useState<{ name: string; lat: number; lon: number } | null>(null)
  const pinnedKey = useRef(0)
  useEffect(() => {
    if (!focusPlace || focusPlace.key === pinnedKey.current) return
    pinnedKey.current = focusPlace.key
    setPin({ name: focusPlace.name, lat: focusPlace.lat, lon: focusPlace.lon })
    spinPause.current = 'hold'
    fly({ lon: focusPlace.lon, tilt: Math.max(-60, Math.min(60, focusPlace.lat)), zoom: 2 })
  }, [focusPlace])
  const popDrag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
  const onPopDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return
    popDrag.current = { x: e.clientX, y: e.clientY, ox: popOffset.x, oy: popOffset.y }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPopMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = popDrag.current
    if (d) setPopOffset({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y })
  }
  const onPopUp = () => { popDrag.current = null }
  useEffect(() => { if (selected || selectedHaz || selectedWx || selectedHeat) popRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [selected, selectedHaz, selectedWx, selectedHeat])
  const inspect = (q: SeismicEvent) => {
    if (q.latitude == null || q.longitude == null) return
    setSelectedHaz(null)
    setSelectedWx(null)
    setSelected(q)
    setPopOffset({ x: 0, y: 0 })
    spinPause.current = 'hold'
    fly({ lon: q.longitude, tilt: Math.max(-60, Math.min(60, q.latitude)), zoom: 2.4 })
    onInspect?.(q)
  }
  const inspectHeat = (t: Thermal) => {
    setSelected(null)
    setSelectedWx(null)
    setSelectedHaz(null)
    setSelectedHeat(t)
    setPopOffset({ x: 0, y: 0 })
    spinPause.current = 'hold'
    fly({ lon: t.longitude, tilt: Math.max(-60, Math.min(60, t.latitude)), zoom: 2.4 })
    onInspectHeat?.(t)
  }
  const inspectHazard = (h: Hazard) => {
    setSelected(null)
    setSelectedWx(null)
    setSelectedHeat(null)
    setSelectedHaz(h)
    setPopOffset({ x: 0, y: 0 })
    spinPause.current = 'hold'
    fly({ lon: h.longitude, tilt: Math.max(-60, Math.min(60, h.latitude)), zoom: 2.0 })
    onInspectHazard?.(h)
  }
  const inspectWx = (w: WeatherStation) => {
    setSelected(null)
    setSelectedHaz(null)
    setSelectedHeat(null)
    setSelectedWx(w)
    setPopOffset({ x: 0, y: 0 })
    spinPause.current = 'hold'
    fly({ lon: w.lon, tilt: Math.max(-60, Math.min(60, w.lat)), zoom: 2.2 })
  }
  const release = () => {
    setSelected(null)
    setSelectedHaz(null)
    setSelectedHeat(null)
    setSelectedWx(null)
    onRelease?.()
    spinPause.current = 'resume'
    fly({ lon: viewNow.current.lon, tilt: DEFAULT_TILT, zoom: 1 })
  }

  useEffect(() => {
    if (!panelActive || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let raf = 0, last = performance.now(), lastPaint = 0
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const dt = (now - last) / 1000
      last = now
      if (spinPause.current === 'hold') return
      if (spinPause.current === 'resume') { idleSince.current = now; spinPause.current = 'none' }
      if (document.hidden || dragging.current || now - idleSince.current < SPIN_RESUME_MS || now - lastPaint < 50) return
      lastPaint = now
      setView((v) => ({ ...v, lon: ((v.lon + SPIN_DEG_PER_S * Math.max(dt, 0.05) + 180) % 360) - 180 }))
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [panelActive])

  const onDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    dragging.current = { x: e.clientX, y: e.clientY, lon: view.lon, tilt: view.tilt }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = dragging.current
    if (!d) return
    const degPerPx = (200 / e.currentTarget.getBoundingClientRect().width) * (180 / (Math.PI * R * zoom)) // 1 px of drag = 1 px of surface at the centre
    setView({ lon: ((d.lon - (e.clientX - d.x) * degPerPx + 540) % 360) - 180, tilt: Math.max(-70, Math.min(70, d.tilt + (e.clientY - d.y) * degPerPx)) })
  }
  const onUp = () => { dragging.current = null; spinPause.current = 'resume' }

  const [coast, setCoast] = useState<readonly (readonly number[])[] | null>(null)
  useEffect(() => {
    let live = true
    import('../data/coast.json').then((m) => { if (live) setCoast((m.default as unknown as { rings: number[][] }).rings) }).catch(() => {})
    return () => { live = false }
  }, [])
  const grid = useMemo(() => graticule(lon0, tilt, zoom), [lon0, tilt, zoom])
  const land = useMemo(() => (coast ? coastPath(coast, lon0, tilt, zoom) : ''), [coast, lon0, tilt, zoom])

  return (
    <div className="earth-info">
      <div className="earth-info__globe">
        <svg viewBox="0 0 200 200" role="img" aria-label={`Earth: ${quakes.length} recent quakes plotted. Drag to turn the globe.`}
          style={{ touchAction: 'none', cursor: 'grab' }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <defs>
            <radialGradient id="earthGrad" cx="40%" cy="35%">
              <stop offset="0%" stopColor="#005288" />
              <stop offset="45%" stopColor="#003b6b" />
              <stop offset="80%" stopColor="#0a1a2e" />
              <stop offset="100%" stopColor="#000" />
            </radialGradient>
          </defs>
          <circle cx={C} cy={C} r="95" fill="none" stroke="rgba(255,255,255,0.06)">
            <animate attributeName="r" values="93;97;93" dur="4s" repeatCount="indefinite" />
          </circle>
          <circle cx={C} cy={C} r="72" fill="none" stroke="rgba(0,82,136,0.25)" />
          <circle cx={C} cy={C} r={R * zoom} fill="url(#earthGrad)" />
          <path d={grid} fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="0.5" />
          {land && <path d={land} fill="none" stroke="rgba(127,196,255,0.55)" strokeWidth="0.6" strokeLinejoin="round" />}

          {quakes.map((q) => {
            if (q.latitude == null || q.longitude == null) return null
            const p = project(q.latitude, q.longitude, lon0, tilt, zoom)
            if (!p) return null
            const m = q.magnitude ?? 0
            const r = 1.2 + Math.max(0, m) * 0.7
            return (
              <g key={q.id} style={{ cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); inspect(q) }}>
                <circle cx={p[0]} cy={p[1]} r={Math.max(r + 3, 5)} fill="transparent" />
                <circle cx={p[0]} cy={p[1]} r={r} fill={magColor(q.anomaly ? 6.5 : m)} opacity="0.85" stroke={selected?.id === q.id ? '#fff' : 'none'} strokeWidth="0.8">
                  <title>{`M${fmt(q.magnitude, 1)} ${q.place ?? ''}`}</title>
                </circle>
                {q === quakes[0] && (
                  <circle cx={p[0]} cy={p[1]} r={r} fill="none" stroke={magColor(m)} strokeWidth="0.6">
                    <animate attributeName="r" values={`${r};${r + 8};${r}`} dur="2s" repeatCount="indefinite" />
                    <animate attributeName="opacity" values="0.8;0;0.8" dur="2s" repeatCount="indefinite" />
                  </circle>
                )}
              </g>
            )
          })}

          {stations.map((w) => {
            const p = project(w.lat, w.lon, lon0, tilt, zoom)
            if (!p) return null
            return (
              <g key={w.id} style={{ cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); inspectWx(w) }}>
                <circle cx={p[0]} cy={p[1]} r="4" fill="transparent" />
                <circle cx={p[0]} cy={p[1]} r={w.extremes.length ? 2.4 : 1.5} fill={tempColor(w.temp)} opacity="0.95" stroke={selectedWx?.id === w.id ? '#fff' : w.extremes.length ? '#ff3b3b' : 'rgba(0,0,0,0.5)'} strokeWidth="0.5">
                  <title>{`${w.name}: ${w.plain}`}</title>
                </circle>
              </g>
            )
          })}

          {pin && (() => {
            const p = project(pin.lat, pin.lon, lon0, tilt, zoom)
            return p && (
              <g onClick={(e) => { e.stopPropagation(); setPin(null) }} style={{ cursor: 'pointer' }}>
                <circle cx={p[0]} cy={p[1]} r={4.2} fill="none" stroke="#00d26a" strokeWidth="1" />
                <circle cx={p[0]} cy={p[1]} r={1.6} fill="#fff" />
                <text x={p[0] + 6} y={p[1] + 2} fontSize="6.5" fill="#fff" fontFamily="var(--font-mono)">{pin.name.toUpperCase()} ✕</text>
              </g>
            )
          })()}

          {home && (() => {
            const p = project(home.lat, home.lon, lon0, tilt, zoom)
            return p && (
              <g onClick={(e) => { e.stopPropagation(); if (homeWx) inspectWx({ ...homeWx, name: 'Home' }) }} style={{ cursor: 'pointer' }}>
                <path d={`M${p[0]},${p[1] - 3.6}L${p[0] + 3.6},${p[1]}L${p[0]},${p[1] + 3.6}L${p[0] - 3.6},${p[1]}Z`} fill="#fff" stroke="#00d26a" strokeWidth="0.9" />
                <text x={p[0] + 5} y={p[1] + 2} fontSize="6" fill="#fff" fontFamily="var(--font-mono)">HOME</text>
              </g>
            )
          })()}

          {mergeHeat(thermal, extraHeat).map((t) => {
            const p = project(t.latitude, t.longitude, lon0, tilt, zoom)
            if (!p) return null
            const small = !storedHeat.has(t.id)
            const c = t.strong ? '#ff5a1f' : small ? '#c98a3a' : '#ffb347', s = t.strong ? 2.6 : small ? 1.2 : 1.9, on = selectedHeat?.id === t.id
            return (
              <g key={t.id} style={{ cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); inspectHeat(t) }}>
                <circle cx={p[0]} cy={p[1]} r={s + 3} fill="transparent" />
                <circle cx={p[0]} cy={p[1]} r={s} fill={c} opacity={small ? 0.7 : 0.9} stroke={on ? '#fff' : 'none'} strokeWidth="0.8">
                  {t.strong && <animate attributeName="opacity" values="0.95;0.45;0.95" dur="1.8s" repeatCount="indefinite" />}
                </circle>
                <title>{`${t.name} (~${Math.round(t.megawatts ?? 0)} MW)`}</title>
              </g>
            )
          })}

          {hazards.map((h) => {
            const p = project(h.latitude, h.longitude, lon0, tilt, zoom)
            if (!p) return null
            const c = HAZARD_COLOR[h.alert], s = h.alert === 'red' ? 4.2 : 3.4
            return (
              <g key={h.id} style={{ cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); inspectHazard(h) }}>
                <circle cx={p[0]} cy={p[1]} r={s + 3} fill="transparent" />
                {h.kind === 'tropical cyclone' ? (
                  <g transform={`translate(${p[0]} ${p[1]})`}>
                    <g>
                      <animateTransform attributeName="transform" type="rotate" from="0" to="-360" dur="3s" repeatCount="indefinite" />
                      {[0, 120, 240].map((a) => <path key={a} d={`M0,0 m${s * 0.4},0 a${s},${s} 0 0 1 ${-s * 0.4},${s}`} transform={`rotate(${a})`} fill="none" stroke={c} strokeWidth="1.2" strokeLinecap="round" />)}
                    </g>
                  </g>
                ) : (
                  <path d={`M${p[0]},${p[1] - s}L${p[0] + s},${p[1]}L${p[0]},${p[1] + s}L${p[0] - s},${p[1]}Z`} fill={c} opacity="0.9" stroke={selectedHaz?.id === h.id ? '#fff' : 'none'} strokeWidth="0.8" />
                )}
                <title>{`${h.name} (${h.alert})`}</title>
              </g>
            )
          })}

          {iss && (() => {
            const p = project(iss.lat, iss.lon, lon0, tilt, zoom)
            return p && (
              <g>
                <circle cx={p[0]} cy={p[1]} r="2.4" fill="#00ffee"><title>ISS ground track</title></circle>
                <text x={p[0] + 4} y={p[1] - 3} fontSize="7" fill="#00ffee" fontFamily="var(--font-mono)">ISS</text>
              </g>
            )
          })()}
        </svg>

        {selectedWx && (
          <div className="earth-pop" ref={popRef} role="dialog" aria-label="Selected weather station" style={{ transform: `translate(${popOffset.x}px, ${popOffset.y}px)` }}>
            <div className="earth-pop__head" onPointerDown={onPopDown} onPointerMove={onPopMove} onPointerUp={onPopUp} onPointerCancel={onPopUp}>
              <b style={{ color: tempColor(selectedWx.temp) }}>{selectedWx.temp != null ? `${selectedWx.temp.toFixed(0)}°C` : '—'}</b>
              <span>{selectedWx.name}</span>
              <button type="button" className="icon-btn icon-btn--sm" onClick={release} aria-label="Close">✕</button>
            </div>
            <div className="earth-pop__meta">{selectedWx.summary} · observed {selectedWx.time.slice(11, 16)} UTC · Open-Meteo</div>
            {selectedWx.extremes.map((e) => <div key={e.kind} className="earth-pop__term">{e.kind}: {e.text}</div>)}
            <p className="earth-pop__plain">{cap(selectedWx.plain)}.</p>
          </div>
        )}

        {selectedHeat && (
          <div className="earth-pop" ref={popRef} role="dialog" aria-label="Selected heat source" style={{ transform: `translate(${popOffset.x}px, ${popOffset.y}px)` }}>
            <div className="earth-pop__head" onPointerDown={onPopDown} onPointerMove={onPopMove} onPointerUp={onPopUp} onPointerCancel={onPopUp}>
              <b style={{ color: selectedHeat.strong ? '#ff5a1f' : '#ffb347' }}>{Math.round(selectedHeat.megawatts ?? 0)} MW</b>
              <span>{selectedHeat.name}</span>
              <button type="button" className="icon-btn icon-btn--sm" onClick={release} aria-label="Close">✕</button>
            </div>
            <div className="earth-pop__meta">new heat source · seen {timeAgo(selectedHeat.time)} · NASA FIRMS satellite</div>
            <p className="earth-pop__plain">{cap(selectedHeat.plain)}.</p>
            {selectedHeat.verdict && (
              <>
                <p className="earth-pop__plain"><b>{selectedHeat.verdict.label}.</b> {selectedHeat.verdict.plain}</p>
                <div className="earth-pop__meta">{selectedHeat.verdict.evidence.join(' · ')}</div>
              </>
            )}
          </div>
        )}

        {selectedHaz && (
          <div className="earth-pop" ref={popRef} role="dialog" aria-label="Selected hazard" style={{ transform: `translate(${popOffset.x}px, ${popOffset.y}px)` }}>
            <div className="earth-pop__head" onPointerDown={onPopDown} onPointerMove={onPopMove} onPointerUp={onPopUp} onPointerCancel={onPopUp}>
              <b style={{ color: HAZARD_COLOR[selectedHaz.alert] }}>{selectedHaz.alert.toUpperCase()}</b>
              <span>{selectedHaz.name}</span>
              <button type="button" className="icon-btn icon-btn--sm" onClick={release} aria-label="Close">✕</button>
            </div>
            <div className="earth-pop__meta">{selectedHaz.kind} · advisory {timeAgo(selectedHaz.time)} · GDACS</div>
            <p className="earth-pop__plain">{cap(selectedHaz.plain)}.</p>
          </div>
        )}

        {selected && (
          <div className="earth-pop" ref={popRef} role="dialog" aria-label="Selected event" style={{ transform: `translate(${popOffset.x}px, ${popOffset.y}px)` }}>
            <div className="earth-pop__head" onPointerDown={onPopDown} onPointerMove={onPopMove} onPointerUp={onPopUp} onPointerCancel={onPopUp}>
              <b style={{ color: magColor(selected.anomaly ? 6.5 : selected.magnitude ?? 0) }}>M{fmt(selected.magnitude, 1)}</b>
              <span>{selected.place ?? 'Unknown place'}</span>
              <button type="button" className="icon-btn icon-btn--sm" onClick={release} aria-label="Close">✕</button>
            </div>
            <div className="earth-pop__meta">
              {new Date(selected.time).toISOString().slice(0, 16).replace('T', ' ')} UTC · {timeAgo(selected.time)} · {fmt(selected.depth_km, 0)} km deep
              
            </div>
            {selected.lexicon && (
              <div className="earth-pop__lex">✦ Part of the <b>{selected.lexicon.term}</b> {selected.lexicon.kind} <i>({selected.lexicon.gloss})</i></div>
            )}
            <div className="earth-pop__term">{eventTitle(selected)}</div>
            {selected.plain && <p className="earth-pop__plain">{cap(selected.plain)}.</p>}
            {onShow3D && <button type="button" className="btn btn--sm" onClick={() => onShow3D(selected)}>Show in 3D ▸</button>}
          </div>
        )}
      </div>

      <div className="earth-tabs" role="tablist" aria-label="Earth panel sections">
        {EARTH_TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={section === t.key} className="earth-tabs__tab" onClick={() => pickSection(t.key)}>
            {t.label}{t.key === 'heat' && thermal.length > 0 ? <small>{thermal.length}</small> : null}
          </button>
        ))}
      </div>
      {section === 'now' && (
        <>
      <div className="earth-info__stats">
        <div className="earth-info__stat">
          <span className="earth-info__stat-label">Quakes 24h</span>
          <span className="earth-info__stat-value">{stats ? stats.seismic_24h : '—'}</span>
        </div>
        <div className="earth-info__stat">
          <span className="earth-info__stat-label">Max Mag 24h</span>
          <span className="earth-info__stat-value">{stats?.max_mag_24h != null ? `M${stats.max_mag_24h.toFixed(1)}` : '—'}</span>
        </div>
        <div className="earth-info__stat">
          <span className="earth-info__stat-label">Logged Events</span>
          <span className="earth-info__stat-value">{stats ? stats.seismic_count.toLocaleString() : '—'}</span>
        </div>
        <div className="earth-info__stat">
          <span className="earth-info__stat-label">Active Nodes</span>
          <span className="earth-info__stat-value earth-info__stat-value--primary">{stats ? stats.active_nodes : '—'}</span>
        </div>
      </div>

      {quakes.length > 0 && (
        <ul className="earth-info__quakes" aria-label="Recent earthquakes">
          {quakes.slice(0, 8).map((q) => (
            <li key={q.id} className={`earth-info__quake ${selected?.id === q.id ? 'earth-info__quake--on' : ''}`} onClick={() => inspect(q)}
              role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') inspect(q) }} style={{ cursor: 'pointer' }}>
              <span className="earth-info__quake-mag" style={{ color: magColor(q.magnitude ?? 0) }}>M{fmt(q.magnitude, 1)}</span>
              <span className="earth-info__quake-place">{q.place ?? 'Unknown'}</span>
              <span className="earth-info__quake-time">{timeAgo(q.time)}</span>
            </li>
          ))}
        </ul>
      )}

        </>
      )}
      {section === 'heat' && (
        <>
      {(thermal.length > 0 || heatExtra.regions.length > 0) && (
        <div className="earth-info__heatctl">
          <button type="button" className="chip" aria-pressed={heatPrefs.small} onClick={() => setHeatPrefs({ small: !heatPrefs.small })}
            title="Also show the small new heat sources (mostly crop and bush burns). They are live only: refreshed every 3 hours, not archived, no alerts.">
            {heatPrefs.small ? '▾' : '▸'} Show small ones{heatExtra.total ? ` · ${heatExtra.total.toLocaleString()} worldwide` : ''}
          </button>
          {heatPrefs.small && (
            <>
              <div className="earth-info__regions" role="group" aria-label="Regions to show">
                {heatExtra.regions.map((r) => (
                  <button key={r.key} type="button" className="chip" aria-pressed={heatPrefs.regions.includes(r.key)} onClick={() => toggleHeatRegion(r.key)}>{r.label} <small>{r.count.toLocaleString()}</small></button>
                ))}
                <button type="button" className="chip" onClick={() => setHeatPrefs({ regions: heatExtra.regions.map((r) => r.key) })}>All regions</button>
                <button type="button" className="chip" onClick={() => setHeatPrefs({ regions: [] })}>None</button>
              </div>
              <div className="earth-info__note">
                {heatPrefs.regions.length ? `${heatExtra.matching.toLocaleString()} shown in the chosen regions${heatExtra.matching > 2000 ? ' (the 2,000 biggest are drawn)' : ''}` : 'Pick one or more regions to show their small ones.'}
                {' · live only, refreshed every 3 h'}
                {extraHeat.length > 0 && <button type="button" className="chip" style={{ marginLeft: 6 }} onClick={() => setHeatAll((v) => !v)}>{heatAll ? 'Hide list' : `List them (${extraHeat.length.toLocaleString()})`}</button>}
              </div>
              {heatAll && extraHeat.length > 0 && (
                <ul className="earth-info__quakes earth-info__quakes--scroll" aria-label="Small heat sources in the chosen regions">
                  {extraHeat.slice(0, 80).map((t) => (
                    <li key={t.id} className={`earth-info__quake ${selectedHeat?.id === t.id ? 'earth-info__quake--on' : ''}`} onClick={() => inspectHeat(t)}
                      role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') inspectHeat(t) }} style={{ cursor: 'pointer' }}>
                      <span className="earth-info__quake-mag" style={{ color: '#c98a3a' }}>{Math.round(t.megawatts ?? 0)} MW</span>
                      <span className="earth-info__quake-place">{t.name.replace('New heat source near ', '')}</span>
                      <span className="earth-info__quake-time">{timeAgo(t.time)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}
      {thermal.length > 0 && (
        <>
          <div className="earth-info__sub" title="Places that lit up where nothing had been detected for four days. Heat alone cannot tell a blast or strike from a fire or a new flare.">Heat from space · new in 48 h</div>
          <ul className="earth-info__quakes" aria-label="New heat sources seen from space">
            {[...thermal].sort((a, b) => Number(b.strong) - Number(a.strong) || (b.megawatts ?? 0) - (a.megawatts ?? 0)).slice(0, 6).map((t) => (
              <li key={t.id} className={`earth-info__quake ${selectedHeat?.id === t.id ? 'earth-info__quake--on' : ''}`} onClick={() => inspectHeat(t)}
                role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') inspectHeat(t) }} style={{ cursor: 'pointer' }}>
                <span className="earth-info__quake-mag" style={{ color: t.strong ? '#ff5a1f' : '#ffb347' }}>{Math.round(t.megawatts ?? 0)} MW</span>
                <span className="earth-info__quake-place">{t.name.replace('New heat source near ', '')}</span>
                <span className="earth-info__quake-time">{timeAgo(t.time)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

        </>
      )}
      {section === 'home' && (
        <>
      <div className="earth-home">
        {home ? (
          <>
            <div className="earth-home__head"><b>📍 Home</b>
              <span>{homeWx ? `${homeWx.summary}, ${homeWx.temp?.toFixed(0)}°C` : 'loading the weather…'}</span>
              <button type="button" className="btn btn--sm" onClick={forgetHome}>Forget</button>
            </div>
            {homeWx && <div className="earth-home__line">{homeWx.plain}</div>}
            {homePasses.map((p) => (
              <div key={p.tca} className="earth-home__line">
                🛰 {p.node_id} {countdown(Date.parse(p.aos))}, peak {p.max_el_deg.toFixed(0)}° high ({p.aos.slice(11, 16)}–{p.los.slice(11, 16)} UTC)
              </div>
            ))}
            {homeWx && !homePasses.length && <div className="earth-home__line">No ISS or weather-satellite passes above 15° in the next day.</div>}
          </>
        ) : (
          <button type="button" className="btn btn--sm" onClick={setMyHome}>📍 Use my location as Home</button>
        )}
        {homeNote && <div className="earth-home__line">{homeNote}</div>}
        <div className="earth-home__priv">Your location stays in this browser{home ? ` for ${HOME_DAYS} days (until ${homeUntilText(home)})` : ` for ${HOME_DAYS} days once you set it`}; it is sent only to look up the weather and passes, and never stored on the server.</div>
      </div>

        </>
      )}
      {section === 'inside' && (
        <>
      <div className="earth-info__layers">
        {EARTH_LAYERS.map((layer) => (
          <button key={layer.name} type="button" className="earth-info__layer earth-info__layer--btn" onClick={() => onLayer?.(layer.layer)} title={`Watch the ${layer.name.toLowerCase()} move`}>
            <span>{layer.name}</span>
            <span className="earth-info__layer-status">{layer.status} ▸</span>
          </button>
        ))}
      </div>
        </>
      )}
    </div>
  )
}
