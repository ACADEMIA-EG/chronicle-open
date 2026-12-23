/**
 * Scene effects with no downloaded textures: the land and ocean of the Earth are painted from the bundled coastline data, the Milky Way is
 * a shader aligned with the real galactic plane, and the Primordial scene gets a flash, shockwaves and the afterglow of the early universe.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { EARTH_R, raDecToVec } from '../lib/sky'

const NOISE = /* glsl */ `
float hash13(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash13(i), hash13(i+vec3(1,0,0)), f.x), mix(hash13(i+vec3(0,1,0)), hash13(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i+vec3(0,0,1)), hash13(i+vec3(1,0,1)), f.x), mix(hash13(i+vec3(0,1,1)), hash13(i+vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a*vnoise(p); p = p*2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }
`

// ─── The Earth's surface: oceans and land painted from the coastline outlines, with a glowing atmosphere ──────────────────
function paintEarth(rings: readonly (readonly number[])[]): HTMLCanvasElement {
  const W = 2048, H = 1024
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')!
  const sea = g.createLinearGradient(0, 0, 0, H)
  sea.addColorStop(0, '#0b2347'); sea.addColorStop(0.5, '#0d3a6e'); sea.addColorStop(1, '#0b2347')
  g.fillStyle = sea
  g.fillRect(0, 0, W, H)
  const land = g.createLinearGradient(0, 0, 0, H)  // ice at the poles, forest and tundra towards them, desert in the sub-tropics, green at the equator
  ;([[0, '#e9f0f7'], [0.1, '#d4dde6'], [0.2, '#5f7f55'], [0.3, '#4f7a46'], [0.38, '#8a8a52'], [0.43, '#b59b62'], [0.5, '#3f7d3c'], [0.57, '#b59b62'],
    [0.62, '#8a8a52'], [0.7, '#4f7a46'], [0.82, '#c8d3dc'], [0.9, '#e6edf4'], [1, '#f4f8fb']] as const).forEach(([o, col]) => land.addColorStop(o, col))
  g.beginPath()
  for (const r of rings) {
    for (let i = 0; i + 1 < r.length; i += 2) {
      const x = ((r[i] + 180) / 360) * W, y = ((90 - r[i + 1]) / 180) * H
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y)
    }
    g.closePath()
  }
  g.fillStyle = land
  g.fill('evenodd')
  g.lineWidth = 1.4
  g.strokeStyle = 'rgba(190, 225, 255, 0.35)'  // a pale shoreline
  g.stroke()
  return c
}

const ATMOS_FRAG = /* glsl */ `
varying vec3 vN; varying vec3 vV;
void main(){
  float f = pow(clamp(1.0 - dot(normalize(vN), normalize(vV)), 0.0, 1.0), 2.6);
  gl_FragColor = vec4(vec3(0.28, 0.58, 1.0) * f * 1.5, f);
}
`
const ATMOS_VERT = /* glsl */ `
varying vec3 vN; varying vec3 vV;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }
`

/** The globe itself: ocean and land texture plus a thin glowing atmosphere. `opacity` and `depthWrite` follow the view mode (solid for Validation, see-through for Earth). */
export function EarthSurface({ opacity, depthWrite }: { opacity: number; depthWrite: boolean }) {
  const [rings, setRings] = useState<readonly (readonly number[])[] | null>(null)
  useEffect(() => {
    let live = true
    import('../data/coast.json').then((m) => { if (live) setRings((m.default as unknown as { rings: number[][] }).rings) }).catch(() => {})
    return () => { live = false }
  }, [])
  const texture = useMemo(() => {
    if (!rings) return null
    const t = new THREE.CanvasTexture(paintEarth(rings))
    t.colorSpace = THREE.SRGBColorSpace
    t.wrapS = THREE.RepeatWrapping
    t.offset.x = 0.25 // the canvas is plate carrée from -180°; the sphere's u starts at -90°
    t.anisotropy = 4
    return t
  }, [rings])
  useEffect(() => () => texture?.dispose(), [texture])
  return (
    <group>
      <mesh>
        <sphereGeometry args={[EARTH_R, 96, 64]} />
        <meshStandardMaterial map={texture ?? undefined} color={texture ? '#ffffff' : '#0a2a52'} roughness={0.85} metalness={0.05} transparent opacity={opacity} depthWrite={depthWrite} />
      </mesh>
      <mesh>
        <sphereGeometry args={[EARTH_R * 1.07, 64, 48]} />
        <shaderMaterial vertexShader={ATMOS_VERT} fragmentShader={ATMOS_FRAG} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
    </group>
  )
}

// ─── The Milky Way, in its true place on the sky ─────────────────────────────────────────────────────────────────────────
const MW_VERT = /* glsl */ `
varying vec3 vDir;
void main(){ vDir = normalize(position); gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }
`
const MW_FRAG = /* glsl */ `
uniform vec3 uPole; uniform vec3 uCenter; uniform float uGain;
varying vec3 vDir;
${NOISE}
void main(){
  vec3 d = normalize(vDir);
  float b = asin(clamp(dot(d, uPole), -1.0, 1.0));                       // galactic latitude
  float band = exp(-pow(b / 0.16, 2.0));
  vec3 inPlane = normalize(d - uPole * dot(d, uPole));
  vec3 cPlane = normalize(uCenter - uPole * dot(uCenter, uPole));
  float away = acos(clamp(dot(inPlane, cPlane), -1.0, 1.0));              // angle from the galactic centre along the plane
  float bulge = exp(-pow(away / 0.85, 2.0)) * exp(-pow(b / 0.30, 2.0));
  float cloud = 0.55 * fbm(d * 7.0) + 0.45 * fbm(d * 19.0);
  float lanes = smoothstep(0.50, 0.72, fbm(d * 11.0 + 3.0)) * band;        // dark dust lanes cutting the glow
  float I = (band * 0.50 + bulge * 0.85) * (0.35 + 1.1 * cloud) * (1.0 - 0.75 * lanes);
  vec3 col = mix(vec3(0.30, 0.40, 0.72), vec3(1.0, 0.82, 0.58), clamp(bulge * 1.6, 0.0, 1.0)) * I;
  gl_FragColor = vec4(col * uGain, 1.0);
}
`

