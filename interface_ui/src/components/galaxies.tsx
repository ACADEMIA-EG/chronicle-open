/**
 * Galaxies in the Space view: each named galaxy as a soft, tilted glow in its true direction, beyond the star rings, with rings
 * marking a million, a hundred million and ten billion light-years. Tap one to read about it; `find andromeda` flies to it.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html, Line } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { GALAXIES, type Galaxy } from '../data/galaxies'
import type { NgcData } from '../lib/ngc'
import { galaxyColor, galaxyDiscSize, galaxyInclination, galaxyPosition, galaxyPx } from '../lib/galaxies'
import { interstellarRadius } from '../lib/skymath'

const VERT = /* glsl */ `
attribute vec3 aColor; attribute float aSize; attribute float aAngle; attribute float aRatio; attribute float aDiam;
uniform float uScale;
varying vec3 vC; varying float vA; varying float vR; varying float vFade;
void main(){
  vC = aColor; vA = aAngle; vR = aRatio;
  vFade = smoothstep(aDiam * 1.0, aDiam * 4.0, distance(cameraPosition, position));   // near a galaxy its real disc takes over
  gl_PointSize = aSize * uScale;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`
const FRAG = /* glsl */ `
varying vec3 vC; varying float vA; varying float vR; varying float vFade;
void main(){
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float c = cos(vA), s = sin(vA);
  p = vec2(c * p.x + s * p.y, -s * p.x + c * p.y);
  p.y /= vR;                                   // squash into an ellipse: a tilted disc
  float r = length(p);
  if (r > 1.0) discard;
  float core = exp(-r * r * 16.0);
  float halo = exp(-r * 3.4) * (1.0 - smoothstep(0.72, 1.0, r));
  float a = (core * 0.95 + halo * 0.5) * vFade;
  gl_FragColor = vec4(vC * (0.55 + core), a);
}
`

const LABELLED = new Set(['GAL-M31', 'GAL-M33', 'GAL-LMC', 'GAL-SMC', 'GAL-M81', 'GAL-M87', 'GAL-CENA', 'GAL-M51', 'GAL-M104', 'GAL-COMA', 'GAL-SGR-DSPH'])
/** Small companions that sit almost on top of a big galaxy once distances are compressed: drawn as sprites, and given a full disc only when selected. */
const COMPANIONS = new Set(['GAL-M32', 'GAL-M110'])
const EDGE_ON = new Set(['GAL-NGC891', 'GAL-NGC4565', 'GAL-NGC4631', 'GAL-M82', 'GAL-NGC3115'])
const RINGS: Array<{ ly: number; label: string }> = [
  { ly: 1e6, label: '1 million light-years' }, { ly: 1e8, label: '100 million light-years' }, { ly: 1e10, label: '10 billion light-years' },
]

/** A stable pseudo-random number in [0, 1) from a string, so each galaxy keeps its own tilt between visits. */
function unit(id: string, salt: number): number {
  let h = 2166136261 ^ salt
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return ((h >>> 0) % 10000) / 10000
}

