/**
 * What the worlds of our own solar system are made of, in everyday words, plus the seven moons you can fly to.
 * Rounded published figures (NASA planetary fact sheets and mission results); nothing here is live data.
 * The scene's orbit radii, speeds and sizes for the moons are schematic (exaggerated so they can be seen), like the planets'.
 */

export interface BodyFacts {
  /** The plain-language lead, shown at the start of the card's description. */
  gloss: string
  /** Rows for the card: [label, value]. */
  rows: Array<[string, string]>
}

export const BODY_FACTS: Record<string, BodyFacts> = {
  MERCURY: {
    gloss: 'A small, airless rock with an oversized iron heart: scorching by day, freezing by night.',
    rows: [['Made of', 'Rock outside, a huge iron core inside (about 85% of its radius)'], ['Air', 'Almost none: a trace of sodium, oxygen and helium'], ['Surface', '−180 °C at night to 430 °C by day'], ['Moons', 'None']],
  },
  VENUS: {
    gloss: 'A rocky twin of Earth in size, wrapped in a crushing, poisonous air that traps heat: the hottest planet.',
    rows: [['Made of', 'Rock and metal, much like Earth'], ['Air', 'About 96% carbon dioxide, 3.5% nitrogen; clouds of sulphuric acid'], ['Surface', 'About 465 °C, air pressure about 90 times Earth\'s'], ['Moons', 'None']],
  },
  EARTH: {
    gloss: 'A rocky planet with a metal heart, covered mostly by liquid water and wrapped in air with oxygen.',
    rows: [['Made of', 'Iron-nickel core, rocky mantle and crust'], ['Surface', 'About 71% ocean'], ['Air', 'About 78% nitrogen, 21% oxygen, 1% argon'], ['Moons', '1 (Luna)']],
  },
  MARS: {
    gloss: 'A cold, dusty desert world: rock rusted red by iron, with a thin air and ice at the poles.',
    rows: [['Made of', 'Rock with iron oxide (rust) dust on top'], ['Air', 'About 95% carbon dioxide, very thin (under 1% of Earth\'s pressure)'], ['Ice', 'Water ice and frozen carbon dioxide at the poles, more water ice below the ground'], ['Surface', 'About −60 °C on average'], ['Moons', '2 small ones (Phobos, Deimos)']],
  },
  JUPITER: {
    gloss: 'A giant ball of gas with no ground to stand on, mostly the same ingredients as the Sun.',
    rows: [['Made of', 'About 90% hydrogen and 10% helium (by atoms)'], ['Inside', 'Gas that gets denser until it behaves like liquid metal, around a possible small rocky core'], ['Weather', 'The Great Red Spot, a storm wider than Earth that has lasted centuries'], ['Moons', 'Over 90 known; four big ones (Io, Europa, Ganymede, Callisto)']],
  },
  SATURN: {
    gloss: 'A gas giant so light for its size that it would float in water, circled by rings of ice.',
    rows: [['Made of', 'About 96% hydrogen, 3% helium'], ['Density', 'About 0.7 g/cm³ (water is 1)'], ['Rings', 'Mostly water ice, from dust grains to house-sized lumps; wide but very thin'], ['Moons', 'Over 140 known; Titan is the biggest']],
  },
  URANUS: {
    gloss: 'A pale blue-green "ice giant", knocked over on its side, with a cold, deep interior of icy fluid.',
    rows: [['Made of', 'Hydrogen and helium outside; inside a hot, dense fluid of water, ammonia and methane'], ['Colour', 'A little methane (about 2%) absorbs red light'], ['Tilt', 'Spins tipped about 98°, so it rolls round the Sun'], ['Moons', '28 known, plus faint rings']],
  },
  NEPTUNE: {
    gloss: 'A deep-blue ice giant at the edge of the planets, with the fastest winds measured in the solar system.',
    rows: [['Made of', 'Hydrogen and helium outside; inside a dense fluid of water, ammonia and methane'], ['Colour', 'Methane absorbs red light'], ['Winds', 'Up to about 2,000 km/h'], ['Moons', '16 known; Triton is the biggest']],
  },
  LUNA: {
    gloss: 'Earth\'s dusty grey companion: rock all the way through, with no air and no weather.',
    rows: [['Made of', 'Rocky crust and mantle, a small iron core'], ['Air', 'Practically none'], ['Water', 'Ice trapped in craters that never see sunlight'], ['Origin', 'Probably a giant impact on the young Earth']],
  },
  IO: {
    gloss: 'The most volcanic world known: Jupiter\'s pull squeezes it so hard that it is always erupting.',
    rows: [['Made of', 'Rock with an iron core; a surface painted with sulphur'], ['Volcanoes', 'Hundreds, some throwing lava fountains kilometres high'], ['Air', 'A thin haze of sulphur dioxide'], ['Water', 'Almost none']],
  },
  EUROPA: {
    gloss: 'A shell of ice over a deep salty ocean that probably holds more water than all of Earth\'s seas.',
    rows: [['Made of', 'Ice shell, a liquid-water ocean (estimated 60 to 150 km deep), then rock'], ['Surface', 'Smooth, cracked ice, about −160 °C'], ['Air', 'A very thin trace of oxygen'], ['Why it matters', 'Liquid water plus warmth from tides: a candidate place for life']],
  },
  GANYMEDE: {
    gloss: 'The biggest moon in the solar system, larger than the planet Mercury, and the only moon with its own magnetic field.',
    rows: [['Size', '5,268 km across'], ['Made of', 'About half rock and metal, half water ice'], ['Inside', 'Probably a salty ocean buried between layers of ice'], ['Air', 'A trace of oxygen']],
  },
  CALLISTO: {
    gloss: 'An ancient, dark, crater-covered ball of ice and rock that has barely changed in billions of years.',
    rows: [['Size', '4,821 km across'], ['Made of', 'A mix of rock and water ice'], ['Surface', 'The most heavily cratered in the solar system'], ['Inside', 'Possibly a deep, thin ocean']],
  },
  TITAN: {
    gloss: 'Saturn\'s giant moon: the only moon with a thick air, and the only world besides Earth with liquid lakes on its surface (methane, not water).',
    rows: [['Size', '5,150 km across'], ['Air', 'About 95% nitrogen, 5% methane, thicker than Earth\'s; an orange haze hides the ground'], ['Surface', 'Rivers and lakes of liquid methane and ethane, about −180 °C'], ['Ground', 'Water ice as hard as rock']],
  },
  ENCELADUS: {
    gloss: 'A small, bright snowball that sprays jets of water into space from an ocean hidden under its ice.',
    rows: [['Size', '504 km across'], ['Made of', 'Water ice over rock, with a salty ocean beneath the ice'], ['Geysers', 'Jets of water vapour, ice grains and simple organic molecules from cracks near the south pole'], ['Why it matters', 'Warm liquid water with chemistry: another candidate place for life']],
  },
  TRITON: {
    gloss: 'Neptune\'s big moon, circling backwards: probably a dwarf planet from the outer edge that Neptune captured.',
    rows: [['Size', '2,707 km across'], ['Made of', 'Rock and metal inside, nitrogen and water ice outside'], ['Surface', 'About −235 °C, one of the coldest known; geysers of nitrogen'], ['Orbit', 'Backwards (against Neptune\'s spin)']],
  },
}

