/** Which Space-view bodies have a procedural look (the Sun, the eight planets and Luna); everything else stays a glowing point. */
const SHADED = new Set(['SOL', 'MERCURY', 'VENUS', 'EARTH', 'LUNA', 'MARS', 'JUPITER', 'SATURN', 'URANUS', 'NEPTUNE',
  'IO', 'EUROPA', 'GANYMEDE', 'CALLISTO', 'TITAN', 'ENCELADUS', 'TRITON'])
export const hasLook = (id: string): boolean => SHADED.has(id)
