/**
 * Epoch scenes for the Deep Space viewport. Each epoch of the Temporal Position shows what that epoch is about:
 *   PRIMORDIAL  the universe's boot log — an expanding, cooling shell (reference constants, labelled as such)
 *   ANCIENT     the fixed J2000 sky with the celestial pole wandering past Thuban, Vega, Polaris (real IAU 2006 precession)
 *   HARDWARE    Earth as a machine — live quakes plotted at depth inside a translucent globe, core shells to scale
 *   VALIDATION  Earth with the ground station, its ISS visibility footprint and the next predicted radio passes
 * (CURRENT, the solar system, lives in EntityLifecycle.) Data comes from the same endpoints as the other panels.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Html, Line } from '@react-three/drei'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import type { Hazard, SeismicEvent, Thermal, WeatherStation } from '../types'
import { tempColor } from '../lib/home'
import { sceneShift } from '../lib/layout'
import { EarthSurface, MilkyWay, PrimordialFx } from './skyfx'
import { ASTERISMS } from '../lib/stars'
import { SHELL_COLOR, type CatalogSat, type OrbitalCatalog, type Shell } from '../lib/orbit'
import {
  ANOMALY_COLOR, HAZARD_COLOR, EARTH_R, EARTH_RADIUS_KM, DEPTH_EXAGGERATION, MIN_ELEVATION_DEG, eventColor, destination, footprintRadius, formatYear, latLonToVec, nearestStar, poleAt, rad,
  raDecToVec, starScenePosition, interstellarRadius, type EarthData, type PolePoint, type SceneStar,
} from '../lib/sky'
import type { CatalogStar } from '../lib/stars'
import type { CoreLayer } from '../lib/core'
import { apiJson } from '../config'
import { usePolling } from '../hooks/usePolling'

// ─── Camera / controls helpers ───────────────────────────────────────────────

function CameraPreset({ position, target = [0, 0, 0] }: { position: [number, number, number]; target?: [number, number, number] }) {
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as unknown as OrbitControlsImpl | null
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height))
  const [px, py, pz] = position
  const [tx, ty, tz] = target
  // Narrow panels (phones, the side-by-side desktop grid) have a small horizontal FOV: back the camera off to keep the subject in frame.
  const k = Math.min(2, Math.max(1, 0.95 / aspect))
  useEffect(() => {
    camera.position.set(tx + (px - tx) * k, ty + (py - ty) * k, tz + (pz - tz) * k)
    if (controls) {
      controls.target.set(tx, ty, tz)
      controls.update()
    }
  }, [camera, controls, px, py, pz, tx, ty, tz, k])
  return null
}

/**
 * Keep the scene centred in the part of the panel that is actually free: it measures the info card (top-left, or stacked on top on a
 * narrow panel) and, on a phone, the open bottom sheet, and glides the view to the middle of what is left. When the card is closed
 * or no sheet is open, the scene returns to the true centre.
 */
export function HudOffset({ hud = true }: { hud?: boolean }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const gl = useThree((s) => s.gl)
  const cur = useRef({ x: 0, y: 0 })
  useFrame(({ size }) => {
    const W = size.width, H = size.height
    if (!W || !H) return
    const box = gl.domElement.getBoundingClientRect()
    const card = hud ? gl.domElement.parentElement?.querySelector('.epoch-hud') : null
    const cr = card?.getBoundingClientRect()
    const sheet = document.querySelector('[data-sheet][data-open="true"]')
    const { x: tx, y: ty } = sceneShift(W, H, box.left, box.top, {
      card: cr ? { right: cr.right, bottom: cr.bottom, width: cr.width } : null, sheetTop: sheet ? sheet.getBoundingClientRect().top : null })
    cur.current.x += (tx - cur.current.x) * 0.2
    cur.current.y += (ty - cur.current.y) * 0.2
    if (Math.abs(cur.current.x) < 0.3 && Math.abs(cur.current.y) < 0.3 && Math.abs(tx) < 0.3 && Math.abs(ty) < 0.3) { camera.clearViewOffset(); cur.current = { x: 0, y: 0 }; return }
    camera.setViewOffset(W, H, -cur.current.x, -cur.current.y, W, H)
  })
  useEffect(() => () => camera.clearViewOffset(), [camera])
  return null
}

function AutoRotate({ speed = 0.35 }: { speed?: number }) {
  useFrame((state) => {
    const c = state.controls as unknown as OrbitControlsImpl | null
    if (c) { c.autoRotate = true; c.autoRotateSpeed = speed }
  })
  return null
}

// ─── Stars as the data shows them: round, soft, sized by real brightness, coloured by the catalogue ───

const STAR_VERT = `
attribute float aSize;
attribute vec3 aColor;
varying vec3 vColor;
varying float vSize;
uniform float uDpr;
void main() {
  vColor = aColor;
  vSize = aSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uDpr;
}`
const STAR_FRAG = `
varying vec3 vColor;
varying float vSize;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p) * 2.0;
  float core = pow(smoothstep(1.0, 0.0, d), 2.4);
  float halo = exp(-d * d * 3.5) * 0.45;
  float spike = vSize > 9.0 ? (exp(-abs(p.x) * 46.0) + exp(-abs(p.y) * 46.0)) * 0.32 * smoothstep(0.5, 0.0, d) : 0.0;
  float a = clamp(core + halo + spike, 0.0, 1.0);
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor * (0.65 + 0.7 * core) + vec3(core * 0.45), a);
}`

/** Screen size in CSS px for a star of apparent magnitude `vmag`: Sirius ≈ 17 px, a 5th-magnitude star ≈ 3 px. */
function starPx(vmag: number): number {
  return Math.min(20, Math.max(2.6, 3 + (5.2 - vmag) * 2.1))
}

/** One draw call for any number of stars. Pick events report the index into the arrays it was built from. */
export function StarPoints({ positions, colors, sizes, onPick }: { positions: Float32Array; colors: Float32Array; sizes: Float32Array; onPick?: (index: number) => void }) {
  const dpr = useThree((s) => s.viewport.dpr)
  const uniforms = useMemo(() => ({ uDpr: { value: dpr } }), [dpr])
  return (
    <points frustumCulled={false} onClick={onPick ? (e) => { e.stopPropagation(); if (e.index != null) onPick(e.index) } : undefined}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-aColor" args={[colors, 3]} />
        <bufferAttribute attach="attributes-aSize" args={[sizes, 1]} />
      </bufferGeometry>
      <shaderMaterial vertexShader={STAR_VERT} fragmentShader={STAR_FRAG} uniforms={uniforms} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  )
}

// ─── Ancient: the J2000 sky and the wandering pole ───────────────────────────

const SKY_R = 12

