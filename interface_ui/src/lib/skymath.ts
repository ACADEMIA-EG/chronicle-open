/** Pure sky geometry (no browser imports), shared by the scenes, the galaxy catalogue and the tests. */
import * as THREE from 'three'

const rad = (d: number) => (d * Math.PI) / 180

// Interstellar scale (Space view): planets are in the ecliptic at schematic radii (Neptune ≈ 12 units).
export const ECLIPTIC_TILT_DEG = 23.4393
/** Radius (scene units) of a star `distLy` light-years away: true direction, log-compressed distance (4 ly ≈ 20, 100 ly ≈ 33, 1000 ly ≈ 42). */
export function interstellarRadius(distLy: number): number {
  return 15 + 9 * Math.log10(Math.max(distLy, 1))
}

/** Scene position of a star (RA/Dec of J2000 equator → ecliptic frame like the planets: x → x, ecliptic y → −z, ecliptic pole up). */
export function starScenePosition(ra: number, dec: number, distLy: number, out = new THREE.Vector3()): THREE.Vector3 {
  const a = rad(ra), d = rad(dec), e = rad(ECLIPTIC_TILT_DEG)
  const xq = Math.cos(d) * Math.cos(a), yq = Math.cos(d) * Math.sin(a), zq = Math.sin(d)
  const xe = xq, ye = yq * Math.cos(e) + zq * Math.sin(e), ze = -yq * Math.sin(e) + zq * Math.cos(e)
  return out.set(xe, ze, -ye).multiplyScalar(interstellarRadius(distLy))
}
