import * as THREE from 'three'
import { starScenePosition } from './skymath'

/** Radius (scene units) of the sky guides: outside the stars (log radius 42 at 1,000 ly), inside the galaxies. */
export const GUIDE_R = 46

/** A unit vector in the scene for a J2000 direction (the same mapping the stars use, so guides line up with them). */
export function sceneDir(ra: number, dec: number, out = new THREE.Vector3()): THREE.Vector3 {
  return starScenePosition(ra, dec, 10, out).normalize()
}