export function AncientSky({ stars, track, year, selectedId, onSelect }: {
  stars: SceneStar[]; track: PolePoint[] | null; year: number; selectedId: string | null; onSelect: (id: string) => void
}) {
  const markerRef = useRef<THREE.Group>(null)
  const lineRef = useRef<THREE.BufferAttribute>(null)
  const target = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  const trackPoints = useMemo(() => (track ?? []).map((p) => raDecToVec(p.ra, p.dec, SKY_R)), [track])
  const ticks = useMemo(() => (track ?? []).filter((p) => p.year % 2000 === 0), [track])
  const equator = useMemo(() => Array.from({ length: 97 }, (_, i) => raDecToVec(i * 3.75, 0, SKY_R)), [])
  const lineArr = useMemo(() => new Float32Array(6), [])
  const starVecs = useMemo(() => new Map(stars.map((s) => [s.id, raDecToVec(s.ra, s.dec, SKY_R)])), [stars])
  const nearest = useMemo(() => (track ? nearestStar(stars, poleAt(track, year)) : null), [track, stars, year])
  const registryStars = useMemo(() => stars.filter((s) => !s.catalog), [stars])
  // Catalogue stars: one draw call, round dots sized by magnitude and coloured as the catalogue says.
  const cloud = useMemo(() => {
    const list = stars.filter((s) => s.catalog)
    const positions = new Float32Array(list.length * 3), colors = new Float32Array(list.length * 3), sizes = new Float32Array(list.length)
    const c = new THREE.Color()
    list.forEach((s, i) => {
      raDecToVec(s.ra, s.dec, SKY_R).toArray(positions, i * 3)
      c.set(s.color).toArray(colors, i * 3)
      sizes[i] = starPx(s.vmag ?? 5)
    })
    return { list, positions, colors, sizes }
  }, [stars])
  // Only named stars are labelled (and only the bright ones), plus whatever is selected or is the pole star.
  const labelled = useMemo(() => stars.filter((s) => s.catalog && ((s.proper && (s.vmag ?? 9) < 2.2) || s.id === selectedId || s.id === nearest?.star.id)), [stars, selectedId, nearest])
  const asterismPoints = useMemo(() => {
    const out: THREE.Vector3[] = []
    for (const a of ASTERISMS) for (const [p, q] of a.lines) {
      const sp = starVecs.get(p), sq = starVecs.get(q)
      if (sp && sq) out.push(sp, sq)
    }
    return out
  }, [starVecs])

  useFrame(() => {
    if (!track || !markerRef.current) return
    poleAt(track, year, target).multiplyScalar(SKY_R)
    markerRef.current.position.lerp(target, 0.18)
    const near = nearest && starVecs.get(nearest.star.id)
    if (near && lineRef.current) {
      const p = markerRef.current.position
      lineArr.set([p.x, p.y, p.z, near.x, near.y, near.z])
      lineRef.current.array.set(lineArr)
      lineRef.current.needsUpdate = true
    }
  })

  return (
    <group>
      <CameraPreset position={[0, 8, 22]} />
      <HudOffset />
      <AutoRotate speed={0.25} />
      <MilkyWay gain={0.9} />
      <mesh>
        <sphereGeometry args={[SKY_R, 36, 18]} />
        <meshBasicMaterial color="#1a2a4a" wireframe transparent opacity={0.1} />
      </mesh>
      <Line points={equator} color="#2a3a5a" lineWidth={1} transparent opacity={0.5} />
      {trackPoints.length > 1 && <Line points={trackPoints} color="#3a8fd1" lineWidth={1.5} transparent opacity={0.8} />}
      {ticks.map((p) => (
        <group key={p.year} position={raDecToVec(p.ra, p.dec, SKY_R)}>
          <mesh><sphereGeometry args={[0.06, 8, 8]} /><meshBasicMaterial color="#3a8fd1" /></mesh>
          <Html zIndexRange={[4, 0]} center distanceFactor={22} style={{ pointerEvents: 'none' }}>
            <div className="sky-tick">{formatYear(p.year)}</div>
          </Html>
        </group>
      ))}

      {/* where the pole points today (J2000) */}
      <group position={[0, SKY_R, 0]}>
        <mesh><ringGeometry args={[0.22, 0.28, 24]} /><meshBasicMaterial color="#ffffff" side={THREE.DoubleSide} transparent opacity={0.6} /></mesh>
      </group>

      {/* the pole in the selected year */}
      <group ref={markerRef} position={[0, SKY_R, 0]}>
        <mesh><sphereGeometry args={[0.16, 16, 16]} /><meshBasicMaterial color="#00d26a" /></mesh>
        <mesh><sphereGeometry args={[0.4, 16, 16]} /><meshBasicMaterial color="#00d26a" transparent opacity={0.12} depthWrite={false} /></mesh>
        <Html zIndexRange={[4, 0]} position={[0, 0.55, 0]} center distanceFactor={22} style={{ pointerEvents: 'none' }}>
          <div className="sky-pole-label">Pole · {formatYear(year)}</div>
        </Html>
      </group>
      {nearest && (
        <line>
          <bufferGeometry>
            <bufferAttribute ref={lineRef} attach="attributes-position" args={[lineArr, 3]} />
          </bufferGeometry>
          <lineBasicMaterial color="#00d26a" transparent opacity={0.6} />
        </line>
      )}

      {/* registry stars: individual, always labelled */}
      {registryStars.map((s) => {
        const v = starVecs.get(s.id)!
        const isPole = nearest?.star.id === s.id
        return (
          <group key={s.id} position={v}>
            <mesh onClick={(e) => { e.stopPropagation(); onSelect(s.id) }}>
              <sphereGeometry args={[Math.max(s.size * 2.4, 0.4), 12, 12]} />
              <meshBasicMaterial visible={false} />
            </mesh>
            <mesh>
              <sphereGeometry args={[s.size, 24, 24]} />
              <meshBasicMaterial color={s.color} toneMapped={false} />
            </mesh>
            {(selectedId === s.id || isPole) && (
              <mesh><ringGeometry args={[s.size * 2.2, s.size * 2.6, 32]} /><meshBasicMaterial color={isPole ? '#00d26a' : '#ffffff'} side={THREE.DoubleSide} transparent opacity={0.8} /></mesh>
            )}
            <Html zIndexRange={[4, 0]} position={[0, s.size + 0.35, 0]} center distanceFactor={22} style={{ pointerEvents: 'none' }}>
              <div className={`sky-star ${isPole ? 'sky-star--pole' : ''}`} style={{ color: s.color }}>{s.name}</div>
            </Html>
          </group>
        )
      })}

      {/* catalogue stars: one draw call, whatever the star count */}
      {cloud.list.length > 0 && <StarPoints positions={cloud.positions} colors={cloud.colors} sizes={cloud.sizes} onPick={(i) => onSelect(cloud.list[i].id)} />}
      {asterismPoints.length > 0 && <Line points={asterismPoints} segments color="#4a6a9a" lineWidth={1} transparent opacity={0.55} />}
      {labelled.map((s) => {
        const isPole = nearest?.star.id === s.id
        return (
          <group key={s.id} position={starVecs.get(s.id)!}>
            {(selectedId === s.id || isPole) && (
              <mesh><ringGeometry args={[s.size * 1.6, s.size * 2, 32]} /><meshBasicMaterial color={isPole ? '#00d26a' : '#ffffff'} side={THREE.DoubleSide} transparent opacity={0.8} /></mesh>
            )}
            <Html zIndexRange={[4, 0]} position={[0, s.size + 0.3, 0]} center distanceFactor={22} style={{ pointerEvents: 'none' }}>
              <div className={`sky-star ${isPole ? 'sky-star--pole' : ''}`} style={{ color: s.color, opacity: isPole || selectedId === s.id ? 1 : 0.8 }}>{s.name}</div>
            </Html>
          </group>
        )
      })}
    </group>
  )
}

// ─── Beyond the planets: the real nearby stars around the Sun (Space view) ───

const RING_LY = [10, 100, 1000]

/**
 * The star catalogue in 3-D around the Sun: each star in its true direction (ecliptic frame, like the planets) at a
 * log-compressed distance, so Alpha Centauri sits just past Neptune and 500-light-year stars far out. Three Points
 * layers by brightness; named bright stars are labelled; rings mark 10 / 100 / 1000 light-years.
 */