export function MilkyWay({ gain = 0.55 }: { gain?: number }) {
  const camera = useThree((s) => s.camera)
  const mesh = useRef<THREE.Mesh>(null)
  const uniforms = useMemo(() => ({
    uPole: { value: raDecToVec(192.859, 27.128, 1) },   // the north galactic pole (J2000)
    uCenter: { value: raDecToVec(266.405, -28.936, 1) }, // Sagittarius A*, the centre of the galaxy
    uGain: { value: gain },
  }), [gain])
  useFrame(() => { mesh.current?.position.copy(camera.position) }) // no parallax: it is infinitely far away
  return (
    <mesh ref={mesh} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[400, 48, 32]} />
      <shaderMaterial uniforms={uniforms} vertexShader={MW_VERT} fragmentShader={MW_FRAG} side={THREE.BackSide} depthWrite={false} blending={THREE.AdditiveBlending} transparent toneMapped={false} />
    </mesh>
  )
}

// ─── Primordial: the flash, the shockwaves and the afterglow ──────────────────────────────────────────────────────────────
const FLASH_FRAG = /* glsl */ `
uniform float uT;      // 0 = the first instant, 1 = cooled
varying vec2 vUv;
void main(){
  vec2 q = vUv * 2.0 - 1.0;
  float r = length(q);
  float core = exp(-r * r * mix(40.0, 6.0, uT)) * (1.0 - smoothstep(0.0, 0.8, uT));
  float halo = exp(-r * 3.2) * (1.0 - smoothstep(0.0, 0.55, uT));
  float a = clamp(core * 2.4 + halo * 0.9, 0.0, 1.0) * (1.0 - smoothstep(0.55, 0.98, r));   // nothing left at the quad's edge, so no visible square
  gl_FragColor = vec4(mix(vec3(1.0, 0.55, 0.15), vec3(1.0, 0.97, 0.88), core), a);
}
`
const SHOCK_FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uA;
varying vec3 vN; varying vec3 vV;
void main(){
  float f = pow(clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 2.2);
  gl_FragColor = vec4(uColor * f * 1.6, f * uA);
}
`

const AFTERGLOW_FRAG = /* glsl */ `
uniform float uT;
varying vec3 vObj;
${NOISE}
void main(){
  vec3 p = normalize(vObj);
  float m = fbm(p * 9.0) * 0.6 + fbm(p * 26.0) * 0.4;     // the faint mottling of the early universe's afterglow
  float fade = smoothstep(0.55, 0.95, uT) * (1.0 - smoothstep(0.985, 1.0, uT));
  vec3 col = mix(vec3(0.05, 0.02, 0.10), vec3(0.95, 0.35, 0.08), smoothstep(0.35, 0.75, m));
  gl_FragColor = vec4(col, fade * 0.55);
}
`

export function PrimordialFx({ cycle }: { cycle: number }) {
  const flash = useRef<THREE.ShaderMaterial>(null)
  const glow = useRef<THREE.ShaderMaterial>(null)
  const quad = useRef<THREE.Mesh>(null)
  const rings = useRef<Array<THREE.Mesh | null>>([])
  const ringU = useMemo(() => [['#ffe2b0', 0], ['#ffa24d', 0], ['#d4602e', 0]].map(([c]) => ({ uColor: { value: new THREE.Color(c as string) }, uA: { value: 0 } })), [])
  const camera = useThree((s) => s.camera)
  const u1 = useMemo(() => ({ uT: { value: 0 } }), [])
  const u2 = useMemo(() => ({ uT: { value: 0 } }), [])
  useFrame((state) => {
    const t = (state.clock.elapsedTime % cycle) / cycle
    if (flash.current) flash.current.uniforms.uT.value = t
    if (glow.current) glow.current.uniforms.uT.value = t
    quad.current?.quaternion.copy(camera.quaternion)
    rings.current.forEach((m, i) => {
      if (!m) return
      const tt = Math.max(0, t - i * 0.07)
      const ease = 1 - Math.pow(1 - Math.min(1, tt / 0.8), 2)
      m.scale.setScalar(0.2 + ease * 15)
      ringU[i].uA.value = Math.max(0, 0.8 * (1 - tt / 0.8)) * (tt > 0 ? 1 : 0)
    })
  })
  return (
    <group>
      <mesh ref={quad} renderOrder={3}>
        <planeGeometry args={[12, 12]} />
        <shaderMaterial ref={flash} uniforms={u1} vertexShader={'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'}
          fragmentShader={FLASH_FRAG} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      {[0, 1, 2].map((i) => (
        <mesh key={i} ref={(m) => { rings.current[i] = m }}>
          <sphereGeometry args={[1, 64, 48]} />
          <shaderMaterial uniforms={ringU[i]} vertexShader={ATMOS_VERT} fragmentShader={SHOCK_FRAG} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </mesh>
      ))}
      <mesh renderOrder={-5}>
        <sphereGeometry args={[16, 48, 32]} />
        <shaderMaterial ref={glow} uniforms={u2} vertexShader={'varying vec3 vObj; void main(){ vObj = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'}
          fragmentShader={AFTERGLOW_FRAG} side={THREE.BackSide} transparent depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  )
}
