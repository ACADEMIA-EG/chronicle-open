/**
 * The Milky Way map: the stars and planet-host stars our catalogues hold, in their true places in the galaxy, on an artist's impression of the disc.
 * Real: those positions, the Sun, the galactic centre. Not real: the arms, bar and glow. The sample is a small cluster round the Sun, and the map says so.
 * Drag to move, pinch / wheel to zoom, tap a star for its card. Works with the keyboard (arrows, + and -, Esc).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useExoplanets } from '../hooks/useExoplanets'
import { starColor } from '../lib/exoplanets'
import {
  ARMS, BAR, DISC_RADIUS_LY, DISC_THICKNESS_LY, SUN_GC_LY, armPoints, fitView, galacticPosition, nearest, niceScale, panBy, project, spurPoints, summarize, zoomAt,
  type MapMode, type MapStar, type MapView,
} from '../lib/galaxymap'
import { ARM_FAMILIES, masersAsPoints } from '../lib/masers'
import { cellBounds, densityImage, GAIA, GAIA_ESTIMATED_STARS } from '../lib/gaiadensity'
import { formatDistance, toGalactic } from '../lib/measure'
import { useStarCatalog } from '../lib/sky'

const BG = '#04060b'
/** "Our patch": the Sun's surroundings, where nearly all of the sample sits. */
const NEIGHBOURHOOD_LY = 3_000

