/**
 * Measuring and orientation instruments for the Space view (workspace only): axes, the sky's great circles and RA/Dec grid, planet orbit
 * rings, and the line between two pinned objects. Directions here are TRUE (the same mapping the stars use); distances in the scene are
 * schematic, so every label that speaks of a real distance says so and comes from the catalogue, never from scene units.
 */
import { useMemo, useRef } from 'react'
import { orbitTime } from '../lib/orbitClock'
import { useFrame } from '@react-three/fiber'
import { Billboard, Html, Line } from '@react-three/drei'
import * as THREE from 'three'
import { GUIDE_R, sceneDir } from '../lib/skyguides'
import type { Line2 } from 'three-stdlib'
import { fromGalactic } from '../lib/measure'
import { PLANET_CFG, REAL_AU } from '../lib/planets'
import type { Instruments } from '../lib/workspace'


const circle = (f: (t: number) => THREE.Vector3, n = 181) => Array.from({ length: n }, (_, i) => f((i / (n - 1)) * Math.PI * 2))

function SkyGuides({ grid, equator, ecliptic, galactic }: { grid: boolean; equator: boolean; ecliptic: boolean; galactic: boolean }) {
  const R = GUIDE_R
  const equatorPts = useMemo(() => circle((t) => sceneDir((t * 180) / Math.PI, 0).multiplyScalar(R)), [R])
  const eclipticPts = useMemo(() => circle((t) => new THREE.Vector3(Math.cos(t) * R, 0, Math.sin(t) * R)), [R])
  const galacticPts = useMemo(() => circle((t) => { const g = fromGalactic((t * 180) / Math.PI, 0); return sceneDir(g.ra, g.dec).multiplyScalar(R) }), [R])
  const gridGeo = useMemo(() => {
    const pos: number[] = []
    const seg = (a: THREE.Vector3, b: THREE.Vector3) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z)
    for (const dec of [-60, -30, 30, 60]) {                       // parallels
      let prev: THREE.Vector3 | null = null
      for (let ra = 0; ra <= 360; ra += 5) { const p = sceneDir(ra, dec).multiplyScalar(R); if (prev) seg(prev, p); prev = p }
    }
    for (let h = 0; h < 24; h += 2) {                              // meridians every 2 hours of RA
      let prev: THREE.Vector3 | null = null
      for (let dec = -85; dec <= 85; dec += 5) { const p = sceneDir(h * 15, dec).multiplyScalar(R); if (prev) seg(prev, p); prev = p }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    return g
  }, [R])
  const label = (text: string, p: THREE.Vector3, color = '#8aa0c8', key = text) => (
    <group key={key} position={p}><Html center zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}><div className="sky-tick" style={{ color }}>{text}</div></Html></group>
  )
  const gc = useMemo(() => { const g = fromGalactic(0, 0); return sceneDir(g.ra, g.dec).multiplyScalar(R) }, [R])
  return (
    <group>
      {grid && <lineSegments geometry={gridGeo}><lineBasicMaterial color="#3b4a6b" transparent opacity={0.45} depthWrite={false} /></lineSegments>}
      {(grid || equator) && <Line points={equatorPts} color="#5a8fd8" lineWidth={1.2} transparent opacity={0.7} />}
      {ecliptic && <Line points={eclipticPts} color="#ffb347" lineWidth={1.2} transparent opacity={0.75} />}
      {galactic && <Line points={galacticPts} color="#c77dff" lineWidth={1.2} transparent opacity={0.7} />}
      {grid && [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22].map((h) => label(`${h}h`, sceneDir(h * 15, 0).multiplyScalar(R * 1.02), '#6f87b3', `ra${h}`))}
      {grid && [-60, -30, 30, 60].map((d) => label(`${d > 0 ? '+' : '−'}${Math.abs(d)}°`, sceneDir(0, d).multiplyScalar(R * 1.02), '#6f87b3', `dec${d}`))}
      {grid && label('N celestial pole', sceneDir(0, 90).multiplyScalar(R * 1.03), '#9fb6e6')}
      {grid && label('S celestial pole', sceneDir(0, -90).multiplyScalar(R * 1.03), '#9fb6e6')}
      {(grid || equator) && label('Celestial equator', sceneDir(135, 0).multiplyScalar(R * 1.02), '#5a8fd8')}
      {ecliptic && label('Ecliptic (the planets’ plane)', new THREE.Vector3(0, 0, R * 1.02).applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.7), '#ffb347')}
      {galactic && label('Galactic plane', (() => { const g = fromGalactic(60, 0); return sceneDir(g.ra, g.dec).multiplyScalar(R * 1.02) })(), '#c77dff')}
      {galactic && label('Galactic centre (Sgr A*, ~26,000 ly)', gc.clone().multiplyScalar(1.03), '#e0b3ff')}
      {(ecliptic || grid) && label('♈ March equinox', sceneDir(0, 0).multiplyScalar(R * 1.07), '#ffd9a0')}
    </group>
  )
}