export function InterstellarStars({ stars, skip, selectedId, onSelect }: {
  stars: readonly CatalogStar[]; skip: ReadonlySet<string>; selectedId: string | null; onSelect: (id: string) => void
}) {
  const cloud = useMemo(() => {
    const list = stars.filter((s) => !skip.has(s.id))
    const positions = new Float32Array(list.length * 3), colors = new Float32Array(list.length * 3), sizes = new Float32Array(list.length)
    const c = new THREE.Color(), v = new THREE.Vector3()
    list.forEach((s, i) => {
      starScenePosition(s.ra, s.dec, s.dist, v).toArray(positions, i * 3)
      c.set(s.color).toArray(colors, i * 3)
      sizes[i] = starPx(s.vmag)
    })
    return { list, positions, colors, sizes }
  }, [stars, skip])
  const labelled = useMemo(() => stars.filter((s) => !skip.has(s.id) && ((s.proper && s.vmag < 1.8) || s.id === selectedId)), [stars, skip, selectedId])
  const rings = useMemo(() => RING_LY.map((ly) => ({
    ly, r: interstellarRadius(ly),
    points: Array.from({ length: 97 }, (_, i) => new THREE.Vector3(Math.cos((i / 96) * 2 * Math.PI), 0, Math.sin((i / 96) * 2 * Math.PI)).multiplyScalar(interstellarRadius(ly))),
  })), [])

  return (
    <group>
      {rings.map((r) => (
        <group key={r.ly}>
          <Line points={r.points} color="#2a4a6a" lineWidth={1} transparent opacity={0.45} />
          <Html position={[r.r, 0, 0]} zIndexRange={[4, 0]} center style={{ pointerEvents: 'none' }}>
            <div className="sky-tick">{r.ly.toLocaleString()} light-years</div>
          </Html>
        </group>
      ))}
      {cloud.list.length > 0 && <StarPoints positions={cloud.positions} colors={cloud.colors} sizes={cloud.sizes} onPick={(i) => onSelect(cloud.list[i].id)} />}
      {labelled.map((s) => (
        <group key={s.id} position={starScenePosition(s.ra, s.dec, s.dist)}>
          <Html zIndexRange={[4, 0]} position={[0, 0.5, 0]} center style={{ pointerEvents: 'none' }}>
            <div className="sky-star" style={{ color: s.color, opacity: s.id === selectedId ? 1 : 0.8 }}>{s.name}</div>
          </Html>
        </group>
      ))}
    </group>
  )
}

// ─── Earth: HARDWARE (quakes at depth) and VALIDATION (ground station + passes) ─────

function Quakes({ quakes, selectedId, onSelect }: { quakes: SeismicEvent[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const color = useMemo(() => new THREE.Color(), [])
  useEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    quakes.forEach((q, i) => {
      const depth = Math.max(0, q.depth_km ?? 0)
      const r = EARTH_R * (1 - Math.min(0.9, (depth / EARTH_RADIUS_KM) * DEPTH_EXAGGERATION))
      latLonToVec(q.latitude!, q.longitude!, r, dummy.position)
      dummy.scale.setScalar((0.022 + 0.014 * Math.max(0, q.magnitude ?? 1)) * (q.anomaly ? 1.8 : 1) * (q.id === selectedId ? 1.8 : 1))
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      mesh.setColorAt(i, color.set(q.id === selectedId ? '#ffffff' : eventColor(q)))
    })
    mesh.count = quakes.length
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [quakes, selectedId, dummy, color])
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, 300]}
      onClick={(e) => { e.stopPropagation(); if (e.instanceId != null && quakes[e.instanceId]) onSelect(quakes[e.instanceId].id) }}
    >
      <sphereGeometry args={[1, 10, 10]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  )
}

/** Expanding rings on the surface above recent epicentres: fresh quakes ripple, new arrivals flash, anomalies pulse magenta. */
const PULSE_MAX = 90
const FRESH_MS = 90 * 60_000
const ARRIVAL_MS = 12_000

function hash01(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return ((h >>> 0) % 1000) / 1000
}

function QuakePulses({ quakes }: { quakes: SeismicEvent[] }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const seen = useRef<Set<string> | null>(null)
  const arrivals = useRef(new Map<string, number>())
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const tint = useMemo(() => new THREE.Color(), [])
  const normal = useMemo(() => new THREE.Vector3(), [])
  const pulsing = useRef<SeismicEvent[]>([])

  useEffect(() => {
    // Re-pick which events still pulse (young or anomalous) now and every 30 s as they age out.
    const pick = () => {
      pulsing.current = quakes
        .filter((q) => Date.now() - Date.parse(q.time) < FRESH_MS || q.anomaly)
        .sort((x, y) => (y.magnitude ?? 0) - (x.magnitude ?? 0)).slice(0, PULSE_MAX)
    }
    pick()
    const t = window.setInterval(pick, 30_000)
    return () => window.clearInterval(t)
  }, [quakes])

  useEffect(() => {
    // the first batch is "already known"; later batches are new arrivals and get a bright flash
    if (seen.current === null) { seen.current = new Set(quakes.map((q) => q.id)); return }
    const now = performance.now()
    for (const q of quakes) {
      if (!seen.current.has(q.id)) { seen.current.add(q.id); arrivals.current.set(q.id, now) }
    }
  }, [quakes])

  useFrame((state) => {
    const mesh = ref.current
    if (!mesh) return
    const t = state.clock.elapsedTime, nowMs = performance.now()
    const list = pulsing.current
    list.forEach((q, i) => {
      const arrivedAt = arrivals.current.get(q.id)
      const flash = arrivedAt !== undefined && nowMs - arrivedAt < ARRIVAL_MS
      const age = (Date.now() - Date.parse(q.time)) / 60_000
      const period = flash ? 1.2 : q.anomaly ? 1.6 : age < 10 ? 2.2 : 4.5
      const phase = ((t / period) + hash01(q.id)) % 1
      const mag = Math.max(0.5, q.magnitude ?? 1)
      const base = 0.05 + 0.035 * mag
      const radius = base * (0.4 + (flash ? 5 : q.anomaly ? 4 : 3) * phase)
      latLonToVec(q.latitude!, q.longitude!, EARTH_R * 1.006, dummy.position)
      normal.copy(dummy.position).multiplyScalar(2)
      dummy.lookAt(normal)
      dummy.scale.setScalar(radius)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      const fade = (1 - phase) * (flash ? 1 : age < 10 || q.anomaly ? 0.85 : 0.45)
      tint.set(q.anomaly ? ANOMALY_COLOR : flash ? '#ffffff' : eventColor(q)).multiplyScalar(fade)
      mesh.setColorAt(i, tint)
    })
    mesh.count = list.length
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  })

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, PULSE_MAX]} frustumCulled={false}>
      <ringGeometry args={[0.82, 1, 40]} />
      <meshBasicMaterial transparent depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} toneMapped={false} />
    </instancedMesh>
  )
}

// ─── The orbital shell: ~1,500 real satellites, propagated here with SGP4 ──────────────────────────────────

type SatLib = typeof import('satellite.js')
const SHELLS: Shell[] = ['LEO', 'MEO', 'GEO', 'HEO']
const SHELL_PX: Record<Shell, number> = { LEO: 2.6, MEO: 4, GEO: 4, HEO: 4.5 }
const KM_TO_SCENE = EARTH_R / EARTH_RADIUS_KM
const SLICES = 20 // each satellite is re-propagated every ~20 frames; at 7.5 km/s that is invisible, and it keeps a frame under ~1.5 ms

export interface SwarmStats { total: number; visible: number }
/** satellite.js reports a failed propagation as `position: false`. */
function eciOf(pv: { position: unknown } | null | undefined): { x: number; y: number; z: number } | null {
  const p = pv?.position
  return p && typeof p === 'object' ? (p as { x: number; y: number; z: number }) : null
}

interface SatRecord { sat: CatalogSat; rec: ReturnType<SatLib['twoline2satrec']> }

