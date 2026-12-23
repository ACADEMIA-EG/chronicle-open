/**
 * Viewport 2 — Entity Lifecycle (Deep Space)
 * One scene per epoch (see scenes.tsx); CURRENT is the solar system with animated orbits
 * (phase-locked to NASA Horizons positions when synced).
 * Blueprint: Star → Planet → Satellite camera fly-to.
 *
 * Positions are computed per-frame inside the render loop (refs, not React state),
 * so the React tree only re-renders when data or selection changes.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, OrbitControls, Stars } from '@react-three/drei'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { epochLabel, type EpochId } from '../state'
import { apiJson } from '../config'
import { usePolling } from '../hooks/usePolling'
import type { RegistryNode } from '../types'
import EpochHud from './EpochHud'
import { AncientSky, EarthScene, HudOffset, InterstellarStars, PrimordialScene, type SwarmStats } from './scenes'
import { PlanetBody, SunBody } from './bodies'
import { MilkyWay } from './skyfx'
import GalaxyField from './galaxies'
import { ExoField, ExoSystem } from './exoplanets'
import { useExoplanets } from '../hooks/useExoplanets'
import { useNgcGalaxies } from '../hooks/useNgcGalaxies'
import { BODY_FACTS, MOONS } from '../lib/bodyFacts'
import { PLANET_CFG } from '../lib/planets'
import { classify, hostId, planetBlurb, planetId, planetOffset, planetRows, planetSize, starColor, systemFlyDistance } from '../lib/exoplanets'
import { GALAXY_BY_ID } from '../data/galaxies'
import { formatSize, galaxyColor, galaxyDiscSize, galaxyFlyDistance, galaxyPosition, galaxyType } from '../lib/galaxies'
import { hasLook } from '../lib/bodyids'
import { useQuality } from '../lib/prefs'
import { useOrbitalCatalog, type Shell } from '../lib/orbit'
import { buildSkyStars, starScenePosition, useEarthData, usePoleTrack, useStarCatalog } from '../lib/sky'
import type { StarCatalog } from '../lib/stars'
import type { CoreLayer } from '../lib/core'
import { useDraggable } from '../hooks/useDraggable'
import { layerOfNode, type WorkspaceControls } from '../lib/workspace'
import { realPointFor } from '../lib/realpoint'
import InstrumentLayer, { MeasureLine, type PinNode } from './instruments'
import { ControlChip, SpeedChip, SceneSwitcher } from './ControlChip'
import ObjectImage from './ObjectImage'
import SkyImage from './SkyImage'
import TransitCurve from './TransitCurve'
import PlanetSpectrum from './PlanetSpectrum'
import { advanceOrbit, orbitTime } from '../lib/orbitClock'
import { angularSizeArcmin } from '../lib/skyimage'
import type { RealPoint } from '../lib/measure'

interface EntityLifecycleProps {
  currentEpoch: EpochId
  selectedNode: string | null
  onNodeSelect: (id: string | null) => void
  /** false → render loop paused (hidden tab, phone tab not shown). */
  active: boolean
  /** Constellation lines to the nearest nodes of the selection (/find --show-vectors). */
  showVectors?: boolean
  /** Selected seismic event on the Earth scenes (lifted so another panel can point at one). */
  selectedQuake: string | null
  onSelectQuake: (id: string | null) => void
  /** Year shown by the ancient-sky scene (negative = BCE). */
  skyYear: number
  onSkyYear: (year: number) => void
  /** The Earth layer being animated in the Earth view (inner core, outer core, mantle, crust, magnetosphere). */
  coreLayer: CoreLayer | null
  onCoreLayer: (layer: CoreLayer | null) => void
  /** A hazard event id to select once the hazards have loaded (from a notification link). */
  focusHazard?: string | null
  /** A satellite to select and fly to on the Validation globe (from `find <satellite>` or the Orbital panel search). */
  focusSat?: { norad: number; key: number } | null
  /** A place to point at ("show me Qatar"): the Earth view turns to face it and drops a pin. */
  focusPlace?: { name: string; lat: number; lon: number; key: number } | null
  /** Scene icons on the canvas switch the scene (the dashboard passes this; the workspace has its own bar). */
  onEpoch?: (e: EpochId) => void
  /** A heat source picked on the Earth panel: only it is drawn in the Earth scene. */
  focusHeat?: string | null
  /** Everything picked on the Earth scene was deselected (blank tap, close button): the app forgets its quake/hazard/heat focus. */
  onClearEarth?: () => void
  /** The guided tour: its launcher icon, what it is showing (it overrides the layer toggles while it plays), and its card. */
  onTour?: () => void
  /** The Milky Way map: its launcher icon. */
  onMap?: () => void
  tourLayers?: { stars?: boolean; galaxies?: boolean; exoplanets?: boolean } | null
  /** A tour is playing: the object card and help card step aside so the tour card has the screen. */
  tourActive?: boolean
  overlay?: React.ReactNode
  /** Research workspace: the page owns the layers, instruments, pins and camera mode; the built-in toolbar and help are hidden. */
  workspace?: WorkspaceControls
}

interface VisualNode {
  id: string
  name: string
  type: string
  color: string
  size: number
  temp: number
  /** An interstellar star: the camera keeps a wider distance than for a planet. */
  far?: boolean
  /** Rows for the details card (exoplanets). */
  rows?: Array<[string, string]>
  /** How close the camera stops when flying here (galaxies fill the view). */
  flyDistance?: number
  /** An everyday-language note shown on the details card (galaxies). */
  blurb?: string
  /** Scene position at animation time t (written into `out`). */
  posAt: (t: number, out: THREE.Vector3) => THREE.Vector3
}

