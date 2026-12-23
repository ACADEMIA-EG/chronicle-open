/** The Space view's own clock for orbits. It only advances while the scene runs, at the speed the person chose, so changing speed never makes a planet jump. */
import { useSyncExternalStore } from 'react'

export type OrbitSpeed = 'pause' | 'slow' | 'normal' | 'fast'
export const ORBIT_SPEEDS: OrbitSpeed[] = ['pause', 'slow', 'normal', 'fast']
/** Radians-per-second scale of the original time-lapse; 'fast' is exactly the old speed. */
const BASE = 0.24
const FACTOR: Record<OrbitSpeed, number> = { pause: 0, slow: 0.1, normal: 0.3, fast: 1 }
const MAX_STEP = 0.1                       // seconds: a hidden tab or a long frame must not fling the planets forward

/** Pure: the scene time after one frame of `delta` seconds. */
export function stepOrbitTime(t: number, delta: number, speed: OrbitSpeed): number {
  return t + Math.max(0, Math.min(delta, MAX_STEP)) * BASE * FACTOR[speed]
}

const KEY = 'chronos.orbitSpeed'
function load(): OrbitSpeed {
  try { const v = localStorage.getItem(KEY); return (ORBIT_SPEEDS as string[]).includes(v ?? '') ? (v as OrbitSpeed) : 'slow' } catch { return 'slow' }
}
let speed: OrbitSpeed = load()
let sceneT = 0
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export function setOrbitSpeed(s: OrbitSpeed): void {
  speed = s
  try { localStorage.setItem(KEY, s) } catch { /* not remembered */ }
  listeners.forEach((l) => l())
}
export function cycleOrbitSpeed(): void { setOrbitSpeed(ORBIT_SPEEDS[(ORBIT_SPEEDS.indexOf(speed) + 1) % ORBIT_SPEEDS.length]) }
export function useOrbitSpeed(): OrbitSpeed { return useSyncExternalStore(subscribe, () => speed, () => 'slow' as OrbitSpeed) }

/** Called once per frame by the scene. */
export function advanceOrbit(delta: number): void { sceneT = stepOrbitTime(sceneT, delta, speed) }
/** Orbit time for every body, ready to pass to `posAt`. */
export function orbitTime(): number { return sceneT }

export const ORBIT_SPEED_LABEL: Record<OrbitSpeed, string> = { pause: 'Paused', slow: 'Slow', normal: 'Normal', fast: 'Fast' }