export function OrbitalSwarm({ catalog, station, shells, selectedNorad, onSelect, onStats, flyKey = 0 }: {
  catalog: OrbitalCatalog | null; station: { lat: number; lon: number; alt_m: number } | null; shells: Record<Shell, boolean>
  selectedNorad: number | null; onSelect: (norad: number) => void; onStats: (s: SwarmStats) => void
  /** Bumped to fly the camera to the selected satellite (and keep it centred while it moves). */
  flyKey?: number
}) {
  const [lib, setLib] = useState<SatLib | null>(null)
  const refs = useRef<Partial<Record<Shell, THREE.Points | null>>>({})
  const cursor = useRef<Record<Shell, number>>({ LEO: 0, MEO: 0, GEO: 0, HEO: 0 })
  const visible = useRef<Record<Shell, Uint8Array>>({ LEO: new Uint8Array(0), MEO: new Uint8Array(0), GEO: new Uint8Array(0), HEO: new Uint8Array(0) })
  const frame = useRef(0)
  const markerRef = useRef<THREE.Group>(null)
  const camera = useThree((s) => s.camera)
  const fly = useRef<{ phase: 'idle' | 'fly' | 'follow'; norad: number | null }>({ phase: 'idle', norad: null })
  const flyDest = useMemo(() => new THREE.Vector3(), [])
  const flyPrev = useMemo(() => new THREE.Vector3(), [])
  useEffect(() => { if (flyKey) fly.current = { phase: 'fly', norad: selectedNorad } }, [flyKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const [orbitPath, setOrbitPath] = useState<THREE.Vector3[]>([])

  useEffect(() => {
    let on = true
    void import('satellite.js').then((m) => { if (on) setLib(m) }) // loaded only when this scene is first shown
    return () => { on = false }
  }, [])

  const byShell = useMemo(() => {
    const out: Record<Shell, SatRecord[]> = { LEO: [], MEO: [], GEO: [], HEO: [] }
    if (lib && catalog?.ready) for (const sat of catalog.sats) out[sat.shell].push({ sat, rec: lib.twoline2satrec(sat.line1, sat.line2) })
    return out
  }, [lib, catalog])
  const buffers = useMemo(
    () => Object.fromEntries(SHELLS.map((s) => [s, new Float32Array(byShell[s].length * 3).fill(1e5)])) as Record<Shell, Float32Array>,
    [byShell],
  )
  const selected = useMemo(() => (selectedNorad == null ? null : SHELLS.flatMap((s) => byShell[s]).find((r) => r.sat.norad === selectedNorad) ?? null), [byShell, selectedNorad])

  // one orbit's worth of the selected satellite, drawn in the inertial frame as it is oriented right now
  useEffect(() => {
    // Derived from an external system (SGP4 + the wall clock), so it is computed in an effect rather than during render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!lib || !selected) { setOrbitPath([]); return }
    const t0 = Date.now(), gmst = lib.gstime(new Date(t0))
    const pts: THREE.Vector3[] = []
    for (let i = 0; i <= 120; i++) {
      const eci = eciOf(lib.propagate(selected.rec, new Date(t0 + (i / 120) * selected.sat.periodMin * 60_000)))
      if (!eci) continue
      const e = lib.eciToEcf(eci, gmst)
      pts.push(new THREE.Vector3(e.y * KM_TO_SCENE, e.z * KM_TO_SCENE, e.x * KM_TO_SCENE))
    }
    setOrbitPath(pts)
  }, [lib, selected])

  useFrame((state) => {
    if (!lib) return
    const date = new Date(), gmst = lib.gstime(date)
    const obs = station ? { longitude: rad(station.lon), latitude: rad(station.lat), height: station.alt_m / 1000 } : null
    for (const shell of SHELLS) {
      const pts = refs.current[shell], list = byShell[shell]
      if (!pts || !list.length) continue
      const arr = pts.geometry.attributes.position.array as Float32Array
      if (visible.current[shell].length !== list.length) visible.current[shell] = new Uint8Array(list.length)
      const flags = visible.current[shell]
      const chunk = Math.ceil(list.length / SLICES)
      let i = cursor.current[shell]
      for (let n = 0; n < chunk; n++, i = (i + 1) % list.length) {
        const eci = eciOf(lib.propagate(list[i].rec, date))
        if (!eci) { arr[i * 3 + 1] = 1e5; flags[i] = 0; continue }
        const e = lib.eciToEcf(eci, gmst)
        arr[i * 3] = e.y * KM_TO_SCENE; arr[i * 3 + 1] = e.z * KM_TO_SCENE; arr[i * 3 + 2] = e.x * KM_TO_SCENE
        flags[i] = obs && lib.ecfToLookAngles(obs as never, e as never).elevation > rad(MIN_ELEVATION_DEG) ? 1 : 0
      }
      cursor.current[shell] = i
      pts.geometry.attributes.position.needsUpdate = true
    }
    if (selected && markerRef.current) {
      const eci = eciOf(lib.propagate(selected.rec, date))
      if (eci) {
        const e = lib.eciToEcf(eci, gmst)
        markerRef.current.position.set(e.y * KM_TO_SCENE, e.z * KM_TO_SCENE, e.x * KM_TO_SCENE)
      }
    }
    const f = fly.current
    const controls = state.controls as unknown as OrbitControlsImpl | null
    if (f.phase !== 'idle' && controls) {
      if (!selected || selected.sat.norad !== f.norad) {
        // cleared (or another satellite was tapped): hand the view back, pivoting on the Earth again
        f.phase = 'idle'
        controls.target.set(0, 0, 0)
        controls.update()
      } else if (markerRef.current) {
        const p = markerRef.current.position
        if (f.phase === 'fly') {
          // sit just outside the satellite on the line from the Earth's centre, so it is framed against the planet
          flyDest.copy(p).normalize().multiplyScalar(p.length() + Math.max(1.2, EARTH_R * 0.6))
          camera.position.lerp(flyDest, 0.07)
          controls.target.lerp(p, 0.12)
          if (camera.position.distanceTo(flyDest) < 0.05) { f.phase = 'follow'; flyPrev.copy(p) }
        } else {
          camera.position.add(p.clone().sub(flyPrev)) // ride along with it; rotation and zoom stay the user's
          controls.target.copy(p)
          flyPrev.copy(p)
        }
        controls.update()
      }
    }
    if (++frame.current % 45 === 0) {
      const all = SHELLS.filter((s) => shells[s])
      onStats({ total: all.reduce((a, s) => a + byShell[s].length, 0), visible: all.reduce((a, s) => a + visible.current[s].reduce((x, v) => x + v, 0), 0) })
    }
  })

  return (
    <group>
      {SHELLS.map((shell) => byShell[shell].length > 0 && (
        <points
          key={shell} visible={shells[shell]} frustumCulled={false}
          ref={(p) => { refs.current[shell] = p as unknown as THREE.Points | null }}
          onClick={(e) => { e.stopPropagation(); const r = e.index != null ? byShell[shell][e.index] : null; if (r) onSelect(r.sat.norad) }}
        >
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[buffers[shell], 3]} />
          </bufferGeometry>
          <pointsMaterial color={SHELL_COLOR[shell]} size={SHELL_PX[shell]} sizeAttenuation={false} transparent opacity={0.9} toneMapped={false} depthWrite={false} />
        </points>
      ))}
      {orbitPath.length > 1 && <Line points={orbitPath} color="#ffffff" lineWidth={1.2} transparent opacity={0.7} />}
      {selected && (
        <group ref={markerRef}>
          <mesh><ringGeometry args={[0.1, 0.13, 24]} /><meshBasicMaterial color="#ffffff" side={THREE.DoubleSide} transparent opacity={0.9} depthTest={false} /></mesh>
          <Html zIndexRange={[4, 0]} position={[0, 0.25, 0]} center distanceFactor={12} style={{ pointerEvents: 'none' }}>
            <div className="sky-star" style={{ color: '#ffffff' }}>{selected.sat.name}</div>
          </Html>
        </group>
      )}
    </group>
  )
}

/** A place was pointed at: turn the camera to face it and plant a labelled pin (tap the label to dismiss). */
function PlacePin({ place, onClose }: { place: { name: string; lat: number; lon: number; key: number }; onClose?: () => void }) {
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as unknown as OrbitControlsImpl | null
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height))
  const k = Math.min(2, Math.max(1, 0.95 / aspect))
  useEffect(() => {
    camera.position.copy(latLonToVec(place.lat, place.lon, 1).multiplyScalar(7 * k))
    if (controls) { controls.target.set(0, 0, 0); controls.update() }
  }, [place.key]) // eslint-disable-line react-hooks/exhaustive-deps
  const base = useMemo(() => latLonToVec(place.lat, place.lon, EARTH_R * 1.0), [place.lat, place.lon])
  const head = useMemo(() => latLonToVec(place.lat, place.lon, EARTH_R * 1.14), [place.lat, place.lon])
  return (
    <group>
      <Line points={[base, head]} color="#00d26a" lineWidth={1.4} />
      <mesh position={head}><sphereGeometry args={[0.045, 12, 12]} /><meshBasicMaterial color="#ffffff" toneMapped={false} /></mesh>
      <Html position={head} center zIndexRange={[4, 0]} style={{ pointerEvents: 'auto', transform: 'translateY(-14px)' }}>
        <button type="button" className="sky-star" style={{ color: '#fff', background: 'rgba(0,0,0,0.45)', border: '1px solid #00d26a', borderRadius: 6, padding: '1px 6px', cursor: 'pointer' }}
          onClick={onClose} title="Dismiss the pin">{place.name} ✕</button>
      </Html>
    </group>
  )
}