/** A small spiral, for the Milky Way map button. */
const MAP_ICON = <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 12c0-1.6 1.6-2.1 2.6-1.2 1.4 1.3.6 3.6-1.4 4.1-2.7.7-5.2-1.2-5.2-4C8 7.600 11 5.200 14.600 5.800c4.300.7 6.500 4.800 5.400 8.600" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>


const STAR_CFG: Record<string, { pos: [number, number, number]; sz: number; col: string }> = {
  SIRIUS: { pos: [-15, 3, -8], sz: 0.22, col: '#b0d4ff' },
  POLARIS: { pos: [0, 16, 0], sz: 0.18, col: '#ffffff' },
  BETELGEUSE: { pos: [18, -2, -10], sz: 0.38, col: '#ff6644' },
}

const CLOSE_UP = new Set(['ISS', 'LUNA', 'JWST'])

/** Orbit phase so that t=0 matches the real heliocentric ecliptic longitude. */
function phaseFor(node: RegistryNode): number {
  if (node.pos_x_au == null || node.pos_y_au == null) return 0
  const θ = Math.atan2(node.pos_y_au, node.pos_x_au)
  // scene: x = r·sin(φ), z = r·cos(φ) ↔ ecliptic x → scene x, ecliptic y → scene −z
  return Math.atan2(Math.cos(θ), -Math.sin(θ))
}

function buildVisualNodes(dbNodes: RegistryNode[], catalog: StarCatalog | null): VisualNode[] {
  const byId = new Map(dbNodes.map((n) => [n.node_id, n]))
  const earth = PLANET_CFG.EARTH
  const earthPhase = byId.has('EARTH') ? phaseFor(byId.get('EARTH')!) : 0
  const earthAt = (t: number, out: THREE.Vector3) =>
    out.set(Math.sin(t * earth.spd + earthPhase) * earth.r, 0, Math.cos(t * earth.spd + earthPhase) * earth.r)

  const out: VisualNode[] = []
  for (const node of dbNodes) {
    const id = node.node_id
    const base = { id, name: node.name }

    if (id === 'SOL') {
      out.push({ ...base, type: 'STAR (G2V)', color: '#ffe566', size: 0.6, temp: 5778, posAt: (_t, o) => o.set(0, 0, 0) })
    } else if (node.node_type === 'hardware_node' && (catalog?.byId.get(id.toUpperCase()) || STAR_CFG[id])) {
      // Registry stars sit where they really are (direction from the catalogue, log-compressed distance) once it has loaded.
      const c = catalog?.byId.get(id.toUpperCase())
      const cfg = STAR_CFG[id] as (typeof STAR_CFG)[string] | undefined
      const fixed = c ? starScenePosition(c.ra, c.dec, c.dist) : new THREE.Vector3(...(cfg?.pos ?? [0, 0, 0]))
      out.push({ ...base, type: `${node.spectral_class || 'STAR'}${c ? ` · ${Math.round(c.dist).toLocaleString()} ly` : ''}`, color: cfg?.col ?? c?.color ?? '#ffffff',
        size: cfg?.sz ?? 0.2, temp: node.temperature_k || 5000, posAt: (_t, o) => o.copy(fixed) })
    } else if (PLANET_CFG[id]) {
      const p = PLANET_CFG[id]
      const phase = phaseFor(node)
      out.push({
        ...base, type: 'PLANET', color: p.col, size: p.sz, temp: node.temperature_k || (id === 'EARTH' ? 288 : 200), ...factsFor(id),
        posAt: id === 'EARTH' ? earthAt : (t, o) => o.set(Math.sin(t * p.spd + phase) * p.r, 0, Math.cos(t * p.spd + phase) * p.r),
      })
    } else if (id === 'LUNA') {
      out.push({
        ...base, name: 'Luna', type: 'SATELLITE', color: '#aaaaaa', size: 0.05, temp: 250, ...factsFor('LUNA'),
        posAt: (t, o) => earthAt(t, o).add(new THREE.Vector3(Math.sin(t * 3.5) * 0.5, 0.03, Math.cos(t * 3.5) * 0.5)),
      })
    } else if (id === 'ISS') {
      out.push({
        ...base, name: 'ISS', type: 'ORBITAL STATION', color: '#00ffee', size: 0.025, temp: 0,
        posAt: (t, o) => earthAt(t, o).add(new THREE.Vector3(Math.sin(t * 12) * 0.26, 0.04, Math.cos(t * 12) * 0.26)),
      })
    } else if (id === 'JWST') {
      out.push({
        ...base, name: 'JWST', type: 'SPACE TELESCOPE', color: '#ffdd44', size: 0.025, temp: 0,
        posAt: (t, o) => earthAt(t, o).multiplyScalar(1.08).setY(0.1),
      })
    }
  }
  // The big moons of Jupiter, Saturn and Neptune: schematic orbits round their planet, each a body you can fly to.
  for (const [mid, m] of Object.entries(MOONS)) {
    const parent = PLANET_CFG[m.parent]
    const pnode = byId.get(m.parent)
    if (!parent || !pnode) continue
    const phase = phaseFor(pnode), mphase = (mid.charCodeAt(0) + mid.length) * 1.7
    out.push({
      id: mid, name: m.name, type: `MOON OF ${m.parent}`, color: m.col, size: m.sz, temp: 0, flyDistance: 0.3, ...factsFor(mid),
      posAt: (t, o) => o.set(Math.sin(t * parent.spd + phase) * parent.r + Math.sin(t * m.spd + mphase) * m.r, Math.sin(mphase) * 0.04, Math.cos(t * parent.spd + phase) * parent.r + Math.cos(t * m.spd + mphase) * m.r),
    })
  }
  return out
}

