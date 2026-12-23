/**
 * Procedural looks for the Sun, planets and Luna in the Space view. No texture files: everything is noise in a shader, so it costs
 * nothing to download and stays crisp at any zoom. Sizes in the scene are exaggerated (as in any orrery) so the bodies can be seen.
 */
import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

const NOISE = /* glsl */ `
float hash13(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash13(i), hash13(i+vec3(1,0,0)), f.x), mix(hash13(i+vec3(0,1,0)), hash13(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i+vec3(0,0,1)), hash13(i+vec3(1,0,1)), f.x), mix(hash13(i+vec3(0,1,1)), hash13(i+vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a*vnoise(p); p = p*2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }
`

const VERT = /* glsl */ `
varying vec3 vObj; varying vec3 vNormalW; varying vec3 vPosW; varying vec2 vUv;
void main(){
  vObj = position; vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vPosW = w.xyz; vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`

// ─── Sun: boiling magma surface + a corona that always faces the camera ─────────────────────────────────────────────
const SUN_FRAG = /* glsl */ `
uniform float uTime; uniform vec3 uTint;
varying vec3 vObj; varying vec3 vNormalW; varying vec3 vPosW;
${NOISE}
void main(){
  vec3 p = normalize(vObj) * 2.6;
  float t = uTime * 0.07;
  float base  = fbm(p * 1.6 + vec3(0.0, t, 0.0));
  float cells = fbm(p * 5.5 + base * 2.4 + vec3(t * 2.2, -t, t));        // churning convection cells
  float cracks = fbm(p * 11.0 + cells * 1.5 - t * 3.0);                  // fine, fast filaments
  float heat = clamp(base * 0.55 + cells * 0.75 + cracks * 0.25 - 0.12, 0.0, 1.0);
  vec3 c = mix(vec3(0.30, 0.02, 0.0), vec3(0.95, 0.28, 0.02), smoothstep(0.20, 0.50, heat));   // dark red crust -> molten orange
  c = mix(c, vec3(1.0, 0.72, 0.16), smoothstep(0.45, 0.72, heat));                              // bright yellow
  c = mix(c, vec3(1.0, 0.96, 0.78), smoothstep(0.72, 0.95, heat));                              // white-hot
  float spots = smoothstep(0.60, 0.68, fbm(p * 0.9 - t * 0.5)) * 0.5;                           // cooler sunspot patches
  c *= 1.0 - spots;
  vec3 N = normalize(vNormalW), V = normalize(cameraPosition - vPosW);
  float mu = max(dot(N, V), 0.0);
  c *= mix(0.45, 1.2, pow(mu, 0.45));                                                           // limb darkening
  c += vec3(1.0, 0.45, 0.1) * pow(1.0 - mu, 4.0) * 0.55;                                        // glowing rim
  gl_FragColor = vec4(c * uTint * 1.35, 1.0);
}
`

const CORONA_FRAG = /* glsl */ `
uniform float uTime; uniform vec3 uTint;
varying vec2 vUv;
${NOISE}
void main(){
  vec2 q = vUv * 2.0 - 1.0;
  float r = length(q) / 0.16;                 // radius in solar radii (the disc fills 0.16 of the half-width)
  if (r < 0.98) discard;
  float ang = atan(q.y, q.x);
  float rays = fbm(vec3(cos(ang) * 2.2, sin(ang) * 2.2, uTime * 0.08 + r * 0.4));
  float falloff = 1.0 / (1.0 + pow(max(r - 1.0, 0.0), 1.35) * 2.4);
  float edge = 1.0 - smoothstep(4.2, 6.2, r);
  float flare = smoothstep(0.55, 0.85, rays) * exp(-max(r - 1.0, 0.0) * 0.55);                // prominences leaping off the surface
  vec3 col = mix(vec3(1.0, 0.45, 0.08), vec3(1.0, 0.85, 0.45), falloff) * uTint;
  float a = (falloff * (0.55 + 0.9 * rays) + flare * 0.6) * edge;
  gl_FragColor = vec4(col * a, a);
}
`