/** New heat sources seen from space (NASA FIRMS): small orange dots on the surface, brighter and larger when strong. */
function HeatDots({ items }: { items: Thermal[] }) {
  const { positions, colors } = useMemo(() => {
    const positions = new Float32Array(items.length * 3), colors = new Float32Array(items.length * 3)
    const hot = new THREE.Color('#ff5a1f'), warm = new THREE.Color('#ffb347'), faint = new THREE.Color('#9a6a35')
    items.forEach((t, i) => {
      latLonToVec(t.latitude, t.longitude, EARTH_R * 1.008).toArray(positions, i * 3)
      ;(t.strong ? hot : (t.megawatts ?? 0) >= 20 ? warm : faint).toArray(colors, i * 3)
    })
    return { positions, colors }
  }, [items])
  if (!items.length) return null
  return (
    <points frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[colors, 3]} />
      </bufferGeometry>
      <pointsMaterial vertexColors size={6} sizeAttenuation={false} transparent opacity={0.95} toneMapped={false} depthWrite={false} />
    </points>
  )
}

const UP = new THREE.Vector3(0, 0, 1)

/** Surface weather at the ~43 stations: a dot per station coloured by temperature (cold blue to hot red); stations in an extreme get a ring and a label. */
function WeatherDots({ stations }: { stations: WeatherStation[] }) {
  const { positions, colors } = useMemo(() => {
    const positions = new Float32Array(stations.length * 3), colors = new Float32Array(stations.length * 3), c = new THREE.Color()
    stations.forEach((w, i) => {
      latLonToVec(w.lat, w.lon, EARTH_R * 1.012).toArray(positions, i * 3)
      c.set(tempColor(w.temp)).toArray(colors, i * 3)
    })
    return { positions, colors }
  }, [stations])
  const extreme = useMemo(() => stations.filter((w) => w.extremes.length), [stations])
  if (!stations.length) return null
  return (
    <group>
      <points frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[colors, 3]} />
        </bufferGeometry>
        <pointsMaterial vertexColors size={5} sizeAttenuation={false} transparent opacity={0.9} toneMapped={false} depthWrite={false} />
      </points>
      {extreme.map((w) => <WeatherExtreme key={w.id} w={w} />)}
    </group>
  )
}

function WeatherExtreme({ w }: { w: WeatherStation }) {
  const pos = useMemo(() => latLonToVec(w.lat, w.lon, EARTH_R * 1.014), [w.lat, w.lon])
  const quat = useMemo(() => new THREE.Quaternion().setFromUnitVectors(UP, pos.clone().normalize()), [pos])
  return (
    <group position={pos} quaternion={quat}>
      <mesh><ringGeometry args={[0.07, 0.09, 20]} /><meshBasicMaterial color="#ff3b3b" side={THREE.DoubleSide} transparent opacity={0.9} depthWrite={false} toneMapped={false} /></mesh>
      <Html zIndexRange={[4, 0]} position={[0, 0, 0.16]} center distanceFactor={9} style={{ pointerEvents: 'none' }}>
        <div className="sky-star" style={{ color: tempColor(w.temp) }}>{w.name}{w.temp != null ? ` ${w.temp.toFixed(0)}°C` : ''} · {w.extremes[0].kind}</div>
      </Html>
    </group>
  )
}

function Footprint({ lat, lon, radius, color }: { lat: number; lon: number; radius: number; color: string }) {
  const pts = useMemo(
    () => Array.from({ length: 73 }, (_, i) => { const [la, lo] = destination(lat, lon, rad(i * 5), radius); return latLonToVec(la, lo, EARTH_R * 1.004) }),
    [lat, lon, radius],
  )
  return <Line points={pts} color={color} lineWidth={1.5} transparent opacity={0.8} />
}

// ─── Inside the Earth: animate the selected layer (schematic motion; speeds exaggerated; only Kp is live) ───

const KM = EARTH_R / EARTH_RADIUS_KM
const R_INNER = 1220 * KM, R_OUTER = 3480 * KM
const rand = (seed: number) => { const x = Math.sin(seed * 12.9898) * 43758.5453; return x - Math.floor(x) }

/** Points whose positions are rewritten each frame through the geometry ref (the React compiler forbids mutating memoised arrays). */
function MovingPoints({ n, color, size, opacity = 0.9, step }: {
  n: number; color: string | ((i: number) => THREE.Color); size: number; opacity?: number
  step: (i: number, t: number, out: THREE.Vector3) => void
}) {
  const geo = useRef<THREE.BufferGeometry>(null)
  const colors = useMemo(() => {
    if (typeof color === 'string') return null
    const arr = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) color(i).toArray(arr, i * 3)
    return arr
  }, [n, color])
  const initial = useMemo(() => new Float32Array(n * 3), [n])
  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame((state) => {
    const attr = geo.current?.getAttribute('position') as THREE.BufferAttribute | undefined
    if (!attr) return
    const arr = attr.array as Float32Array
    for (let i = 0; i < n; i++) { step(i, state.clock.elapsedTime, v); arr[i * 3] = v.x; arr[i * 3 + 1] = v.y; arr[i * 3 + 2] = v.z }
    attr.needsUpdate = true
  })
  return (
    <points frustumCulled={false}>
      <bufferGeometry ref={geo}>
        <bufferAttribute attach="attributes-position" args={[initial, 3]} />
        {colors && <bufferAttribute attach="attributes-color" args={[colors, 3]} />}
      </bufferGeometry>
      <pointsMaterial size={size} sizeAttenuation vertexColors={!!colors} color={typeof color === 'string' ? color : '#fff'} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
    </points>
  )
}

/** Dipole field lines r = L·sin²θ at several azimuths (L in Earth radii). */
function fieldLines(Ls: number[], azimuths: number, to: number = Math.PI): THREE.Vector3[][] {
  const out: THREE.Vector3[][] = []
  for (const L of Ls) {
    const th0 = Math.asin(Math.sqrt(1 / L))
    for (let k = 0; k < azimuths; k++) {
      const phi = (k / azimuths) * Math.PI * 2
      const pts: THREE.Vector3[] = []
      for (let i = 0; i <= 40; i++) {
        const th = th0 + ((Math.min(to, Math.PI - th0) - th0) * i) / 40
        const r = L * Math.sin(th) ** 2 * EARTH_R
        pts.push(new THREE.Vector3(r * Math.sin(th) * Math.cos(phi), r * Math.cos(th), r * Math.sin(th) * Math.sin(phi)))
      }
      out.push(pts)
    }
  }
  return out
}

