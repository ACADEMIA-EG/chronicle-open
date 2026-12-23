/** The Space view's planets: schematic scene radius (not to scale), relative angular speed, size and colour, and each planet's real mean distance from the Sun. */
export const PLANET_CFG: Record<string, { r: number; spd: number; sz: number; col: string }> = {
  MERCURY: { r: 1.5, spd: 1.8, sz: 0.09, col: '#aaa899' },
  VENUS: { r: 2.3, spd: 1.2, sz: 0.15, col: '#e8cfa0' },
  EARTH: { r: 3.2, spd: 0.45, sz: 0.16, col: '#3a8fd1' },
  MARS: { r: 4.4, spd: 0.32, sz: 0.11, col: '#c0503a' },
  JUPITER: { r: 6.8, spd: 0.12, sz: 0.42, col: '#c9a87c' },
  SATURN: { r: 9.0, spd: 0.08, sz: 0.34, col: '#e4d49a' },
  URANUS: { r: 11.0, spd: 0.05, sz: 0.24, col: '#7de8e8' },
  NEPTUNE: { r: 12.6, spd: 0.03, sz: 0.23, col: '#4060ff' },
}

/** Real mean distance from the Sun in AU (for ring labels: the ring radii above are schematic). */
export const REAL_AU: Record<string, number> = { MERCURY: 0.387, VENUS: 0.723, EARTH: 1.0, MARS: 1.524, JUPITER: 5.203, SATURN: 9.537, URANUS: 19.19, NEPTUNE: 30.07 }