/** The "what is it made of" rows and the plain-language lead for a body of our own solar system. */
function factsFor(id: string): { rows?: Array<[string, string]>; blurb?: string } {
  const f = BODY_FACTS[id]
  return f ? { rows: f.rows, blurb: f.gloss } : {}
}

function matches(node: VisualNode, query: string): boolean {
  const q = query.toUpperCase()
  return node.id === q || node.name.toUpperCase() === q
}

// ─── Single clickable node ───────────────────────────────────────────────────
/** Advances the orbit clock once per frame, before anything reads it. */
function OrbitTicker() {
  useFrame((_, delta) => advanceOrbit(delta), -1)
  return null
}

function SpaceNode({ node, onSelect }: { node: VisualNode; onSelect: (id: string) => void }) {
  const groupRef = useRef<THREE.Group>(null)
  const meshRef = useRef<THREE.Mesh>(null)
  const glowRef = useRef<THREE.Mesh>(null)
  const [hovered, setHovered] = useState(false)
  const shaded = hasLook(node.id)

  useFrame((state) => {
    const t = orbitTime()
    if (groupRef.current) node.posAt(t, groupRef.current.position)
    if (meshRef.current) meshRef.current.scale.setScalar(1 + Math.sin(state.clock.elapsedTime * 2 + node.size * 40) * 0.06)
    if (glowRef.current) {
      glowRef.current.scale.setScalar(hovered ? 4 : 2.8)
      ;(glowRef.current.material as THREE.MeshBasicMaterial).opacity =
        shaded ? (hovered ? 0.1 : 0) : hovered ? 0.18 : 0.05 + Math.sin(state.clock.elapsedTime * 1.5) * 0.02
    }
  })

  return (
    <group ref={groupRef}>
      <mesh ref={glowRef}>
        <sphereGeometry args={[node.size, 16, 16]} />
        <meshBasicMaterial color={node.color} transparent opacity={0.05} depthWrite={false} />
      </mesh>

      {/* Invisible, larger hit target so small bodies are tappable on touch screens */}
      <mesh
        onClick={(e) => { e.stopPropagation(); onSelect(node.id) }}
        onPointerOver={(e) => { e.stopPropagation(); setHovered(true); document.body.style.cursor = 'pointer' }}
        onPointerOut={() => { setHovered(false); document.body.style.cursor = '' }}
      >
        <sphereGeometry args={[Math.max(node.size * 2.2, 0.12), 12, 12]} />
        <meshBasicMaterial visible={false} />
      </mesh>

      {shaded ? (
        node.id === 'SOL' ? <SunBody size={node.size} /> : <PlanetBody id={node.id} size={node.size} />
      ) : (
        <>
          <mesh ref={meshRef}>
            <sphereGeometry args={[node.size, 32, 32]} />
            <meshStandardMaterial color={node.color} emissive={node.color} emissiveIntensity={hovered ? 2.5 : 1.2} toneMapped={false} />
          </mesh>
          <pointLight color={node.color} intensity={hovered ? 2 : 0.6} distance={6} />
        </>
      )}

      {hovered && (
        <Html position={[0, node.size + 0.3, 0]} center style={{ pointerEvents: 'none' }}>
          <div className="space-tooltip">
            <div className="space-tooltip__name" style={{ color: node.color }}>{node.name}</div>
            <div className="space-tooltip__type">{node.type}</div>
          </div>
        </Html>
      )}
    </group>
  )
}