const NO_TINT: [number, number, number] = [1, 1, 1]

export function SunBody({ size, tint = NO_TINT }: { size: number; tint?: [number, number, number] }) {
  const surface = useRef<THREE.ShaderMaterial>(null)
  const corona = useRef<THREE.ShaderMaterial>(null)
  const quad = useRef<THREE.Mesh>(null)
  const camera = useThree((s) => s.camera)
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uTint: { value: new THREE.Vector3(...tint) } }), [tint])
  const uniforms2 = useMemo(() => ({ uTime: { value: 0 }, uTint: { value: new THREE.Vector3(...tint) } }), [tint])
  useFrame((state) => {
    if (surface.current) surface.current.uniforms.uTime.value = state.clock.elapsedTime
    if (corona.current) corona.current.uniforms.uTime.value = state.clock.elapsedTime
    quad.current?.quaternion.copy(camera.quaternion) // the corona is a flat disc that always faces us
  })
  return (
    <group>
      <mesh>
        <sphereGeometry args={[size, 64, 64]} />
        <shaderMaterial ref={surface} uniforms={uniforms} vertexShader={VERT} fragmentShader={SUN_FRAG} toneMapped={false} />
      </mesh>
      <mesh ref={quad} renderOrder={2}>
        <planeGeometry args={[size * 2 / 0.16, size * 2 / 0.16]} />
        <shaderMaterial ref={corona} uniforms={uniforms2} vertexShader={VERT} fragmentShader={CORONA_FRAG} transparent depthWrite={false}
          blending={THREE.AdditiveBlending} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  )
}

// ─── Planets and Luna ────────────────────────────────────────────────────────────────────────────────────────────────
const PLANET_FRAG = /* glsl */ `
uniform float uTime; uniform int uKind; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3;
uniform float uBands; uniform float uSeed; uniform float uSpin; uniform float uStorm; uniform float uRim; uniform vec3 uLight;
varying vec3 vObj; varying vec3 vNormalW; varying vec3 vPosW;
${NOISE}
vec3 rotY(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c*p.x + s*p.z, p.y, -s*p.x + c*p.z); }
void main(){
  vec3 p = rotY(normalize(vObj), uTime * uSpin);
  vec3 N = normalize(vNormalW);
  vec3 L = normalize(uLight - vPosW);               // the light is the Sun (the origin) or, in another solar system, that system's star
  vec3 V = normalize(cameraPosition - vPosW);
  float ndl = dot(N, L);
  float lit = smoothstep(-0.10, 0.40, ndl);
  vec3 col; float spec = 0.0;
  if (uKind == 0) {                                  // rocky and cratered (Mercury, Luna)
    float base = fbm(p * 4.0 + uSeed), rough = fbm(p * 16.0 + uSeed * 3.0);
    float craters = smoothstep(0.58, 0.68, vnoise(p * 10.0 + uSeed)) * 0.35 + smoothstep(0.62, 0.72, vnoise(p * 23.0 + uSeed)) * 0.22;
    col = mix(uC1, uC2, base) * (0.78 + 0.45 * rough) * (1.0 - craters);
  } else if (uKind == 1) {                           // cloud-shrouded (Venus)
    float w = fbm(p * 2.0 + uSeed);
    float swirl = fbm(vec3(p.x * 1.5, p.y * 5.0, p.z * 1.5) + w * 2.6 + uTime * 0.02);
    col = mix(uC1, uC2, smoothstep(0.22, 0.78, swirl));
  } else if (uKind == 2) {                           // Earth: oceans, land, ice, clouds
    float h = fbm(p * 2.3 + uSeed);
    float land = smoothstep(0.50, 0.53, h);
    float lat = abs(p.y);
    vec3 ocean = mix(vec3(0.01, 0.05, 0.20), vec3(0.03, 0.22, 0.52), smoothstep(0.30, 0.50, h));
    vec3 ground = mix(vec3(0.12, 0.34, 0.10), vec3(0.46, 0.38, 0.22), smoothstep(0.53, 0.68, h));
    ground = mix(ground, vec3(0.86, 0.86, 0.80), smoothstep(0.78, 0.92, lat + (h - 0.5) * 0.3));
    col = mix(ocean, ground, land);
    col = mix(col, vec3(0.92, 0.95, 1.0), smoothstep(0.86, 0.93, lat));
    float cl = smoothstep(0.55, 0.76, fbm(p * 3.5 + vec3(uTime * 0.03, 0.0, 0.0) + 5.0));
    col = mix(col, vec3(1.0), cl * 0.85);
    spec = (1.0 - land) * (1.0 - cl) * pow(max(dot(reflect(-L, N), V), 0.0), 40.0) * 0.6;
  } else if (uKind == 3) {                           // Mars
    float h = fbm(p * 3.0 + uSeed), d = fbm(p * 9.0);
    col = mix(uC1, uC2, smoothstep(0.35, 0.65, h)) * (0.84 + 0.3 * d);
    col = mix(col, vec3(0.95), smoothstep(0.90, 0.96, abs(p.y)));
  } else {                                           // banded gas or ice giant
    float lat = p.y, lon = atan(p.z, p.x);
    float warp = fbm(vec3(p.x * 3.0, p.y * 8.0, p.z * 3.0) + uTime * 0.01 + uSeed) * 1.8;
    float band = 0.5 + 0.5 * sin(lat * uBands + warp * 3.0);
    col = mix(uC1, uC2, band);
    col *= 0.85 + 0.3 * fbm(vec3(p.x * 6.0, p.y * 22.0, p.z * 6.0) + uSeed);
    vec2 d = vec2(lon - 0.8, (lat + 0.28) * 2.4);
    col = mix(col, uC3, exp(-dot(d, d) * 10.0) * uStorm);   // a great storm
  }
  col *= 0.04 + 0.96 * lit;
  col += spec * lit;
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  col += uC3 * rim * 0.35 * lit * uRim;               // thin atmosphere
  gl_FragColor = vec4(col, 1.0);
}
`

