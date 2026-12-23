/** The layers of the Earth the Hardware view can animate, with their real figures (textbook values, not telemetry). */
export type CoreLayer = 'inner' | 'outer' | 'mantle' | 'crust' | 'field'

export interface CoreInfo {
  label: string
  /** Everyday description of what is moving. */
  motion: string
  /** Real, citable-in-class numbers. */
  facts: string[]
  /** What the animation is, honestly. */
  note: string
}

export const CORE_INFO: Record<CoreLayer, CoreInfo> = {
  inner: {
    label: 'Inner core',
    motion: 'A solid ball of iron and nickel, about the size of the Moon (1,220 km radius), squeezed solid by the pressure of everything above it. It spins a little differently from the rest of the planet.',
    facts: ['≈5,400–5,700 K, as hot as the Sun’s surface', '≈330–360 GPa pressure', 'Spins relative to the mantle by roughly 0.1–1° per year (still debated; recent studies suggest it has slowed)'],
    note: 'Animation: the crystal lattice and the marker line turn far faster than reality so the drift is visible.',
  },
  outer: {
    label: 'Outer core',
    motion: 'A 2,260 km-thick ocean of liquid iron. Heat from the inner core makes it churn in spiralling columns lined up with Earth’s spin; those currents are the dynamo that makes the magnetic field.',
    facts: ['Liquid iron-nickel at ≈4,000–5,000 K', 'Flows at ≈10–20 km per year (about 0.5 mm per second)', 'Its motion generates Earth’s magnetic field (the geodynamo)'],
    note: 'Animation: schematic columnar flow and the dipole field lines it produces; speeds exaggerated.',
  },
  mantle: {
    label: 'Mantle',
    motion: 'Solid rock that creeps like very stiff putty. Hot rock rises from the core boundary, spreads under the plates, cools and sinks again, in loops that take tens of millions of years.',
    facts: ['2,890 km thick: 84% of Earth’s volume', 'Convection moves rock at ≈1–10 cm per year', 'Rising plumes feed hotspots such as Hawaii and Iceland'],
    note: 'Animation: schematic convection cells (red = hot and rising, blue = cool and sinking); speeds exaggerated by millions.',
  },
  crust: {
    label: 'Crust',
    motion: 'The thin rocky skin we live on, broken into plates that drift, collide and slip. Earthquakes mark where they grind against each other.',
    facts: ['5–70 km thick', 'Plates move ≈2–10 cm per year (about as fast as fingernails grow)', 'Most quakes happen along plate boundaries, like the Pacific “Ring of Fire”'],
    note: 'The dots are the live quakes (USGS and EMSC); the pulses mark the most recent ones.',
  },
  field: {
    label: 'Magnetosphere',
    motion: 'The magnetic bubble made by the outer core, reaching far into space. It deflects the solar wind; when the Sun is stormy it is squeezed and the aurora spreads toward the equator.',
    facts: ['Reaches ≈65,000 km (10 Earth radii) toward the Sun, and far further on the night side', 'The magnetic field has weakened roughly 9% over the past ~170 years', 'The north magnetic pole drifts about 50 km a year'],
    note: 'Animation: schematic field and solar wind. The aurora rings and the storm squeeze follow the live planetary Kp index from NOAA.',
  },
}