// ─── Constellation lines to the 3 nearest nodes of the selection ────────────
function ConstellationLines({ target, nodes }: { target: VisualNode | null; nodes: VisualNode[] }) {
  const linesRef = useRef<THREE.LineSegments>(null)
  const tmp = useMemo(() => ({ a: new THREE.Vector3() }), [])
  const positions = useMemo(() => new Float32Array(3 * 2 * 3), [])

  useFrame(() => {
    const geometry = linesRef.current?.geometry
    if (!target || !geometry) return
    const t = orbitTime()
    const tPos = target.posAt(t, tmp.a).clone()
    const nearest = nodes
      .filter((n) => n.id !== target.id)
      .map((n) => {
        const p = n.posAt(t, new THREE.Vector3())
        return { p, d: p.distanceTo(tPos) }
      })
      .sort((x, y) => x.d - y.d)
      .slice(0, 3)
    const arr = geometry.attributes.position.array as Float32Array
    nearest.forEach(({ p }, i) => arr.set([tPos.x, tPos.y, tPos.z, p.x, p.y, p.z], i * 6))
    geometry.setDrawRange(0, nearest.length * 2)
    geometry.attributes.position.needsUpdate = true
    geometry.computeBoundingSphere()
  })

  if (!target) return null
  return (
    <lineSegments ref={linesRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <lineBasicMaterial color={0x00ffcc} transparent opacity={0.35} />
    </lineSegments>
  )
}

// ─── Camera: fly to the selection, then follow it while the user can orbit ──
const HOME_POSITION = new THREE.Vector3(6, 5, 10)

function CameraRig({ target, homeKey, anchored }: { target: VisualNode | null; homeKey: number; anchored: boolean }) {
  const controlsRef = useThree((s) => s.controls) as unknown as OrbitControlsImpl | null
  const userMoved = useRef(false)
  const flying = useRef(false)
  const anchoredRef = useRef(anchored)
  useEffect(() => { anchoredRef.current = anchored }, [anchored])
  const camera = useThree((s) => s.camera)
  // Once the user takes hold of the view, it is theirs: no more auto-spin around the Sun until "Home".
  useEffect(() => {
    if (!controlsRef) return
    const onStart = () => { userMoved.current = true; if (!anchoredRef.current) flying.current = false }
    controlsRef.addEventListener('start', onStart)
    return () => controlsRef.removeEventListener('start', onStart)
  }, [controlsRef])
  useEffect(() => {
    if (!homeKey || !controlsRef) return
    userMoved.current = false
    camera.position.copy(HOME_POSITION)
    controlsRef.target.set(0, 0, 0)
    controlsRef.update()
  }, [homeKey, controlsRef, camera])

  const lastId = useRef<string | null>(null)
  const prev = useMemo(() => new THREE.Vector3(), [])
  const cur = useMemo(() => new THREE.Vector3(), [])
  const dest = useMemo(() => new THREE.Vector3(), [])

  useFrame((state) => {
    const controls = state.controls as unknown as OrbitControlsImpl | null
    if (!controls) return
    controls.autoRotate = !target && !userMoved.current
    if (!target) {
      lastId.current = null
      return
    }
    const t = orbitTime()
    target.posAt(t, cur)
    if (lastId.current !== target.id) {
      lastId.current = target.id
      flying.current = true
      prev.copy(cur)
    }
    if (!anchored && !flying.current) {
      prev.copy(cur)  // free flight: the view belongs to the user, nothing pins it to the selection
      return
    }
    if (flying.current) {
      const dist = target.flyDistance ?? (target.id === 'SOL' ? 3.5 : target.id === 'LUNA' ? 0.4 : CLOSE_UP.has(target.id) ? 0.7 : target.far ? 6 : Math.max(0.8, target.size * (target.id === 'SATURN' ? 10 : 6)))
      if (MOONS[target.id]) {
        // a moon: stand on the sunlit side, a little to one side, so its lit face is what you see
        const d = new THREE.Vector3(cur.x, 0, cur.z).normalize()
        dest.copy(cur).addScaledVector(d, -0.85 * dist).add(new THREE.Vector3(-d.z * 0.5 * dist, dist * 0.3, d.x * 0.5 * dist))
      } else dest.copy(cur).add(new THREE.Vector3(0, dist * 0.3, dist))
      state.camera.position.lerp(dest, 0.06)
      controls.target.lerp(cur, 0.1)
      if (state.camera.position.distanceTo(dest) < 0.02) { flying.current = false; controls.target.copy(cur) }
    } else {
      // Follow the moving body; user rotation, zoom and pan stay theirs (the pivot rides along with the body instead of snapping back to it).
      const step = cur.clone().sub(prev)
      state.camera.position.add(step)
      controls.target.add(step)
    }
    prev.copy(cur)
    controls.update()
  })

  return null
}

/** On-screen move buttons (workspace): shift the view right/up or zoom, for touch screens where there is no keyboard and two-finger drags are easy to miss. */
function NudgeRig({ nudge }: { nudge: WorkspaceControls['nudge'] }) {
  const controls = useThree((s) => s.controls) as unknown as OrbitControlsImpl | null
  const camera = useThree((s) => s.camera)
  const last = useRef(0)
  useEffect(() => {
    if (!nudge || !controls || nudge.n === last.current) return
    last.current = nudge.n
    const dist = camera.position.distanceTo(controls.target)
    const off = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0).multiplyScalar(nudge.dx * dist * 0.1)
      .add(new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1).multiplyScalar(nudge.dy * dist * 0.1))
    camera.position.add(off)
    controls.target.add(off)
    if (nudge.dz) camera.position.lerp(controls.target, nudge.dz * 0.1)
    controls.update()
  }, [nudge, controls, camera])
  return null
}

// ─── Info panels ─────────────────────────────────────────────────────────────
const INSTRUCTIONS_KEY = 'chronos.hideSpaceHelp'

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return <div className="node-info-panel__row"><span>{label}</span><span>{value}</span></div>
}