const RING_FRAG = /* glsl */ `
varying vec3 vObj;
uniform float uR;
${NOISE}
void main(){
  float r = length(vObj.xy) / uR;                     // in planet radii
  float edge = smoothstep(1.38, 1.46, r) * (1.0 - smoothstep(2.42, 2.52, r));
  float gap = smoothstep(1.98, 2.0, r) * (1.0 - smoothstep(2.06, 2.08, r));
  float band = 0.5 + 0.5 * sin(r * 74.0 + vnoise(vec3(r * 40.0, 0.0, 0.0)) * 6.0);
  vec3 col = mix(vec3(0.62, 0.52, 0.38), vec3(0.95, 0.88, 0.70), band);
  float a = edge * (0.22 + 0.42 * band) * (1.0 - gap * 0.92);
  gl_FragColor = vec4(col, a);
}
`

interface Look { kind: number; c1: [number, number, number]; c2: [number, number, number]; c3: [number, number, number]; bands: number; storm: number; spin: number; rim: number; seed: number; rings?: boolean }

const LOOKS: Record<string, Look> = {
  // worlds around other stars, by estimated kind (lib/exoplanets.ts classify)
  'EXO-rocky': { kind: 0, c1: [0.36, 0.33, 0.30], c2: [0.70, 0.62, 0.52], c3: [0.3, 0.3, 0.3], bands: 0, storm: 0, spin: 0.06, rim: 0.1, seed: 11.1 },
  'EXO-super-earth': { kind: 3, c1: [0.30, 0.36, 0.22], c2: [0.62, 0.52, 0.32], c3: [0.5, 0.75, 0.55], bands: 0, storm: 0, spin: 0.25, rim: 0.5, seed: 12.2 },
  'EXO-water-world': { kind: 1, c1: [0.10, 0.28, 0.62], c2: [0.80, 0.90, 1.0], c3: [0.5, 0.75, 1.0], bands: 0, storm: 0, spin: 0.2, rim: 1.0, seed: 13.3 },
  'EXO-mini-neptune': { kind: 4, c1: [0.45, 0.72, 0.80], c2: [0.62, 0.86, 0.92], c3: [0.5, 0.85, 0.95], bands: 5, storm: 0, spin: 0.3, rim: 1.0, seed: 14.4 },
  'EXO-ice-giant': { kind: 4, c1: [0.10, 0.20, 0.70], c2: [0.25, 0.42, 0.95], c3: [0.05, 0.10, 0.45], bands: 8, storm: 0.5, spin: 0.35, rim: 0.8, seed: 15.5 },
  'EXO-gas-giant': { kind: 4, c1: [0.72, 0.54, 0.36], c2: [0.95, 0.88, 0.76], c3: [0.78, 0.30, 0.18], bands: 18, storm: 0.7, spin: 0.55, rim: 0.3, seed: 16.6 },
  'EXO-hot-jupiter': { kind: 4, c1: [0.30, 0.06, 0.04], c2: [1.0, 0.50, 0.14], c3: [1.0, 0.6, 0.2], bands: 10, storm: 0.4, spin: 0.7, rim: 1.0, seed: 17.7 },
  'EXO-giant': { kind: 4, c1: [0.45, 0.28, 0.16], c2: [0.85, 0.62, 0.38], c3: [0.8, 0.4, 0.2], bands: 14, storm: 0.3, spin: 0.6, rim: 0.4, seed: 18.8 },
  'EXO-unknown': { kind: 0, c1: [0.4, 0.4, 0.45], c2: [0.7, 0.7, 0.75], c3: [0.5, 0.5, 0.6], bands: 0, storm: 0, spin: 0.1, rim: 0.2, seed: 19.9 },
  MERCURY: { kind: 0, c1: [0.34, 0.32, 0.30], c2: [0.64, 0.62, 0.58], c3: [0.3, 0.3, 0.3], bands: 0, storm: 0, spin: 0.03, rim: 0, seed: 1.3 },
  VENUS: { kind: 1, c1: [0.76, 0.58, 0.30], c2: [0.96, 0.88, 0.68], c3: [0.95, 0.75, 0.4], bands: 0, storm: 0, spin: 0.05, rim: 0.8, seed: 2.1 },
  EARTH: { kind: 2, c1: [0, 0, 0], c2: [0, 0, 0], c3: [0.3, 0.55, 1.0], bands: 0, storm: 0, spin: 0.35, rim: 1.0, seed: 4.2 },
  LUNA: { kind: 0, c1: [0.40, 0.40, 0.40], c2: [0.76, 0.76, 0.74], c3: [0.3, 0.3, 0.3], bands: 0, storm: 0, spin: 0.0, rim: 0, seed: 6.7 },
  // moons of Jupiter, Saturn and Neptune (lib/bodyFacts.ts MOONS)
  IO: { kind: 0, c1: [0.78, 0.66, 0.20], c2: [0.98, 0.92, 0.55], c3: [0.9, 0.6, 0.2], bands: 0, storm: 0, spin: 0.0, rim: 0, seed: 21.1 },
  EUROPA: { kind: 0, c1: [0.78, 0.74, 0.66], c2: [0.96, 0.94, 0.90], c3: [0.5, 0.3, 0.2], bands: 0, storm: 0, spin: 0.0, rim: 0, seed: 22.2 },
  GANYMEDE: { kind: 0, c1: [0.38, 0.34, 0.30], c2: [0.74, 0.70, 0.64], c3: [0.3, 0.3, 0.3], bands: 0, storm: 0, spin: 0.0, rim: 0, seed: 23.3 },
  CALLISTO: { kind: 0, c1: [0.22, 0.20, 0.18], c2: [0.48, 0.44, 0.40], c3: [0.3, 0.3, 0.3], bands: 0, storm: 0, spin: 0.0, rim: 0, seed: 24.4 },
  TITAN: { kind: 1, c1: [0.72, 0.46, 0.14], c2: [0.92, 0.70, 0.34], c3: [0.95, 0.6, 0.2], bands: 0, storm: 0, spin: 0.03, rim: 0.9, seed: 25.5 },
  ENCELADUS: { kind: 0, c1: [0.80, 0.84, 0.90], c2: [1.0, 1.0, 1.0], c3: [0.6, 0.8, 1.0], bands: 0, storm: 0, spin: 0.0, rim: 0.3, seed: 26.6 },
  TRITON: { kind: 0, c1: [0.70, 0.60, 0.58], c2: [0.95, 0.88, 0.86], c3: [0.8, 0.6, 0.6], bands: 0, storm: 0, spin: 0.0, rim: 0.2, seed: 27.7 },
  MARS: { kind: 3, c1: [0.52, 0.20, 0.09], c2: [0.82, 0.46, 0.26], c3: [0.9, 0.55, 0.35], bands: 0, storm: 0, spin: 0.34, rim: 0.4, seed: 8.8 },
  JUPITER: { kind: 4, c1: [0.74, 0.55, 0.38], c2: [0.96, 0.89, 0.78], c3: [0.76, 0.27, 0.16], bands: 20, storm: 1.0, spin: 0.55, rim: 0.3, seed: 3.3 },
  SATURN: { kind: 4, c1: [0.80, 0.68, 0.44], c2: [0.96, 0.90, 0.70], c3: [0.9, 0.8, 0.55], bands: 13, storm: 0.0, spin: 0.5, rim: 0.3, seed: 5.5, rings: true },
  URANUS: { kind: 4, c1: [0.52, 0.84, 0.88], c2: [0.64, 0.92, 0.94], c3: [0.5, 0.9, 0.95], bands: 4, storm: 0.0, spin: 0.3, rim: 1.0, seed: 7.7 },
  NEPTUNE: { kind: 4, c1: [0.08, 0.18, 0.72], c2: [0.22, 0.38, 0.96], c3: [0.05, 0.1, 0.45], bands: 9, storm: 0.7, spin: 0.35, rim: 0.8, seed: 9.9 },
}