export default function MilkyWayMap({ onClose, onFly }: { onClose: () => void; onFly: (id: string) => void }) {
  const stars = useStarCatalog(true)
  const exo = useExoplanets(true)
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [view, setView] = useState<MapView | null>(null)
  const [picked, setPicked] = useState<MapStar | null>(null)
  const [showMeasured, setShowMeasured] = useState(true)
  const [showArt, setShowArt] = useState(true)
  const [showGaia, setShowGaia] = useState(true)
  const masers = useMemo(() => masersAsPoints(), [])

  // the real sample: every catalogue star and every planet-host star
  const points = useMemo<MapStar[]>(() => {
    const out: MapStar[] = []
    for (const h of exo?.hosts ?? []) {
      const { l, b } = toGalactic(h.ra, h.dec)
      out.push({ id: h.id, name: h.name, kind: 'host', color: starColor(h.teff), p: galacticPosition(h.ra, h.dec, h.ly), distLy: h.ly, l, b })
    }
    for (const c of stars?.stars ?? []) {
      const { l, b } = toGalactic(c.ra, c.dec)
      out.push({ id: c.id, name: c.name, kind: 'star', color: c.color, p: galacticPosition(c.ra, c.dec, c.dist), distLy: c.dist, l, b })
    }
    return out
  }, [stars, exo])
  const everything = useMemo(() => [...points, ...masers], [points, masers])
  const sample = useMemo(() => summarize(points), [points])             // the stars and planet-hosts: a cluster round the Sun
  const reach = useMemo(() => summarize(masers), [masers])              // the measured arm points: sparse, but across much of the galaxy
  const pickable = useMemo(() => (showMeasured ? everything : points), [showMeasured, everything, points])
  const mode: MapMode = view?.mode ?? 'top'

  // measure the space we are given (not in an effect body: the observer calls back)
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect()
      const next = { w: Math.max(1, Math.round(r.width)), h: Math.max(1, Math.round(r.height)) }
      setSize(next)
      setView((v) => v ?? fitView('top', next.w, next.h))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // ── drawing ──
  useEffect(() => {
    const cv = canvas.current
    if (!cv || !size || !view) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    cv.width = Math.round(size.w * dpr); cv.height = Math.round(size.h * dpr)
    const g = cv.getContext('2d')
    if (!g) return
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawMap(g, size.w, size.h, view, showMeasured ? everything : points, sample.farthestLy, picked, showArt, showGaia)
  }, [size, view, points, everything, showMeasured, showArt, showGaia, sample.farthestLy, picked])

  // ── moving around ──
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ moved: number; startX: number; startY: number; pinch: number } | null>(null)
  const rel = (e: { clientX: number; clientY: number }) => { const r = wrap.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }

  const zoom = useCallback((factor: number, at?: { x: number; y: number }) => {
    if (!size) return
    setView((v) => (v ? zoomAt(v, size.w, size.h, at?.x ?? size.w / 2, at?.y ?? size.h / 2, factor) : v))
  }, [size])

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0015), rel(e)) }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoom])

  const down = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, [role="dialog"]')) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = rel(e)
    pointers.current.set(e.pointerId, p)
    const two = [...pointers.current.values()]
    gesture.current = { moved: 0, startX: p.x, startY: p.y, pinch: two.length === 2 ? Math.hypot(two[0].x - two[1].x, two[0].y - two[1].y) : 0 }
  }
  const move = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId)
    if (!prev || !gesture.current || !size) return
    const p = rel(e)
    pointers.current.set(e.pointerId, p)
    const all = [...pointers.current.values()]
    if (all.length === 2) {
      const d = Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y)
      if (gesture.current.pinch > 0) zoom(d / gesture.current.pinch, { x: (all[0].x + all[1].x) / 2, y: (all[0].y + all[1].y) / 2 })
      gesture.current.pinch = d
      gesture.current.moved += 10
    } else {
      gesture.current.moved += Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y)
      setView((v) => (v ? panBy(v, p.x - prev.x, p.y - prev.y) : v))
    }
  }
  const up = (e: React.PointerEvent) => {
    const g = gesture.current
    pointers.current.delete(e.pointerId)
    if (pointers.current.size === 0 && g && g.moved < 8 && size && view) {
      const p = rel(e)
      setPicked(nearest(pickable, view, size.w, size.h, p.x, p.y, 18))   // a tap on empty space clears the card
    }
    if (pointers.current.size === 0) gesture.current = null
  }
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose() }
    else if (e.key === '+' || e.key === '=') zoom(1.4)
    else if (e.key === '-') zoom(1 / 1.4)
    else if (e.key.startsWith('Arrow') && size) {
      e.preventDefault()
      const d = 60
      setView((v) => (v ? panBy(v, e.key === 'ArrowLeft' ? d : e.key === 'ArrowRight' ? -d : 0, e.key === 'ArrowUp' ? d : e.key === 'ArrowDown' ? -d : 0) : v))
    }
  }

  const setMode = (m: MapMode) => { if (size) setView(fitView(m, size.w, size.h)) }
  const whole = () => { if (size) setView(fitView(mode, size.w, size.h)) }
  const near = () => { if (size) setView(fitView(mode, size.w, size.h, NEIGHBOURHOOD_LY, true)) }
  const widthPct = sample.widthShare * 100
  const summary = `Map of the Milky Way with ${sample.stars.toLocaleString('en-US')} catalogue stars and ${sample.hosts.toLocaleString('en-US')} planet-host stars near the Sun; the farthest is ${Math.round(sample.farthestLy).toLocaleString('en-US')} light-years away.`

  return (
    <div ref={wrap} className="map" role="region" aria-label="Milky Way map" tabIndex={0} onKeyDown={key} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <canvas ref={canvas} className="map__canvas" role="img" aria-label={summary} style={{ width: size?.w, height: size?.h }} />

      <div className="map__note">
        <strong>The Milky Way</strong>
        <span>{!stars || !exo ? 'Loading the catalogues…' : <>Real: {sample.stars.toLocaleString('en-US')} stars and {sample.hosts.toLocaleString('en-US')} planet-host stars, in their true places, all within {Math.round(sample.farthestLy).toLocaleString('en-US')} light-years of the Sun (under {widthPct < 1 ? '1' : Math.ceil(widthPct)}% of the galaxy’s width). Plus {reach.masers} radio-measured distances to star-forming regions, reaching out to about {(Math.round(reach.farthestLy / 1000) * 1000).toLocaleString('en-US')} light-years.</>}</span>
        {showGaia && mode === 'top' && <span className="map__note-dim">The blue-to-yellow haze is Gaia: about {Math.round(GAIA_ESTIMATED_STARS / 1e6).toLocaleString('en-US')} million stars with a good distance, counted in {GAIA.cellLy}-light-year squares out to {GAIA.extentLy.toLocaleString('en-US')} light-years from the Sun (estimated from a random {(GAIA.sampled / 1e6).toFixed(1)} million-star sample; no single stars are held). It shows how far Gaia can see, not the galaxy’s shape: dust hides the plane beyond a few thousand light-years and we sit in the middle of the patch.</span>}
        <span className="map__note-dim">The coloured diamonds are measured: they trace where the spiral arms really are, with the larger gaps where nothing has been measured. The faint arms, bar and glow behind are an artist’s impression (approximate).</span>
        {showMeasured && <span className="map__legend" aria-label="Arm colours">{ARM_FAMILIES.map((f) => <span key={f.name}><i style={{ background: f.color }} />{f.name}</span>)}</span>}
      </div>

      {picked && (
        <div className="map__card" role="dialog" aria-label={picked.name}>
          <div className="map__card-head"><strong style={{ color: picked.color }}>{picked.name}</strong><button type="button" className="icon-btn" onClick={() => setPicked(null)} aria-label="Close the star card">✕</button></div>
          <p>{picked.kind === 'maser' ? `A star-forming region in the ${picked.arm} arm group, its distance measured by radio interferometry` : picked.kind === 'host' ? 'A star with known planets' : 'A catalogue star'} · about {formatDistance(picked.distLy)} from the Sun · galactic l {picked.l.toFixed(1)}°, b {picked.b >= 0 ? '+' : ''}{picked.b.toFixed(1)}°</p>
          {picked.kind === 'maser' ? <p className="map__fine">Distance is 1 ÷ parallax, so the farthest regions are the least certain. Source: Reid et al. 2019 (VLBI).</p> : <button type="button" className="chip" onClick={() => onFly(picked.id)}>Fly there in the Space view</button>}
        </div>
      )}

      <div className="map__bar" role="toolbar" aria-label="Map controls">
        <div className="segmented" role="radiogroup" aria-label="View">
          {([['top', 'From above'], ['side', 'Edge-on']] as const).map(([m, label]) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} className={`segmented__item ${mode === m ? 'segmented__item--active' : ''}`} onClick={() => setMode(m)}>{label}</button>
          ))}
        </div>
        <button type="button" className="chip" aria-pressed={showMeasured} onClick={() => setShowMeasured((v) => !v)} title="The measured star-forming regions that trace the spiral arms">Measured</button>
        <button type="button" className="chip" aria-pressed={showGaia} disabled={mode !== 'top'} onClick={() => setShowGaia((v) => !v)} title="Gaia's star counts round the Sun (from above only)">Gaia stars</button>
        <button type="button" className="chip" aria-pressed={showArt} onClick={() => setShowArt((v) => !v)} title="The artist's-impression arms, bar and glow">Artist’s arms</button>
        <button type="button" className="chip" onClick={whole} title="The whole galaxy">Galaxy</button>
        <button type="button" className="chip" onClick={near} title="Zoom to the Sun's neighbourhood (3,000 light-years across each way)">Our patch</button>
        <button type="button" className="icon-btn" onClick={() => zoom(1 / 1.5)} aria-label="Zoom out" title="Zoom out">−</button>
        <button type="button" className="icon-btn" onClick={() => zoom(1.5)} aria-label="Zoom in" title="Zoom in">+</button>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close the map" title="Close the map">✕</button>
      </div>
    </div>
  )
}