// ─── The galaxies themselves: a tilted disc per galaxy, painted by a shader that knows what kind of galaxy it is ──────────────────
const DISC_VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
const DISC_FRAG = /* glsl */ `
uniform float uTime; uniform float uSeed; uniform int uKind; uniform vec3 uCol; uniform float uArms;
varying vec2 vUv;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash13(i), hash13(i+vec3(1,0,0)), f.x), mix(hash13(i+vec3(0,1,0)), hash13(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i+vec3(0,0,1)), hash13(i+vec3(1,0,1)), f.x), mix(hash13(i+vec3(0,1,1)), hash13(i+vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a*vnoise(p); p = p*2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }
void main(){
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float th = atan(p.y, p.x);
  float bulge = exp(-r * r * 18.0);
  vec3 col = vec3(0.0);
  if (uKind <= 1) {                                                   // spiral and barred spiral
    float twist = uArms * (th - 3.2 * log(r + 0.04)) + uTime * 0.02;
    float arms = pow(0.5 + 0.5 * cos(twist), 1.6);
    float clump = fbm(vec3(p * 7.0, uSeed));
    float dens = exp(-r * 2.3) * (0.22 + 0.98 * arms) * (0.5 + 0.95 * clump) * smoothstep(1.0, 0.8, r);
    float bar = (uKind == 1) ? exp(-(pow(p.x * cos(uSeed) + p.y * sin(uSeed), 2.0) * 6.0 + pow(-p.x * sin(uSeed) + p.y * cos(uSeed), 2.0) * 55.0)) : 0.0;
    vec3 young = vec3(0.55, 0.72, 1.0), old = vec3(1.0, 0.86, 0.60);
    col = mix(young, old, smoothstep(0.05, 0.6, exp(-r * 3.0))) * dens * 2.3 + old * (bulge * 1.15 + bar * 0.8);
    col += vec3(1.0, 0.40, 0.62) * smoothstep(0.72, 0.9, fbm(vec3(p * 16.0, uSeed + 4.0))) * arms * exp(-r * 1.6) * 1.0;    // pink star-forming knots
    col *= 1.0 - 0.6 * smoothstep(0.55, 0.78, fbm(vec3(p * 9.0, uSeed + 9.0))) * arms * smoothstep(0.08, 0.5, r);                // dust lanes
  } else if (uKind == 2) {                                           // elliptical and lens-shaped: a smooth, old, yellow glow
    float g = exp(-r * r * 5.0);
    col = uCol * (g * 1.5 * (0.85 + 0.3 * fbm(vec3(p * 10.0, uSeed))) + bulge * 0.9);
  } else if (uKind == 3) {                                           // irregular and dwarf: clumps of young blue stars
    float g = smoothstep(0.35, 0.75, fbm(vec3(p * 3.2, uSeed))) * exp(-r * 1.5);
    col = vec3(0.55, 0.75, 1.0) * g * 1.4 + vec3(1.0, 0.5, 0.7) * smoothstep(0.7, 0.9, fbm(vec3(p * 11.0, uSeed + 2.0))) * g + vec3(1.0, 0.9, 0.7) * bulge * 0.3;
  } else if (uKind == 4) {                                           // starburst and merger: lumpy, hot, with tidal tails
    float g = smoothstep(0.28, 0.8, fbm(vec3(p * 2.6 + vec2(th * 0.6, 0.0), uSeed))) * exp(-r * 1.2);
    col = mix(vec3(1.0, 0.45, 0.75), vec3(1.0, 0.95, 0.9), bulge) * (g * 1.3 + bulge * 1.7);
  } else if (uKind == 5) {                                           // ring galaxy: a ring of new stars round an old core
    float ring = exp(-pow((r - 0.62) / 0.09, 2.0));
    col = vec3(0.55, 0.85, 1.0) * ring * 1.6 * (0.6 + 0.8 * fbm(vec3(p * 9.0, uSeed))) + vec3(1.0, 0.85, 0.55) * exp(-r * r * 40.0) * 1.5;
  } else if (uKind == 6) {                                           // radio galaxy: a giant core with jets and lobes
    float ax = abs(p.y);
    float jet = exp(-ax * ax * 500.0) * exp(-abs(p.x)) * smoothstep(0.1, 0.3, abs(p.x));
    float lobe = exp(-pow((abs(p.x) - 0.7) / 0.2, 2.0) - ax * ax * 40.0) * 0.8;
    col = vec3(1.0, 0.82, 0.6) * exp(-r * r * 9.0) * 1.4 + vec3(1.0, 0.45, 0.2) * (jet + lobe);
  } else if (uKind == 7) {                                           // a cluster: a swarm of small galaxies round a big one
    vec2 q = p * 8.0, id = floor(q), f = fract(q) - 0.5;
    vec2 off = vec2(hash12(id * 1.7 + uSeed), hash12(id * 2.3 + 7.0 + uSeed)) - 0.5;
    float present = step(0.52, hash12(id + uSeed));
    col = mix(vec3(1.0, 0.85, 0.6), vec3(0.7, 0.8, 1.0), hash12(id + 11.0)) * present * exp(-dot(f - off * 0.6, f - off * 0.6) * 140.0) * (1.0 - r) * 1.6;
    col += vec3(1.0, 0.85, 0.6) * exp(-r * r * 14.0) * 0.9;
  } else {                                                           // quasar: a blinding point with diffraction spikes
    float spikes = exp(-abs(p.x) * 70.0 - abs(p.y) * 4.0) + exp(-abs(p.y) * 70.0 - abs(p.x) * 4.0);
    col = vec3(0.85, 0.92, 1.0) * (exp(-r * r * 300.0) * 3.0 + exp(-r * 6.0) * 0.5 + spikes * 0.8);
  }
  col = 1.0 - exp(-col * 1.1);                                       // soft tone-mapping: bright cores keep their colour
  gl_FragColor = vec4(col, 1.0);
}
`
const KIND_ID: Record<string, number> = { spiral: 0, 'barred spiral': 1, elliptical: 2, lenticular: 2, irregular: 3, dwarf: 3, starburst: 4, merger: 4, ring: 5, 'radio galaxy': 6, cluster: 7, quasar: 8 }

