/**
 * Exoplanets in the Space view: every star known to have planets as a point in its true direction (colour = its heat), and, when one is
 * selected, its whole system opens up: the star, the orbits and each planet, lit by that star and shaded by its estimated kind.
 */
import { useMemo, useRef } from 'react'
import { orbitTime } from '../lib/orbitClock'
import { Html, Line } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { PlanetBody, SunBody } from './bodies'
import { StarPoints } from './scenes'
import { starScenePosition } from '../lib/skymath'
import { classify, orbitPoint, orbitRadius, planetId, planetOffset, planetSize, starColor, starTint, type ExoHost, type ExoPlanet } from '../lib/exoplanets'

export function ExoField({ hosts, onSelect }: { hosts: readonly ExoHost[]; onSelect: (id: string) => void }) {
  const cloud = useMemo(() => {
    const positions = new Float32Array(hosts.length * 3), colors = new Float32Array(hosts.length * 3), sizes = new Float32Array(hosts.length)
    const v = new THREE.Vector3(), c = new THREE.Color()
    hosts.forEach((h, i) => {
      starScenePosition(h.ra, h.dec, h.ly, v).toArray(positions, i * 3)
      c.set(starColor(h.teff)).toArray(colors, i * 3)
      sizes[i] = 3.4 + Math.min(3, h.planets.length * 0.6)
    })
    return { positions, colors, sizes }
  }, [hosts])
  return hosts.length ? <StarPoints positions={cloud.positions} colors={cloud.colors} sizes={cloud.sizes} onPick={(i) => onSelect(hosts[i].id)} /> : null
}

function Orbit({ a }: { a: number | null }) {
  const pts = useMemo(() => Array.from({ length: 97 }, (_, i) => { const o = orbitPoint(orbitRadius(a), (i / 96) * Math.PI * 2); return new THREE.Vector3(o.x, o.y, o.z) }), [a])
  return <Line points={pts} color="#5a6a8a" lineWidth={1} transparent opacity={0.45} />
}

function ExoPlanetNode({ planet, selected, light, onSelect }: { planet: ExoPlanet; selected: boolean; light: THREE.Vector3; onSelect: (id: string) => void }) {
  const group = useRef<THREE.Group>(null)
  const kind = classify(planet).kind
  const size = planetSize(planet.radius)
  useFrame(() => {
    const o = planetOffset(planet, orbitTime())
    group.current?.position.set(o.x, o.y, o.z)
  })
  return (
    <group ref={group}>
      <mesh onClick={(e) => { e.stopPropagation(); onSelect(planetId(planet.name)) }}>
        <sphereGeometry args={[Math.max(size * 2.4, 0.14), 12, 12]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      <PlanetBody id={`EXO-${kind}`} size={size} light={light} />
      <Html position={[0, size + 0.12, 0]} center zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
        <div className="sky-star" style={{ color: classify(planet).color, opacity: selected ? 1 : 0.75 }}>{planet.name.replace(`${planet.host} `, '')}</div>
      </Html>
    </group>
  )
}

/** One planetary system opened up around its star (a miniature solar system at the star's true place on the sky). */
export function ExoSystem({ host, selectedPlanet, onSelect }: { host: ExoHost; selectedPlanet: string | null; onSelect: (id: string) => void }) {
  const pos = useMemo(() => starScenePosition(host.ra, host.dec, host.ly), [host])
  const tint = useMemo(() => starTint(host.teff), [host.teff])
  return (
    <group position={pos}>
      <SunBody size={0.13} tint={tint} />
      <Html position={[0, 0.5, 0]} center zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
        <div className="sky-star" style={{ color: starColor(host.teff) }}>{host.name}</div>
      </Html>
      {host.planets.map((p) => <Orbit key={`o-${p.name}`} a={p.a} />)}
      {host.planets.map((p) => (
        <ExoPlanetNode key={p.name} planet={p} selected={planetId(p.name) === selectedPlanet} light={pos} onSelect={onSelect} />
      ))}
    </group>
  )
}