function NodeDetails({ node, raw, onClose, point, sizeArcmin, vmag }: { node: VisualNode; raw: RegistryNode | undefined; onClose: () => void; point: RealPoint | null; sizeArcmin?: number | null; vmag?: number | null }) {
  const pos = (v: number | null | undefined) => v != null && v > 0
  const { grip, style } = useDraggable()
  // On a touch screen the card starts as a one-line strip, so the scene stays usable; the arrow opens the details.
  const [open, setOpen] = useState(() => !(typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches))
  return (
    <div className={`node-info-panel node-info-panel--compact${open ? '' : ' node-info-panel--shut'}`} role="dialog" aria-label={`${node.name} details`} style={style}>
      <div className="node-info-panel__header" {...grip} title="Drag to move (double-tap to reset)">
        <span className="node-info-panel__name" style={{ color: node.color }}>✦ {node.name}<small>{node.type}</small></span>
        <span className="node-info-panel__btns">
          <button type="button" className="icon-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? 'Hide details' : 'Show details'} title={open ? 'Hide details' : 'Show details'}>{open ? '▾' : '▴'}</button>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Deselect" title="Deselect">✕</button>
        </span>
      </div>
      {open && (
        <div className="node-info-panel__details">
          <ObjectImage id={node.id} />
          <TransitCurve id={node.id} />
          <PlanetSpectrum id={node.id} />
          <SkyImage key={node.id} point={point} sizeArcmin={sizeArcmin} magnitude={vmag} />
          {raw?.spectral_class && <Row label="Spectral Class" value={raw.spectral_class} />}
          {node.temp > 0 && <Row label="Temperature" value={`${node.temp.toLocaleString()} K`} />}
          {pos(raw?.mass_kg) && <Row label="Mass" value={`${raw!.mass_kg!.toExponential(3)} kg`} />}
          {pos(raw?.radius_km) && <Row label="Radius" value={`${raw!.radius_km!.toLocaleString()} km`} />}
          {pos(raw?.semi_major_axis_au) && <Row label="Orbit Axis" value={`${raw!.semi_major_axis_au} AU`} />}
          {pos(raw?.orbital_period_days) && <Row label="Orbit Period" value={`${raw!.orbital_period_days} days`} />}
          {pos(raw?.altitude_km) && <Row label="Altitude" value={`${raw!.altitude_km!.toLocaleString(undefined, { maximumFractionDigits: 1 })} km`} />}
          {pos(raw?.signal_frequency_mhz) && <Row label="Frequency" value={`${raw!.signal_frequency_mhz} MHz`} />}
          {raw?.pos_x_au != null && (
            <Row label="Helio (AU)" value={`${raw.pos_x_au.toFixed(2)}, ${raw.pos_y_au?.toFixed(2)}, ${raw.pos_z_au?.toFixed(2)}`} />
          )}
          {pos(raw?.distance_ly) && <Row label="Distance" value={`${raw!.distance_ly} ly`} />}
          {raw?.description && <div className="node-info-panel__desc">{raw.description}</div>}
          {node.rows?.map(([k, v]) => <Row key={k} label={k} value={v} />)}
          {node.blurb && <div className="node-info-panel__desc">{node.blurb}</div>}
        </div>
      )}
    </div>
  )
}

function readHideHelp(): boolean {
  try {
    return localStorage.getItem(INSTRUCTIONS_KEY) === '1'
  } catch {
    return false
  }
}