/** One clock for every disc's shader (a module-level object, advanced by GalaxyField each frame). */
const CLOCK = { value: 0 }

function GalaxyDisc({ g }: { g: Galaxy }) {
  const seed = unit(g.id, 5) * 40
  const uniforms = useMemo(() => ({
    uTime: CLOCK, uSeed: { value: seed }, uKind: { value: KIND_ID[g.kind] ?? 0 }, uCol: { value: new THREE.Color(galaxyColor(g)) }, uArms: { value: unit(g.id, 6) > 0.5 ? 2 : 3 },
  }), [g, seed])
  const size = galaxyDiscSize(g)
  const pos = useMemo(() => galaxyPosition(g), [g])
  // face the Sun, then turn in the plane and tilt by the galaxy's own inclination, so each one is seen at its real angle
  const quat = useMemo(() => {
    const o = new THREE.Object3D()
    o.position.copy(pos)
    o.lookAt(0, 0, 0)
    o.rotateZ(g.pa != null ? THREE.MathUtils.degToRad(g.pa) : unit(g.id, 7) * Math.PI * 2)
    o.rotateX(THREE.MathUtils.degToRad(galaxyInclination(g, unit(g.id, 8))))
    return o.quaternion.clone()
  }, [g, pos])
  return (
    <mesh position={pos} quaternion={quat} renderOrder={-2}>
      <planeGeometry args={[size, size]} />
      <shaderMaterial uniforms={uniforms} vertexShader={DISC_VERT} fragmentShader={DISC_FRAG} side={THREE.DoubleSide} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
    </mesh>
  )
}

/** How many survey galaxies at most get a full disc at once (the ones nearest the camera); the rest stay small sprites. */
const NEAR_DISCS = 16
const v3 = new THREE.Vector3()