const ORIGIN = new THREE.Vector3(0, 0, 0)

export function PlanetBody({ id, size, light = ORIGIN }: { id: string; size: number; light?: THREE.Vector3 }) {
  const look = LOOKS[id] ?? LOOKS['EXO-unknown']
  const mat = useRef<THREE.ShaderMaterial>(null)
  const uniforms = useMemo(() => ({
    uTime: { value: 0 }, uKind: { value: look.kind }, uC1: { value: new THREE.Vector3(...look.c1) }, uC2: { value: new THREE.Vector3(...look.c2) },
    uC3: { value: new THREE.Vector3(...look.c3) }, uBands: { value: look.bands }, uSeed: { value: look.seed }, uSpin: { value: look.spin },
    uStorm: { value: look.storm }, uRim: { value: look.rim }, uLight: { value: light },
  }), [look, light])
  const ringUniforms = useMemo(() => ({ uR: { value: size } }), [size])
  useFrame((state) => { if (mat.current) mat.current.uniforms.uTime.value = state.clock.elapsedTime })
  return (
    <group>
      <mesh>
        <sphereGeometry args={[size, 64, 48]} />
        <shaderMaterial ref={mat} uniforms={uniforms} vertexShader={VERT} fragmentShader={PLANET_FRAG} toneMapped={false} />
      </mesh>
      {look.rings && (
        <mesh rotation={[-Math.PI / 2 + 0.47, 0, 0.3]} renderOrder={1}>
          <ringGeometry args={[size * 1.38, size * 2.52, 160]} />
          <shaderMaterial uniforms={ringUniforms} vertexShader={VERT} fragmentShader={RING_FRAG} transparent depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
      )}
    </group>
  )
}