// ─── Main Component ───────────────────────────────────────────────────────────
export default function EntityLifecycle({ currentEpoch, onNodeSelect, selectedNode, active, showVectors = true, selectedQuake, onSelectQuake, skyYear, onSkyYear, coreLayer, onCoreLayer, focusHazard, focusSat, focusPlace, workspace: ws, onEpoch, focusHeat, onClearEarth, onTour, onMap, tourLayers, tourActive, overlay }: EntityLifecycleProps) {
  const [placeClosed, setPlaceClosed] = useState(0) // key of a place pin the user dismissed
  const quality = useQuality()
  const [dbNodes, setDbNodes] = useState<RegistryNode[]>([])
  const [hideHelp, setHideHelp] = useState(readHideHelp)
  const helpDrag = useDraggable()
  const [ownShells, setShells] = useState<Record<Shell, boolean>>({ LEO: true, MEO: true, GEO: true, HEO: true })
  const shells = ws ? ws.shells : ownShells
  const [selectedSat, setSelectedSat] = useState<number | null>(null)
  const [flyKey, setFlyKey] = useState(0)
  const flownKey = useRef(0)
  const [wide, setWide] = useState(false)
  const [selectedHazard, setSelectedHazard] = useState<string | null>(null)
  const [swarm, setSwarm] = useState<SwarmStats>({ total: 0, visible: 0 })
  const isCurrent = currentEpoch === 'CURRENT'
  const earthEpoch = currentEpoch === 'HARDWARE' || currentEpoch === 'VALIDATION'
  const starCatalog = useStarCatalog(active && (currentEpoch === 'ANCIENT' || currentEpoch === 'CURRENT'))
  const [ownPan, setNavPan] = useState(false)
  const [ownAnchored, setAnchored] = useState(true)
  const [ownBeyond, setShowBeyond] = useState(true)
  const [ownGalaxies, setShowGalaxies] = useState(true)
  const navPan = ws ? ws.pan : ownPan
  const anchored = ws ? ws.anchored : ownAnchored
  const showBeyond = tourLayers?.stars ?? (ws ? ws.layers.stars : ownBeyond)
  const showGalaxies = tourLayers?.galaxies ?? (ws ? ws.layers.galaxies : ownGalaxies)
  const vectorsOn = ws ? ws.layers.vectors : showVectors
  const [ownExo, setShowExo] = useState(false)
  const showExo = tourLayers?.exoplanets ?? (ws ? ws.layers.exoplanets : ownExo)
  const exoSelected = !!selectedNode && selectedNode.startsWith('EXO')
  const survey = useNgcGalaxies(active && isCurrent && (showGalaxies || !!selectedNode?.startsWith('GAL-')))
  const pinsNeedExo = !!ws && ws.pins.some((p) => !!p && p.startsWith('EXO'))
  const exo = useExoplanets(showExo || exoSelected || pinsNeedExo)
  const exoHost = useMemo(() => {
    if (!exo || !selectedNode || !exoSelected) return null
    const p = exo.planetById.get(selectedNode)
    return p ? exo.byId.get(hostId(p.host)) ?? null : exo.byId.get(selectedNode) ?? null
  }, [exo, selectedNode, exoSelected])
  const [ownHomeKey, setHomeKey] = useState(0)
  const homeKey = ws ? ws.homeKey : ownHomeKey
  const skyStars = useMemo(() => buildSkyStars(dbNodes, starCatalog, skyYear), [dbNodes, starCatalog, skyYear])
  const poleTrack = usePoleTrack(active && currentEpoch === 'ANCIENT')
  const earth = useEarthData(active && earthEpoch, currentEpoch === 'VALIDATION')
  const focused = useRef<string | null>(null)
  useEffect(() => {
    if (!focusHazard) { focused.current = null; return }   // deselected: the same hazard can be picked again later
    const h = focused.current !== focusHazard ? earth.hazards.find((x) => x.event === focusHazard) : undefined
    if (h) { focused.current = focusHazard; setSelectedHazard(h.id) }
  }, [focusHazard, earth.hazards])
  const catalog = useOrbitalCatalog(active && currentEpoch === 'VALIDATION')
  useEffect(() => {
    if (focusSat && focusSat.key !== flownKey.current) { flownKey.current = focusSat.key; setSelectedSat(focusSat.norad); setFlyKey(focusSat.key) }
  }, [focusSat])

  usePolling(async (signal) => {
    const d = await apiJson<{ nodes: RegistryNode[] }>('/api/nodes', { signal })
    setDbNodes(d.nodes || [])
  }, 60_000)

  const visualNodes = useMemo(() => buildVisualNodes(dbNodes, starCatalog), [dbNodes, starCatalog])
  const registryStarIds = useMemo(() => new Set(dbNodes.filter((n) => n.node_type === 'hardware_node').map((n) => n.node_id.toUpperCase())), [dbNodes])
  // A catalogue star picked in the Space view (or by `find`): a one-off node so the camera can fly to it and the card can describe it.
  const resolveExtra = useCallback((id: string): VisualNode | null => {
    if (exo && id.startsWith('EXO')) {
      const ep = exo.planetById.get(id)
      if (ep) {
        const host = exo.byId.get(hostId(ep.host))!
        const base = starScenePosition(host.ra, host.dec, host.ly)
        const k = classify(ep)
        return { id: planetId(ep.name), name: ep.name, type: `EXOPLANET · ${k.label}`, color: k.color, size: planetSize(ep.radius), temp: 0,
          flyDistance: 0.9, rows: planetRows(ep), blurb: planetBlurb(ep), posAt: (t, o) => { const d = planetOffset(ep, t); return o.set(base.x + d.x, base.y + d.y, base.z + d.z) } }
      }
      const h = exo.byId.get(id)
      if (h) {
        const fixed = starScenePosition(h.ra, h.dec, h.ly)
        return { id: h.id, name: h.name, type: `STAR${h.sptype ? ` · ${h.sptype}` : ''} · ${Math.round(h.ly).toLocaleString()} ly`, color: starColor(h.teff), size: 0.3,
          temp: h.teff ?? 0, flyDistance: systemFlyDistance(h.planets), rows: h.planets.map((p): [string, string] => [p.name.replace(`${h.name} `, ''), classify(p).label]), blurb: `${h.planets.length} known planet${h.planets.length === 1 ? '' : 's'}. Tap one to read about it.`, posAt: (_t, o) => o.copy(fixed) }
      }
    }
    const gal = GALAXY_BY_ID.get(id) ?? survey?.byId.get(id)
    if (gal) {
      const fixed = galaxyPosition(gal)
      return { id: gal.id, name: gal.name, type: galaxyType(gal), color: galaxyColor(gal), size: galaxyDiscSize(gal), temp: 0, far: true, flyDistance: galaxyFlyDistance(gal), posAt: (_t, o) => o.copy(fixed),
        blurb: `${gal.note}. About ${formatSize(gal.kly)}.` }
    }
    const c = starCatalog && !visualNodes.some((n) => matches(n, id)) ? starCatalog.lookup(id) : undefined
    if (!c) return null
    const fixed = starScenePosition(c.ra, c.dec, c.dist)
    return { id: c.id, name: c.name, type: `STAR · mag ${c.vmag.toFixed(2)} · ${Math.round(c.dist).toLocaleString()} ly${c.designation && c.designation !== c.name ? ` · ${c.designation}` : ''}`,
      color: c.color, size: 0.2, temp: 0, far: true, posAt: (_t, o) => o.copy(fixed) }
  }, [starCatalog, visualNodes, exo, survey])
  const starTarget = useMemo(() => (selectedNode ? resolveExtra(selectedNode) : null), [selectedNode, resolveExtra])
  const registryTarget = selectedNode ? visualNodes.find((n) => matches(n, selectedNode)) : undefined
  const target: VisualNode | null = registryTarget ?? starTarget
  const raw = target ? dbNodes.find((n) => n.node_id === target.id) : undefined

  // Workspace: draw only the layers that are on, and tell the page what is selected (with its real catalogued position).
  const shownNodes = useMemo(() => {
    if (!ws) return visualNodes
    return visualNodes.filter((n) => { const l = layerOfNode(n.id); return l ? ws.layers[l] : registryStarIds.has(n.id.toUpperCase()) ? ws.layers.stars : true })
  }, [ws, visualNodes, registryStarIds])
  const realCtx = useMemo(() => ({ nodes: dbNodes, stars: starCatalog, exo, survey }), [dbNodes, starCatalog, exo, survey])
  const onInspect = ws?.onInspect
  const inspect = useMemo(() => (target ? { id: target.id, name: target.name, type: target.type, color: target.color, point: realPointFor(target.id, target.name, realCtx),
    rows: [...(target.rows ?? [])], blurb: target.blurb ?? raw?.description ?? undefined,
    vmag: starCatalog?.byId.get(target.id.toUpperCase())?.vmag ?? null,
    sizeArcmin: (() => { const g = GALAXY_BY_ID.get(target.id) ?? survey?.byId.get(target.id); return g ? angularSizeArcmin(g.kly, g.mly) : null })() } : null), [target, realCtx, raw, survey, starCatalog])
  useEffect(() => { onInspect?.(inspect) }, [onInspect, inspect])
  const pinNode = useCallback((id: string | null): PinNode | null => {
    if (!id) return null
    const v = visualNodes.find((n) => n.id === id) ?? resolveExtra(id)
    return v ? { id: v.id, name: v.name, posAt: v.posAt } : null
  }, [visualNodes, resolveExtra])
  const pinA = ws ? pinNode(ws.pins[0]) : null
  const pinB = ws ? pinNode(ws.pins[1]) : null

  const dismissHelp = () => {
    setHideHelp(true)
    try {
      localStorage.setItem(INSTRUCTIONS_KEY, '1')
    } catch { /* private mode */ }
  }

  return (
    <div className="canvas-container">
      <Canvas
        frameloop={active ? 'always' : 'never'}
        dpr={quality === 'low' ? 1 : [1, 2]}
        camera={{ position: [6, 5, 10], fov: 48, near: 0.01, far: 900 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        raycaster={{ params: { Points: { threshold: 0.6 } } } as never}
        onPointerMissed={() => {
          if (selectedNode) onNodeSelect(null)
          if (earthEpoch) { onSelectQuake(null); setSelectedHazard(null); onClearEarth?.() }   // a tap on empty space deselects, and everything shows again
        }}
        aria-label={`3D scene: ${currentEpoch.toLowerCase()} epoch`}
      >
        <OrbitControls makeDefault enablePan enableZoom enableRotate autoRotateSpeed={0.25} minDistance={isCurrent && !anchored ? 0.01 : 0.2}
          maxDistance={isCurrent ? (anchored ? 170 : 400) : 80} zoomToCursor={isCurrent && !anchored}
          mouseButtons={{ LEFT: navPan ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: navPan ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN }}
          touches={{ ONE: navPan ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }} />
        <OrbitTicker />
        {ws && <NudgeRig nudge={ws.nudge} />}
        <ambientLight intensity={isCurrent ? 0.2 : 0.35} />
        <Stars radius={90} depth={70} count={4000} factor={4} saturation={0.1} fade speed={0.3} />

        {isCurrent && (
          <>
            <pointLight position={[0, 0, 0]} color="#ffe566" intensity={3} distance={25} />
            <directionalLight position={[5, 5, 3]} intensity={0.4} />
            <CameraRig target={target} homeKey={homeKey} anchored={anchored} />
            <HudOffset hud={false} />
            {(!ws || ws.layers.milkyway) && <MilkyWay />}
            {ws && <InstrumentLayer ins={ws.instruments} />}
            {ws && <MeasureLine a={pinA} b={pinB} label={ws.measureLabel} showLine={ws.instruments.measureLine} />}
            {showGalaxies && <GalaxyField selectedId={selectedNode} onSelect={onNodeSelect} survey={survey} />}
            {showExo && exo && <ExoField hosts={exo.hosts} onSelect={onNodeSelect} />}
            {exoHost && <ExoSystem host={exoHost} selectedPlanet={selectedNode} onSelect={onNodeSelect} />}
            {showBeyond && starCatalog && <InterstellarStars stars={starCatalog.stars} skip={registryStarIds} selectedId={selectedNode} onSelect={onNodeSelect} />}
            {vectorsOn && <ConstellationLines target={target} nodes={shownNodes} />}
            <group>
              {shownNodes.map((vn) => (
                <SpaceNode key={vn.id} node={vn} onSelect={onNodeSelect} />
              ))}
            </group>
          </>
        )}
        {currentEpoch === 'ANCIENT' && (
          <AncientSky stars={skyStars} track={poleTrack} year={skyYear} selectedId={selectedNode} onSelect={onNodeSelect} />
        )}
        {earthEpoch && (
          <EarthScene mode={currentEpoch as 'HARDWARE' | 'VALIDATION'} data={earth} selectedQuake={selectedQuake}
            selectedHazard={selectedHazard} onSelectHazard={(id) => { setSelectedHazard(id); onSelectQuake(null) }} coreLayer={coreLayer}
            onSelectQuake={onSelectQuake} onSelect={onNodeSelect} catalog={catalog} shells={shells} selectedSat={selectedSat}
            onSelectSat={setSelectedSat} flyKey={flyKey} layers={ws?.layers} groupsOff={ws?.groupsOff} place={focusPlace && focusPlace.key !== placeClosed ? focusPlace : null} onClosePlace={() => { if (focusPlace) setPlaceClosed(focusPlace.key); setSelectedHazard(null); onSelectQuake(null); onClearEarth?.() }} selectedHeat={focusHeat ?? null} onSwarmStats={setSwarm} wide={wide} />
        )}
        {currentEpoch === 'PRIMORDIAL' && <PrimordialScene />}
      </Canvas>

      {!isCurrent && (
        <EpochHud epoch={currentEpoch} year={skyYear} onYear={onSkyYear} stars={skyStars} track={poleTrack}
          selectedId={selectedNode} earth={earth} selectedQuake={selectedQuake} onSelectQuake={(id) => { onSelectQuake(id); if (id) setSelectedHazard(null); else onClearEarth?.() }}
          selectedHazard={selectedHazard} onSelectHazard={(id) => { setSelectedHazard(id); if (!id) onClearEarth?.() }} coreLayer={coreLayer} onCoreLayer={onCoreLayer}
          catalog={catalog} shells={shells} onToggleShell={(s) => (ws ? ws.onShell(s) : setShells((prev) => ({ ...prev, [s]: !prev[s] })))}
          swarm={swarm} selectedSat={selectedSat} onClearSat={() => setSelectedSat(null)} wide={wide} onWide={() => setWide((w) => !w)} />
      )}

      {!ws && onEpoch && (
        <div className="scene-bar">
          <SceneSwitcher epoch={currentEpoch} onChange={onEpoch} />
          {onMap && <ControlChip icon={MAP_ICON} label="Milky Way map" onClick={onMap} className="scene-bar__tour" title="The Milky Way: where our catalogues sit in the galaxy" />}
          {onTour && <ControlChip icon="▶" label="Tour" onClick={onTour} className="scene-bar__tour" title="Guided tour: choose what you want to see and be flown there" />}
        </div>
      )}

      {isCurrent && !ws && (
        <div className="space-nav" role="toolbar" aria-label="Space view navigation">
          <ControlChip icon="⌂" label="Home" onClick={() => setHomeKey((k) => k + 1)} title="Home: back to the Sun and the planets" />
          <SpeedChip />
          <ControlChip icon="✥" label="Pan" pressed={navPan} onClick={() => setNavPan((p) => !p)} title="Pan: one finger / left mouse moves the view instead of turning it" />
          <ControlChip icon={anchored ? '⚓' : '🛰'} label={anchored ? 'Anchored' : 'Free'} pressed={!anchored} onClick={() => setAnchored((a) => !a)}
            title={anchored ? 'Anchored: the view orbits and follows what you select. Tap to fly freely (zoom toward any point, no pivot).' : 'Free flight: zoom toward wherever you point, nothing follows. Tap to anchor again.'} />
          <ControlChip icon="❂" label="Galaxies" pressed={showGalaxies} onClick={() => setShowGalaxies((g) => !g)}
            title="Galaxies: well-known ones, plus about 3,300 more from the OpenNGC survey, in their true directions (rings: 1 million / 100 million / 10 billion light-years)" />
          <ControlChip icon="✧" label={`Exoplanets${showExo && !exo ? '…' : ''}`} pressed={showExo} onClick={() => setShowExo((e) => !e)}
            title="Exoplanets: every star known to have planets (about 4,800 stars, 6,400 planets), in its true direction. Tap one to open its system." />
          <ControlChip icon="✦" label={`Stars${starCatalog ? '' : '…'}`} pressed={showBeyond} onClick={() => setShowBeyond((b) => !b)}
            title="Stars: real stars around the Sun, true direction, distance compressed (rings: 10 / 100 / 1000 light-years)" />
        </div>
      )}

      {isCurrent && !ws && !tourActive && selectedNode && target && <NodeDetails node={target} raw={raw} onClose={() => onNodeSelect(null)} point={inspect?.point ?? null} sizeArcmin={inspect?.sizeArcmin} vmag={inspect?.vmag} />}

      {isCurrent && !ws && !tourActive && selectedNode && !target && dbNodes.length > 0 && (
        <div className="node-info-panel" role="alert">
          <div className="node-info-panel__header">
            <span>{selectedNode}</span>
            <span className="node-info-panel__badge node-info-panel__badge--err">● UNKNOWN NODE</span>
          </div>
          <div className="node-info-panel__desc">Node signature is not in the universal registry database.</div>
          <div className="node-info-panel__footer">
            <button className="node-info-panel__close-btn" onClick={() => onNodeSelect(null)}>✕ Dismiss</button>
          </div>
        </div>
      )}

      {isCurrent && !ws && !tourActive && !selectedNode && !hideHelp && (
        <div className="node-info-panel node-info-panel--instructions" style={helpDrag.style}>
          <div className="node-info-panel__header" {...helpDrag.grip} title="Drag to move (double-tap to reset)">
            <span>Observatory Registry</span>
            <button className="icon-btn icon-btn--sm" onClick={dismissHelp} aria-label="Hide help">✕</button>
          </div>
          <div className="node-info-panel__instructions-body">
            <p>Tap any star, planet or satellite to inspect it. Drag to orbit, pinch or scroll to zoom.</p>
            <div className="node-info-panel__shortcuts">
              <div><strong>Try typing (no slash needed):</strong></div>
              <div>• <code>find earth</code> — locate a node</div>
              <div>• <code>ancient 2560 bce</code> — the sky then</div>
              <div>• <code>epoch earth</code> — the planet, its quakes and layers</div>
            </div>
          </div>
        </div>
      )}

      {overlay}

      <div className="canvas-overlay" aria-hidden="true" hidden={tourActive}>
        <div className="canvas-overlay__item">
          <span className="canvas-overlay__label">{isCurrent ? 'NODES' : currentEpoch === 'ANCIENT' ? 'STARS' : earthEpoch ? 'QUAKES' : 'PARTICLES'}</span>
          <span>{isCurrent ? visualNodes.length : currentEpoch === 'ANCIENT' ? skyStars.length : earthEpoch ? earth.quakes.length : '2,600'}</span>
        </div>
        <div className="canvas-overlay__item">
          <span className="canvas-overlay__label">EPOCH</span>
          <span className="canvas-overlay__value--green">{epochLabel(currentEpoch)}</span>
        </div>
        <div className="canvas-overlay__item">
          <span className="canvas-overlay__label">MODE</span>
          <span className="canvas-overlay__value--dim">{target ? 'TRACK' : 'OBSERVE'}</span>
        </div>
      </div>
    </div>
  )
}