/** Axes at the Sun: equatorial (X toward the March equinox, Z toward the north celestial pole) or ecliptic (Z toward the ecliptic pole). */
function AxesGizmo({ frame }: { frame: Instruments['axesFrame'] }) {
  const L = 4.2
  const axes = useMemo(() => {
    const x = new THREE.Vector3(1, 0, 0)
    const yEq = sceneDir(90, 0), zEq = sceneDir(0, 90)
    return frame === 'ecliptic'
      ? [{ n: 'X · March equinox', v: x, c: '#ff6b6b' }, { n: 'Y · 90° east along the ecliptic', v: new THREE.Vector3(0, 0, -1), c: '#6bff9a' }, { n: 'Z · ecliptic north pole', v: new THREE.Vector3(0, 1, 0), c: '#6bb5ff' }]
      : [{ n: 'X · March equinox (RA 0h)', v: x, c: '#ff6b6b' }, { n: 'Y · RA 6h', v: yEq, c: '#6bff9a' }, { n: 'Z · north celestial pole', v: zEq, c: '#6bb5ff' }]
  }, [frame])
  return (
    <group>
      {axes.map((a) => {
        const tip = a.v.clone().multiplyScalar(L)
        const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), a.v.clone().normalize())
        return (
          <group key={a.n}>
            <Line points={[new THREE.Vector3(0, 0, 0), tip]} color={a.c} lineWidth={1.8} transparent opacity={0.95} />
            <mesh position={tip} quaternion={quat}><coneGeometry args={[0.1, 0.3, 12]} /><meshBasicMaterial color={a.c} toneMapped={false} /></mesh>
            <group position={tip.clone().add(a.v.clone().multiplyScalar(0.35))}><Html center zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}><div className="sky-tick" style={{ color: a.c }}>{a.n}</div></Html></group>
          </group>
        )
      })}
    </group>
  )
}

/** A ring at each planet's schematic orbit, labelled with its real mean distance from the Sun. */
function OrbitRings() {
  const rings = useMemo(() => Object.entries(PLANET_CFG).map(([id, c]) => ({ id, r: c.r, pts: circle((t) => new THREE.Vector3(Math.cos(t) * c.r, 0, Math.sin(t) * c.r), 121), au: REAL_AU[id] })), [])
  return (
    <group>
      {rings.map((r) => (
        <group key={r.id}>
          <Line points={r.pts} color="#4a5b82" lineWidth={1} transparent opacity={0.55} />
          <group position={[-r.r * 0.707, 0, -r.r * 0.707]}><Html center zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
            <div className="sky-tick">{r.id.charAt(0) + r.id.slice(1).toLowerCase()} · {r.au} AU</div></Html></group>
        </group>
      ))}
    </group>
  )
}

export interface PinNode { id: string; name: string; posAt: (t: number, out: THREE.Vector3) => THREE.Vector3 }

/** A ring and a label that follow one pinned object (planets move, so it re-reads the object's position every frame). The marker keeps the same size on screen at any zoom. */
function Pin({ node, text, color }: { node: PinNode; text: string; color: string }) {
  const g = useRef<THREE.Group>(null)
  const mark = useRef<THREE.Group>(null)
  const tmp = useMemo(() => ({ v: new THREE.Vector3() }), [])
  useFrame((state) => {
    node.posAt(orbitTime(), tmp.v)
    g.current?.position.copy(tmp.v)
    mark.current?.scale.setScalar(Math.max(0.004, state.camera.position.distanceTo(tmp.v) * 0.07))
  })
  return (
    <group ref={g}>
      <group ref={mark}>
        <Billboard><mesh><ringGeometry args={[0.2, 0.26, 28]} /><meshBasicMaterial color={color} side={THREE.DoubleSide} transparent opacity={0.95} depthTest={false} toneMapped={false} /></mesh></Billboard>
        <Html center position={[0, 0.5, 0]} zIndexRange={[6, 0]} style={{ pointerEvents: 'none' }}><div className="ws-pin" style={{ borderColor: color, color }}>{text}</div></Html>
      </group>
    </group>
  )
}

/** The dashed line between the pins, with the REAL distance as its label. The line is schematic scene space; the number comes from the catalogue. */
function Ruler({ a, b, label }: { a: PinNode; b: PinNode; label: string | null }) {
  const line = useRef<Line2>(null)
  const mid = useRef<THREE.Group>(null)
  const tmp = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3() }), [])
  useFrame(() => {
    const t = orbitTime()
    a.posAt(t, tmp.a)
    b.posAt(t, tmp.b)
    line.current?.geometry.setPositions([tmp.a.x, tmp.a.y, tmp.a.z, tmp.b.x, tmp.b.y, tmp.b.z])
    line.current?.computeLineDistances()
    mid.current?.position.set((tmp.a.x + tmp.b.x) / 2, (tmp.a.y + tmp.b.y) / 2, (tmp.a.z + tmp.b.z) / 2)
  })
  return (
    <group>
      <Line ref={line} points={[[0, 0, 0], [0, 0.001, 0]]} color="#ffffff" lineWidth={1.6} dashed dashSize={0.35} gapSize={0.22} transparent opacity={0.9} depthTest={false} />
      <group ref={mid}><Html center zIndexRange={[6, 0]} style={{ pointerEvents: 'none' }}><div className="ws-ruler">{label ?? '…'}</div></Html></group>
    </group>
  )
}

/** Pins A and B and the line between them. */
export function MeasureLine({ a, b, label, showLine }: { a: PinNode | null; b: PinNode | null; label: string | null; showLine: boolean }) {
  return (
    <group>
      {a && <Pin node={a} text={`A · ${a.name}`} color="#00e0ff" />}
      {b && <Pin node={b} text={`B · ${b.name}`} color="#ff9d00" />}
      {a && b && showLine && <Ruler a={a} b={b} label={label} />}
    </group>
  )
}

export default function InstrumentLayer({ ins }: { ins: Instruments }) {
  return (
    <group>
      {(ins.skyGrid || ins.celestialEquator || ins.ecliptic || ins.galacticPlane) && <SkyGuides grid={ins.skyGrid} equator={ins.celestialEquator} ecliptic={ins.ecliptic} galactic={ins.galacticPlane} />}
      {ins.axes && <AxesGizmo frame={ins.axesFrame} />}
      {ins.orbitRings && <OrbitRings />}
    </group>
  )
}