export interface MoonCfg {
  parent: string
  name: string
  /** Scene orbit radius round the parent, angular speed (scene time), body size and fallback colour: schematic. */
  r: number
  spd: number
  sz: number
  col: string
  aliases?: string[]
}

export const MOONS: Record<string, MoonCfg> = {
  IO: { parent: 'JUPITER', name: 'Io', r: 0.62, spd: 3.0, sz: 0.05, col: '#e8d060' },
  EUROPA: { parent: 'JUPITER', name: 'Europa', r: 0.78, spd: 2.0, sz: 0.045, col: '#e8dcc8' },
  GANYMEDE: { parent: 'JUPITER', name: 'Ganymede', r: 0.98, spd: 1.3, sz: 0.065, col: '#a89888' },
  CALLISTO: { parent: 'JUPITER', name: 'Callisto', r: 1.25, spd: 0.8, sz: 0.06, col: '#6a6258' },
  TITAN: { parent: 'SATURN', name: 'Titan', r: 1.4, spd: 0.7, sz: 0.065, col: '#d89840' },
  ENCELADUS: { parent: 'SATURN', name: 'Enceladus', r: 0.98, spd: 1.8, sz: 0.032, col: '#f4f8ff' },
  TRITON: { parent: 'NEPTUNE', name: 'Triton', r: 0.55, spd: -0.9, sz: 0.04, col: '#e8d0d0' },
}

/** A moon named by `text` ("europa", "the moon titan", "Enceladus"), else its id. Luna stays with the registry. */
export function findMoon(text: string): string | null {
  const q = text.trim().toUpperCase().replace(/^THE\s+/, '').replace(/^MOON\s+/, '')
  return Object.prototype.hasOwnProperty.call(MOONS, q) ? q : null
}

export function moonsOf(parent: string): string[] {
  return Object.keys(MOONS).filter((k) => MOONS[k].parent === parent)
}