function InnerCoreMotion() {
  const g = useRef<THREE.Group>(null)
  useFrame((_, dt) => { if (g.current) g.current.rotation.y += dt * 0.9 })
  const lattice = useMemo(() => {
    const pts: number[] = []
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) for (let k = -3; k <= 3; k++) {
      const v = new THREE.Vector3(i, j, k).multiplyScalar(R_INNER / 3.4)
      if (v.length() < R_INNER * 0.96) pts.push(v.x, v.y, v.z)
    }
    return new Float32Array(pts)
  }, [])
  return (
    <group>
      <mesh><sphereGeometry args={[R_INNER, 32, 24]} /><meshBasicMaterial color="#ffd36a" transparent opacity={0.35} depthWrite={false} /></mesh>
      <group ref={g}>
        <points><bufferGeometry><bufferAttribute attach="attributes-position" args={[lattice, 3]} /></bufferGeometry>
          <pointsMaterial size={0.035} color="#fff2c4" toneMapped={false} /></points>
        <Line points={[new THREE.Vector3(0, 0, 0), new THREE.Vector3(R_INNER * 1.25, 0, 0)]} color="#ffffff" lineWidth={2} />
        <Html position={[R_INNER * 1.3, 0, 0]} center style={{ pointerEvents: 'none' }}><div className="sky-tick">inner core</div></Html>
      </group>
      <Line points={[new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, R_INNER * 1.25)]} color="#4aa3ff" lineWidth={1.5} transparent opacity={0.8} />
      <Html position={[0, 0, R_INNER * 1.3]} center style={{ pointerEvents: 'none' }}><div className="sky-tick">mantle (reference)</div></Html>
    </group>
  )
}

function OuterCoreMotion() {
  const N = 1400
  const cfg = useMemo(() => Array.from({ length: N }, (_, i) => {
    let s: number, z: number, tries = 0
    do {
      s = (0.18 + 0.8 * rand(i * 3 + 1)) * R_OUTER
      const zmax = Math.sqrt(Math.max(R_OUTER ** 2 - s ** 2, 0))
      z = (rand(i * 3 + 2) * 2 - 1) * zmax
      tries++
    } while (s * s + z * z < (R_INNER * 1.05) ** 2 && tries < 8)
    const column = Math.floor((s / R_OUTER) * 5)
    return { s, z0: z, phi0: rand(i * 3 + 3) * Math.PI * 2, dir: column % 2 ? 1 : -1, zmax: Math.sqrt(Math.max(R_OUTER ** 2 - s ** 2, 0.001)), speed: 0.35 + rand(i + 7) * 0.5 }
  }), [])
  const lines = useMemo(() => fieldLines([1.8, 2.6, 3.8], 8), [])
  return (
    <group>
      <MovingPoints n={N} color="#ffb347" size={0.03} step={(i, t, out) => {
        const c = cfg[i]
        const phi = c.phi0 + c.dir * (c.speed / (c.s / R_OUTER)) * t * 0.5
        // up/down along the spin axis, bouncing inside the shell (triangle wave)
        const u = ((c.z0 / c.zmax) * 0.5 + 0.5 + c.dir * c.speed * t * 0.12) % 2
        const z = (u <= 1 ? u : 2 - u) * 2 * c.zmax - c.zmax
        out.set(c.s * Math.cos(phi), z, c.s * Math.sin(phi))
      }} />
      {lines.map((pts, i) => <Line key={i} points={pts} color="#6cc7ff" lineWidth={1} transparent opacity={0.4} />)}
      <Html position={[R_OUTER * 0.9, R_OUTER * 0.35, 0]} center style={{ pointerEvents: 'none' }}><div className="sky-tick">liquid outer core</div></Html>
    </group>
  )
}

function MantleMotion() {
  const CELLS = 16, PER = 40, N = CELLS * PER
  const rc = (R_OUTER + EARTH_R * 0.97) / 2, a = (EARTH_R * 0.97 - R_OUTER) / 2
  const cells = useMemo(() => Array.from({ length: CELLS }, (_, k) => {
    const phi = rand(k * 2 + 1) * Math.PI * 2, th = Math.acos(1 - 2 * rand(k * 2 + 2))
    const u = new THREE.Vector3(Math.sin(th) * Math.cos(phi), Math.cos(th), Math.sin(th) * Math.sin(phi))
    const east = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), u).normalize()
    if (east.lengthSq() < 0.01) east.set(1, 0, 0)
    return { u, east, b: 0.3 + rand(k + 9) * 0.25, dir: k % 2 ? 1 : -1 }
  }), [])
  const colorFor = useMemo(() => (i: number) => {
    const ph = ((i % PER) / PER) * Math.PI * 2
    return new THREE.Color().lerpColors(new THREE.Color('#ff4a2a'), new THREE.Color('#3a7bff'), 0.5 + 0.5 * Math.sin(ph))
  }, [])
  return (
    <group>
      <MovingPoints n={N} color={colorFor} size={0.04} step={(i, t, out) => {
        const c = cells[Math.floor(i / PER)]
        const ph = ((i % PER) / PER) * Math.PI * 2 + c.dir * t * 0.35
        out.copy(c.u).multiplyScalar(rc + a * Math.sin(ph)).addScaledVector(c.east, c.b * Math.cos(ph))
      }} />
      <mesh><sphereGeometry args={[R_OUTER, 24, 18]} /><meshBasicMaterial color="#ff8a3a" transparent opacity={0.28} depthWrite={false} /></mesh>
      <Html position={[0, rc, 0]} center style={{ pointerEvents: 'none' }}><div className="sky-tick">mantle convection</div></Html>
    </group>
  )
}

function useKp(active: boolean): number | null {
  const [kp, setKp] = useState<number | null>(null)
  usePolling(async (signal) => {
    const d = await apiJson<{ events: { magnitude: number | null }[] }>('/api/telemetry/events?event_type=GEOMAGNETIC_KP&limit=1', { signal })
    setKp(d.events[0]?.magnitude ?? null)
  }, 300_000, active)
  return kp
}

function FieldMotion() {
  const kp = useKp(true)
  const k = kp ?? 2
  const lines = useMemo(() => fieldLines([2, 3, 4.5, 7], 10), [])
  const N = 700
  const wind = useMemo(() => Array.from({ length: N }, (_, i) => ({ y: (rand(i * 2 + 1) * 2 - 1) * 4.6, z: (rand(i * 2 + 2) * 2 - 1) * 4.6, off: rand(i + 5) * 40 })), [])
  const squeeze = 1 - Math.min(k, 9) * 0.045 // a stormier Sun presses the bubble in
  const aurora = useMemo(() => [1, -1].map((hemi) => {
    const lat = 67 - 2.2 * Math.min(k, 9)
    return Array.from({ length: 73 }, (_, i) => latLonToVec(hemi * lat, (i / 72) * 360 - 180, EARTH_R * 1.01))
  }), [k])
  return (
    <group>
      {lines.map((pts, i) => <Line key={i} points={pts.map((p) => p.clone().multiplyScalar(i % 10 < 10 ? 1 : 1))} color="#6cc7ff" lineWidth={1} transparent opacity={0.45} />)}
      <MovingPoints n={N} color="#ffe27a" size={0.045} opacity={0.8} step={(i, t, out) => {
        const w = wind[i]
        const x = 24 - ((w.off + t * 6) % 48)           // streams from the Sun side (+x) past Earth to the night side
        const r0 = Math.hypot(w.y, w.z)
        const bow = 4.2 * squeeze                        // how close the solar wind gets before it is turned aside
        const push = r0 < bow * 1.1 ? 1 + 1.6 * Math.exp(-((x * x) / (2 * 3.2 * 3.2))) * (1 - r0 / (bow * 1.1)) * 1.4 : 1
        out.set(x, w.y * push, w.z * push)
      }} />
      {aurora.map((pts, i) => <Line key={i} points={pts} color="#5dff9a" lineWidth={2.2} transparent opacity={0.85} />)}
      <Html position={[0, EARTH_R * 1.25, 0]} center style={{ pointerEvents: 'none' }}>
        <div className="sky-tick">{kp != null ? `live Kp ${kp.toFixed(1)}: aurora rings reach ${Math.round(67 - 2.2 * Math.min(k, 9))}° latitude` : 'aurora rings (Kp loading…)'}</div>
      </Html>
    </group>
  )
}

/** The animation for the selected layer ("crust" has none: its motion is the live quake dots). */
function CoreLayers({ layer }: { layer: CoreLayer | null }) {
  if (layer === 'inner') return <InnerCoreMotion />
  if (layer === 'outer') return <OuterCoreMotion />
  if (layer === 'mantle') return <MantleMotion />
  if (layer === 'field') return <FieldMotion />
  return null
}