export default function GalaxyField({ selectedId, onSelect, survey }: { selectedId: string | null; onSelect: (id: string) => void; survey: NgcData | null }) {
  const dpr = useThree((s) => s.viewport.dpr)
  const camera = useThree((s) => s.camera)
  const ref = useRef<THREE.Points>(null)
  const all = useMemo<readonly Galaxy[]>(() => (survey ? [...GALAXIES, ...survey.galaxies] : GALAXIES), [survey])
  const data = useMemo(() => {
    const n = all.length
    const positions = new Float32Array(n * 3), colors = new Float32Array(n * 3), sizes = new Float32Array(n), angles = new Float32Array(n), ratios = new Float32Array(n), diams = new Float32Array(n)
    const c = new THREE.Color(), v = new THREE.Vector3()
    all.forEach((g, i) => {
      galaxyPosition(g, v).toArray(positions, i * 3)
      c.set(galaxyColor(g)).multiplyScalar(g.survey ? 0.6 : 1).toArray(colors, i * 3)
      sizes[i] = galaxyPx(g)
      diams[i] = galaxyDiscSize(g)
      angles[i] = g.pa != null ? (g.pa * Math.PI) / 180 : unit(g.id, 1) * Math.PI
      ratios[i] = g.axis != null ? Math.max(0.2, g.axis) : EDGE_ON.has(g.id) ? 0.22 : g.kind === 'elliptical' || g.kind === 'cluster' ? 0.7 + 0.3 * unit(g.id, 2) : g.kind === 'irregular' || g.kind === 'dwarf' ? 0.85 : 0.35 + 0.65 * unit(g.id, 2)
    })
    return { positions, colors, sizes, angles, ratios, diams }
  }, [all])
  const uniforms = useMemo(() => ({ uScale: { value: Math.min(dpr, 2) } }), [dpr])

  // Pick a galaxy near the pointer: the tolerance grows with distance, so far-off smudges are as easy to tap as near ones.
  useEffect(() => {
    const pts = ref.current
    if (!pts) return
    const p = new THREE.Vector3()
    pts.raycast = (raycaster, intersects) => {
      const ray = raycaster.ray
      const best: Array<{ i: number; d: number; off: number }> = []
      for (let i = 0; i < all.length; i++) {
        p.set(data.positions[i * 3], data.positions[i * 3 + 1], data.positions[i * 3 + 2])
        const camDist = ray.origin.distanceTo(p)
        const off = ray.distanceToPoint(p)
        if (off < camDist * (0.012 + data.sizes[i] / 2600)) best.push({ i, d: camDist, off })
      }
      best.sort((a, b) => a.off / a.d - b.off / b.d)
      const top = best[0]
      if (top) intersects.push({ distance: top.d, point: new THREE.Vector3(data.positions[top.i * 3], data.positions[top.i * 3 + 1], data.positions[top.i * 3 + 2]), index: top.i, object: pts })
    }
  }, [data, all])

  // The survey galaxies nearest the camera (close enough for their disc to matter) get a full disc; checked a few times a second.
  const [near, setNear] = useState('')
  const lastCheck = useRef(0)
  useFrame((state) => {
    CLOCK.value = state.clock.elapsedTime
    if (!survey || state.clock.elapsedTime - lastCheck.current < 0.3) return
    lastCheck.current = state.clock.elapsedTime
    const best: Array<{ id: string; d: number }> = []
    for (let i = GALAXIES.length; i < all.length; i++) {
      const d = camera.position.distanceTo(v3.set(data.positions[i * 3], data.positions[i * 3 + 1], data.positions[i * 3 + 2]))
      if (d < data.diams[i] * 6) best.push({ id: all[i].id, d })
    }
    best.sort((a, b) => a.d - b.d)
    const key = best.slice(0, NEAR_DISCS).map((b) => b.id).join(',')
    setNear((prev) => (prev === key ? prev : key))
  })
  const nearIds = useMemo(() => new Set(near ? near.split(',') : []), [near])
  const labelled = all.filter((g) => LABELLED.has(g.id) || g.id === selectedId)
  return (
    <group>
      {RINGS.map((r) => {
        const radius = interstellarRadius(r.ly)
        const pts = Array.from({ length: 97 }, (_, i) => new THREE.Vector3(Math.cos((i / 96) * 2 * Math.PI) * radius, 0, Math.sin((i / 96) * 2 * Math.PI) * radius))
        return (
          <group key={r.ly}>
            <Line points={pts} color="#4a3a7a" lineWidth={1} transparent opacity={0.35} />
            <Html position={[radius, 0, 0]} zIndexRange={[4, 0]} center style={{ pointerEvents: 'none' }}><div className="sky-tick">{r.label}</div></Html>
          </group>
        )
      })}
      {GALAXIES.filter((g) => !COMPANIONS.has(g.id) || g.id === selectedId).map((g) => <GalaxyDisc key={g.id} g={g} />)}
      {survey?.galaxies.filter((g) => nearIds.has(g.id) || g.id === selectedId).map((g) => <GalaxyDisc key={g.id} g={g} />)}
      <points ref={ref} frustumCulled={false} onClick={(e) => { e.stopPropagation(); if (e.index != null && all[e.index]) onSelect(all[e.index].id) }}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[data.positions, 3]} />
          <bufferAttribute attach="attributes-aColor" args={[data.colors, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[data.sizes, 1]} />
          <bufferAttribute attach="attributes-aAngle" args={[data.angles, 1]} />
          <bufferAttribute attach="attributes-aRatio" args={[data.ratios, 1]} />
          <bufferAttribute attach="attributes-aDiam" args={[data.diams, 1]} />
        </bufferGeometry>
        <shaderMaterial uniforms={uniforms} vertexShader={VERT} fragmentShader={FRAG} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </points>
      {labelled.map((g) => (
        <group key={g.id} position={galaxyPosition(g)}>
          <Html zIndexRange={[4, 0]} position={[0, 1.6, 0]} center style={{ pointerEvents: 'none' }}>
            <div className="sky-star" style={{ color: galaxyColor(g), opacity: g.id === selectedId ? 1 : 0.8 }}>{g.name}</div>
          </Html>
        </group>
      ))}
    </group>
  )
}