// ─── Painting ────────────────────────────────────────────────────────────────────────────────────────────────────────────
function drawMap(g: CanvasRenderingContext2D, w: number, h: number, v: MapView, points: readonly MapStar[], farthest: number, picked: MapStar | null, art: boolean, gaia: boolean) {
  g.fillStyle = BG
  g.fillRect(0, 0, w, h)
  const s = v.scale
  const at = (x: number, y: number, z = 0) => project(v, w, h, { x, y, z })
  const [gcx, gcy] = at(0, 0)
  const halo = (text: string, x: number, y: number, color = '#c9d3e6', align: CanvasTextAlign = 'left') => {
    g.font = '11px ui-monospace, Menlo, monospace'; g.textAlign = align; g.textBaseline = 'middle'
    g.lineWidth = 3; g.strokeStyle = 'rgba(4,6,11,0.9)'; g.strokeText(text, x, y)
    g.fillStyle = color; g.fillText(text, x, y)
  }

  // Gaia star density (measured counts, top view only)
  if (gaia && v.mode === 'top') {
    const img = densityImage()
    if (img) {
      const half = GAIA.extentLy / GAIA.cellLy
      const a = cellBounds(-half, -half), b = cellBounds(half - 1, half - 1)       // opposite outer corners of the grid
      const [sx0, sy0] = at(a.x1, a.y0), [sx1, sy1] = at(b.x0, b.y1)
      g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'
      g.translate(sx0, sy0); g.scale(-1, -1)                                       // the image's first pixel is the screen's bottom-right corner: both axes run backwards
      g.drawImage(img, 0, 0, img.width, img.height, 0, 0, sx0 - sx1, sy0 - sy1)
      g.restore()
    }
  }

  // the glow of the disc and bulge (impression)
  if (art && v.mode === 'top') {
    const R = DISC_RADIUS_LY * s
    const grad = g.createRadialGradient(gcx, gcy, 0, gcx, gcy, R)
    grad.addColorStop(0, 'rgba(255, 226, 180, 0.34)'); grad.addColorStop(0.12, 'rgba(230, 200, 170, 0.20)'); grad.addColorStop(0.5, 'rgba(120, 140, 200, 0.10)'); grad.addColorStop(1, 'rgba(60, 80, 140, 0)')
    g.fillStyle = grad; g.beginPath(); g.arc(gcx, gcy, R, 0, Math.PI * 2); g.fill()
    // arms
    g.lineCap = 'round'
    for (const arm of ARMS) {
      const pts = armPoints(arm.crossing)
      // in short pieces, fading toward the rim
      const CH = 10, per = Math.floor(pts.length / CH)
      for (let c = 0; c < CH; c++) {
        const seg = pts.slice(c * per, Math.min(pts.length, (c + 1) * per + 1))
        const rMid = Math.hypot(seg[Math.floor(seg.length / 2)].x, seg[Math.floor(seg.length / 2)].y)
        const fade = 1 - Math.min(0.75, Math.max(0, (rMid - 28_000) / 24_000))
        g.beginPath()
        seg.forEach((p, i) => { const [x, y] = at(p.x, p.y); if (i) g.lineTo(x, y); else g.moveTo(x, y) })
        g.strokeStyle = `rgba(150, 170, 255, ${0.14 * fade})`; g.lineWidth = Math.min(22, Math.max(3, 2800 * s)); g.stroke()
        g.strokeStyle = `rgba(190, 205, 255, ${0.4 * fade})`; g.lineWidth = 1; g.stroke()
      }
      const lab = pts[Math.round(pts.length * 0.62)]
      const [lx, ly] = at(lab.x, lab.y)
      halo(`${arm.name} arm`, lx, ly, '#9fb2e8', 'center')
    }
    // the Orion Spur through the Sun
    g.beginPath()
    spurPoints().forEach((p, i) => { const [x, y] = at(p.x, p.y); if (i) g.lineTo(x, y); else g.moveTo(x, y) })
    g.strokeStyle = 'rgba(255, 226, 150, 0.5)'; g.lineWidth = Math.min(10, Math.max(1.5, 700 * s)); g.stroke()
    if (s > 0.0015) halo('Orion Spur (our local arm)', ...at(SUN_GC_LY, 3200), '#ffe39a', 'center')
    // the bar
    g.save(); g.translate(gcx, gcy)
    // the near end points toward the Sun's side: down and a little toward longitude +, which is to the left on this view
    g.rotate((BAR.angleDeg * Math.PI) / 180)
    g.beginPath(); g.ellipse(0, 0, BAR.halfWidthLy * s, BAR.halfLengthLy * s, 0, 0, Math.PI * 2)
    g.fillStyle = 'rgba(255, 214, 160, 0.16)'; g.fill(); g.restore()
  } else if (art) {
    // edge-on: the thin disc (to scale) and the central bulge (impression)
    const half = Math.max(1.5, (DISC_THICKNESS_LY / 2) * s)
    const [x0, y0] = at(0, 0)
    const R = DISC_RADIUS_LY * s
    g.fillStyle = 'rgba(150, 170, 255, 0.28)'; g.fillRect(x0 - R, y0 - half, 2 * R, 2 * half)
    const bulge = g.createRadialGradient(x0, y0, 0, x0, y0, 7000 * s)
    bulge.addColorStop(0, 'rgba(255, 226, 180, 0.5)'); bulge.addColorStop(1, 'rgba(255, 226, 180, 0)')
    g.fillStyle = bulge; g.beginPath(); g.ellipse(x0, y0, 7000 * s, 4200 * s, 0, 0, Math.PI * 2); g.fill()
    halo('The disc is about 1,000 light-years thick: drawn to scale', x0, y0 + Math.max(24, half + 16), '#7f90b8', 'center')
  }

  // distance rings round the Sun
  const [sx, sy] = at(SUN_GC_LY, 0)
  for (const ly of [100, 1_000, 10_000, 25_000]) {
    const r = ly * s
    if (r < 22 || r > Math.max(w, h) * 1.4) continue
    g.beginPath(); g.arc(sx, sy, r, 0, Math.PI * 2); g.strokeStyle = 'rgba(160, 175, 210, 0.22)'; g.lineWidth = 1; g.setLineDash([3, 5]); g.stroke(); g.setLineDash([])
    halo(`${ly.toLocaleString('en-US')} ly`, sx + r * 0.7071 + 3, sy - r * 0.7071 - 3, '#7f90b8')
  }
  // the edge of everything we hold
  if (farthest * s >= 6) {
    g.beginPath(); g.arc(sx, sy, farthest * s, 0, Math.PI * 2); g.strokeStyle = 'rgba(255, 255, 255, 0.55)'; g.lineWidth = 1.2; g.setLineDash([6, 4]); g.stroke(); g.setLineDash([])
    halo(`all our stars and planet-hosts lie inside this ring (${Math.round(farthest).toLocaleString('en-US')} ly)`, sx, sy - farthest * s - 9, '#e7edf9', 'center')
  }

  // the stars themselves: hosts underneath, catalogue stars on top
  const dot = (p: MapStar, radius: number, alpha: number) => {
    const [x, y] = project(v, w, h, p.p)
    if (x < -4 || y < -4 || x > w + 4 || y > h + 4) return
    g.globalAlpha = alpha; g.fillStyle = p.color; g.beginPath(); g.arc(x, y, radius, 0, Math.PI * 2); g.fill()
  }
  const r0 = Math.min(2.6, 1 + s * 6)
  for (const p of points) if (p.kind === 'host') dot(p, r0 * 0.8, 0.75)
  for (const p of points) if (p.kind === 'star') dot(p, r0 * 1.15, 0.95)
  g.globalAlpha = 1
  for (const p of points) {
    if (p.kind !== 'maser') continue
    const [x, y] = project(v, w, h, p.p)
    if (x < -8 || y < -8 || x > w + 8 || y > h + 8) continue
    const r = 4.2
    g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath()
    g.fillStyle = p.color; g.fill(); g.strokeStyle = 'rgba(4,6,11,0.9)'; g.lineWidth = 1; g.stroke()
  }

  // the galactic centre and the Sun
  g.strokeStyle = '#ffd9a0'; g.lineWidth = 1.5
  g.beginPath(); g.moveTo(gcx - 6, gcy - 6); g.lineTo(gcx + 6, gcy + 6); g.moveTo(gcx + 6, gcy - 6); g.lineTo(gcx - 6, gcy + 6); g.stroke()
  halo('Galactic centre · 26,000 light-years from the Sun', gcx + 10, gcy, '#ffd9a0')
  g.fillStyle = '#ffe566'; g.beginPath(); g.arc(sx, sy, 4.5, 0, Math.PI * 2); g.fill()
  g.strokeStyle = 'rgba(255, 229, 102, 0.55)'; g.lineWidth = 1; g.beginPath(); g.arc(sx, sy, 8, 0, Math.PI * 2); g.stroke()
  halo('Sun', sx + 12, sy + 2, '#ffe566')

  // the picked star
  if (picked) {
    const [px, py] = project(v, w, h, picked.p)
    g.strokeStyle = '#ffffff'; g.lineWidth = 1.5; g.beginPath(); g.arc(px, py, 7, 0, Math.PI * 2); g.stroke()
    halo(picked.name, px + 11, py - 9, '#ffffff')
  }

  // the scale bar
  const bar = niceScale(s, Math.min(120, w * 0.3))
  const bx = 14, by = h - 96
  g.strokeStyle = '#c9d3e6'; g.lineWidth = 2
  g.beginPath(); g.moveTo(bx, by - 5); g.lineTo(bx, by); g.lineTo(bx + bar.px, by); g.lineTo(bx + bar.px, by - 5); g.stroke()
  halo(bar.label, bx, by - 14)
}