// ─── Worldwide hazards (GDACS): cyclones spin, volcanoes stand up, everything is coloured by alert level ───


function HazardGlyph({ h, selected, onSelect }: { h: Hazard; selected: boolean; onSelect: (id: string) => void }) {
  const spin = useRef<THREE.Group>(null)
  const color = HAZARD_COLOR[h.alert]
  const pos = useMemo(() => latLonToVec(h.latitude, h.longitude, EARTH_R * 1.03), [h.latitude, h.longitude])
  const quat = useMemo(() => new THREE.Quaternion().setFromUnitVectors(UP, pos.clone().normalize()), [pos])
  const size = h.alert === 'red' ? 0.17 : h.alert === 'orange' ? 0.13 : 0.1
  useFrame((_, dt) => { if (spin.current && h.kind === 'tropical cyclone') spin.current.rotation.z -= dt * 1.6 })
  return (
    <group position={pos} quaternion={quat}>
      <mesh onClick={(e) => { e.stopPropagation(); onSelect(h.id) }}>
        <sphereGeometry args={[size * 1.8, 10, 10]} /><meshBasicMaterial visible={false} />
      </mesh>
      {h.kind === 'tropical cyclone' ? (
        <group ref={spin}>
          {[0, 1, 2].map((i) => (
            <mesh key={i}>
              <ringGeometry args={[size * 0.45, size, 14, 1, (i * 2 * Math.PI) / 3, Math.PI * 0.62]} />
              <meshBasicMaterial color={color} side={THREE.DoubleSide} transparent opacity={0.9} depthWrite={false} toneMapped={false} />
            </mesh>
          ))}
          <mesh><circleGeometry args={[size * 0.2, 10]} /><meshBasicMaterial color="#000" side={THREE.DoubleSide} /></mesh>
        </group>
      ) : h.kind === 'volcano' ? (
        <mesh position={[0, 0, size * 0.5]} rotation={[Math.PI / 2, 0, 0]}><coneGeometry args={[size * 0.6, size * 1.2, 8]} /><meshBasicMaterial color={color} toneMapped={false} /></mesh>
      ) : h.kind === 'tsunami' ? (
        <group>{[0.55, 0.85].map((f) => <mesh key={f}><ringGeometry args={[size * f, size * (f + 0.12), 20]} /><meshBasicMaterial color={color} side={THREE.DoubleSide} transparent opacity={0.85} depthWrite={false} toneMapped={false} /></mesh>)}</group>
      ) : h.kind === 'wildfire' ? (
        <mesh position={[0, 0, size * 0.4]}><tetrahedronGeometry args={[size * 0.7]} /><meshBasicMaterial color={color} toneMapped={false} /></mesh>
      ) : (
        <mesh position={[0, 0, size * 0.4]}><octahedronGeometry args={[size * 0.65]} /><meshBasicMaterial color={color} toneMapped={false} /></mesh>
      )}
      {selected && <mesh><ringGeometry args={[size * 1.5, size * 1.75, 24]} /><meshBasicMaterial color="#fff" side={THREE.DoubleSide} transparent opacity={0.85} depthWrite={false} /></mesh>}
      {(selected || h.alert === 'red') && (
        <Html zIndexRange={[4, 0]} position={[0, 0, size * 2.2]} center distanceFactor={9} style={{ pointerEvents: 'none' }}>
          <div className="sky-star" style={{ color }}>{h.name.replace(/^Tropical Cyclone /, '')}</div>
        </Html>
      )}
    </group>
  )
}

function Hazards({ hazards, selectedId, onSelect }: { hazards: Hazard[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const tracks = useMemo(() => hazards.filter((h) => h.track.length > 0).map((h) => ({
    id: h.id, color: HAZARD_COLOR[h.alert],
    points: [...h.track, [h.latitude, h.longitude] as [number, number]].map(([la, lo]) => latLonToVec(la, lo, EARTH_R * 1.025)),
  })), [hazards])
  return (
    <group>
      {tracks.map((t) => <Line key={t.id} points={t.points} color={t.color} lineWidth={1.4} transparent opacity={0.7} />)}
      {hazards.map((h) => <HazardGlyph key={h.id} h={h} selected={h.id === selectedId} onSelect={onSelect} />)}
    </group>
  )
}

/** Land outlines (Natural Earth 110m, public domain) as one line-segments draw call; the data is a lazy chunk. */
function Coastlines({ faint }: { faint: boolean }) {
  const [rings, setRings] = useState<readonly (readonly number[])[] | null>(null)
  useEffect(() => {
    let live = true
    import('../data/coast.json').then((m) => { if (live) setRings((m.default as unknown as { rings: number[][] }).rings) }).catch(() => {})
    return () => { live = false }
  }, [])
  const positions = useMemo(() => {
    if (!rings) return null
    const out: number[] = []
    const a = new THREE.Vector3(), b = new THREE.Vector3()
    for (const r of rings) {
      for (let i = 0; i + 3 < r.length; i += 2) {
        latLonToVec(r[i + 1], r[i], EARTH_R * 1.002, a)
        latLonToVec(r[i + 3], r[i + 2], EARTH_R * 1.002, b)
        out.push(a.x, a.y, a.z, b.x, b.y, b.z)
      }
    }
    return new Float32Array(out)
  }, [rings])
  if (!positions) return null
  return (
    <lineSegments>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[positions, 3]} /></bufferGeometry>
      <lineBasicMaterial color="#7fc4ff" transparent opacity={faint ? 0.45 : 0.8} depthWrite={false} />
    </lineSegments>
  )
}

export function EarthScene({ mode, data, selectedQuake, onSelectQuake, onSelect, catalog, shells, selectedSat, onSelectSat, onSwarmStats, wide, selectedHazard, onSelectHazard, coreLayer, flyKey, place, onClosePlace, layers, groupsOff, selectedHeat }: {
  /** A heat source picked on the Earth panel: only it is drawn until it is deselected. */
  selectedHeat?: string | null
  /** Workspace layer switches (all on when absent). */
  layers?: { quakes: boolean; hazards: boolean; heat: boolean; weather: boolean; spacecraft: boolean }
  /** Satellite catalogue groups hidden on the Validation globe. */
  groupsOff?: string[]
  place?: { name: string; lat: number; lon: number; key: number } | null; onClosePlace?: () => void
  mode: 'HARDWARE' | 'VALIDATION'; data: EarthData; selectedQuake: string | null
  selectedHazard: string | null; onSelectHazard: (id: string) => void
  coreLayer: CoreLayer | null
  onSelectQuake: (id: string) => void; onSelect: (id: string) => void
  catalog: OrbitalCatalog | null; shells: Record<Shell, boolean>; selectedSat: number | null
  onSelectSat: (norad: number) => void; onSwarmStats: (s: SwarmStats) => void; wide: boolean; flyKey?: number
}) {
  const issRef = useRef<THREE.Group>(null)
  const issTarget = useMemo(() => new THREE.Vector3(), [])
  const station = data.passes?.ground_station ?? null
  const validation = mode === 'VALIDATION'
  const inside = !validation && !!coreLayer && coreLayer !== 'crust' // a layer is being animated: fade the shell so it can be seen
  const issAlt = data.iss?.altKm ?? 420
  // A picked quake, hazard or heat source is shown alone; deselect and everything comes back.
  const only = <T,>(items: T[], pick: (x: T) => boolean, active: boolean): T[] => { if (!active) return items; const m = items.filter(pick); return m.length ? m : items }
  const quakes = useMemo(() => only(data.quakes, (q) => q.id === selectedQuake, !!selectedQuake), [data.quakes, selectedQuake])
  const hazards = useMemo(() => only(data.hazards, (h) => h.id === selectedHazard, !!selectedHazard), [data.hazards, selectedHazard])
  const heat = useMemo(() => only(data.thermal, (t) => t.id === selectedHeat, !!selectedHeat), [data.thermal, selectedHeat])
  const visibleCatalog = useMemo(() => (catalog && groupsOff?.length ? { ...catalog, sats: catalog.sats.filter((x) => !groupsOff.includes(x.group)) } : catalog), [catalog, groupsOff])
  const cam: [number, number, number] = useMemo(() => {
    const k = wide && validation ? 3.4 : 1
    if (validation && station) { const v = latLonToVec(station.lat, station.lon, 1).multiplyScalar(9.2 * k); return [v.x, v.y + 1.2 * k, v.z] }
    if (coreLayer === 'field') return [0, 5, 17]
    if (coreLayer && coreLayer !== 'crust') return [0, 1.4, 6.4] // closer, to watch what moves inside
    return [0, 2.4, 9.2]
  }, [validation, station, wide, coreLayer])

  useFrame(() => {
    if (!data.iss || !issRef.current) return
    latLonToVec(data.iss.lat, data.iss.lon, EARTH_R * (1 + data.iss.altKm / EARTH_RADIUS_KM) * 1.0, issTarget)
    issRef.current.position.lerp(issTarget, 0.12)
  })

  return (
    <group>
      <CameraPreset position={cam} />
      <HudOffset />
      {!validation && !place && <AutoRotate speed={0.4} />}
      {place && <PlacePin place={place} onClose={onClosePlace} />}
      <ambientLight intensity={0.5} />
      <directionalLight position={[6, 4, 6]} intensity={1.1} />

      {/* the globe */}
      <EarthSurface opacity={validation ? 0.96 : inside ? 0.1 : 0.62} depthWrite={validation} />
      <mesh>
        <sphereGeometry args={[EARTH_R * 1.003, 36, 18]} />
        <meshBasicMaterial color="#3a8fd1" wireframe transparent opacity={0.16} />
      </mesh>

      <Coastlines faint={!validation} />
      {(layers?.hazards ?? true) && <Hazards hazards={hazards} selectedId={selectedHazard} onSelect={onSelectHazard} />}
      {(layers?.heat ?? true) && <HeatDots items={heat} />}
      {(layers?.weather ?? true) && <WeatherDots stations={data.weather} />}

      {validation && (
        <OrbitalSwarm catalog={visibleCatalog} station={station} shells={shells} selectedNorad={selectedSat} onSelect={onSelectSat} onStats={onSwarmStats} flyKey={flyKey} />
      )}

      {!validation && (
        <>
          {/* core shells at their true proportions: outer core 3,480 km, inner core 1,220 km */}
          {(!coreLayer || coreLayer === 'crust') && (
            <>
              <mesh><sphereGeometry args={[EARTH_R * (3480 / EARTH_RADIUS_KM), 32, 24]} /><meshBasicMaterial color="#ff8a3a" transparent opacity={0.2} depthWrite={false} /></mesh>
              <mesh><sphereGeometry args={[EARTH_R * (1220 / EARTH_RADIUS_KM), 24, 18]} /><meshBasicMaterial color="#ffe08a" transparent opacity={0.55} /></mesh>
            </>
          )}
          <CoreLayers layer={coreLayer} />
          {(!coreLayer || coreLayer === 'crust') && (
            <>
              {(layers?.quakes ?? true) && <><Quakes quakes={quakes} selectedId={selectedQuake} onSelect={onSelectQuake} /><QuakePulses quakes={quakes} /></>}
            </>
          )}
        </>
      )}

      {/* ISS */}
      {data.iss && (layers?.spacecraft ?? true) && (
        <group ref={issRef} position={latLonToVec(data.iss.lat, data.iss.lon, EARTH_R * (1 + issAlt / EARTH_RADIUS_KM))}>
          <mesh onClick={(e) => { e.stopPropagation(); onSelect('ISS') }}>
            <sphereGeometry args={[0.2, 10, 10]} /><meshBasicMaterial visible={false} />
          </mesh>
          <mesh><sphereGeometry args={[0.055, 12, 12]} /><meshBasicMaterial color="#00ffee" toneMapped={false} /></mesh>
          <mesh><sphereGeometry args={[0.14, 12, 12]} /><meshBasicMaterial color="#00ffee" transparent opacity={0.15} depthWrite={false} /></mesh>
          <Html zIndexRange={[4, 0]} position={[0, 0.25, 0]} center distanceFactor={9} style={{ pointerEvents: 'none' }}><div className="sky-star" style={{ color: '#00ffee' }}>ISS</div></Html>
        </group>
      )}

      {/* ground station + the area from which the ISS is currently above the horizon */}
      {station && (
        <>
          <group position={latLonToVec(station.lat, station.lon, EARTH_R * 1.01)}>
            <mesh><sphereGeometry args={[0.05, 12, 12]} /><meshBasicMaterial color="#ffffff" toneMapped={false} /></mesh>
            <Html zIndexRange={[4, 0]} position={[0, 0.2, 0]} center distanceFactor={9} style={{ pointerEvents: 'none' }}><div className="sky-star">Ground station</div></Html>
          </group>
          <Footprint lat={station.lat} lon={station.lon} radius={footprintRadius(issAlt)} color="#ffffff" />
        </>
      )}
      {data.iss && station && validation && (
        <Footprint lat={data.iss.lat} lon={data.iss.lon} radius={footprintRadius(issAlt)} color="#00ffee" />
      )}
    </group>
  )
}

// ─── Primordial: the boot log of the universe ─────────────────────────────────

const PARTICLES = 2600
const CYCLE_S = 16

/** Small deterministic PRNG so the scene is pure (same shell every mount). */
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const HOT = new THREE.Color('#ffffff')
const MID = new THREE.Color('#ff8a3a')
const COLD = new THREE.Color('#5a1010')

export function PrimordialScene() {
  const ref = useRef<THREE.Points>(null)
  const { dirs, speeds, initial, colorInit } = useMemo(() => {
    const rnd = mulberry32(2026)
    const dirs = new Float32Array(PARTICLES * 3), speeds = new Float32Array(PARTICLES)
    for (let i = 0; i < PARTICLES; i++) {
      const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u)
      dirs.set([s * Math.cos(a), u, s * Math.sin(a)], i * 3)
      speeds[i] = 0.35 + rnd() * 0.65
    }
    return { dirs, speeds, initial: new Float32Array(PARTICLES * 3), colorInit: new Float32Array(PARTICLES * 3) }
  }, [])

  useFrame((state) => {
    const pts = ref.current
    if (!pts) return
    const pos = pts.geometry.attributes.position.array as Float32Array
    const col = pts.geometry.attributes.color.array as Float32Array
    const t = (state.clock.elapsedTime % CYCLE_S) / CYCLE_S // 0 = singularity → 1 = cooled
    const ease = 1 - Math.pow(1 - t, 3)
    const tint = t < 0.35 ? HOT.clone().lerp(MID, t / 0.35) : MID.clone().lerp(COLD, (t - 0.35) / 0.65)
    for (let i = 0; i < PARTICLES; i++) {
      const r = ease * 14 * speeds[i]
      pos[i * 3] = dirs[i * 3] * r
      pos[i * 3 + 1] = dirs[i * 3 + 1] * r
      pos[i * 3 + 2] = dirs[i * 3 + 2] * r
      col[i * 3] = tint.r; col[i * 3 + 1] = tint.g; col[i * 3 + 2] = tint.b
    }
    pts.geometry.attributes.position.needsUpdate = true
    pts.geometry.attributes.color.needsUpdate = true
  })

  return (
    <group>
      <CameraPreset position={[0, 4, 22]} />
      <HudOffset />
      <AutoRotate speed={0.3} />
      <PrimordialFx cycle={CYCLE_S} />
      <points ref={ref}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[initial, 3]} />
          <bufferAttribute attach="attributes-color" args={[colorInit, 3]} />
        </bufferGeometry>
        <pointsMaterial size={0.09} vertexColors transparent opacity={0.85} sizeAttenuation depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
    </group>
  )
}
