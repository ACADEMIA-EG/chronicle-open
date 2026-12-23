/** Everyday descriptions of the five epochs: what each one is, and what its scene shows. */
export const EPOCH_INFO: Record<string, { short: string; shows: string }> = {
  PRIMORDIAL: { short: 'The universe before our planet existed.',
    shows: 'An illustration of the Big Bang: a hot, dense burst that expands and cools. Key dates (the first light, when the Solar System formed) are listed beside it.' },
  ANCIENT: { short: 'The night sky as early civilisations saw it.',
    shows: 'Real stars (about 1,600) in the positions they held back then. Slide the year, or press Play, to watch them drift and the pole star change.' },
  HARDWARE: { short: 'Our planet, live: quakes, storms and what lies beneath.',
    shows: 'A spinning globe with live earthquakes, cyclones, floods, volcanoes and weather. Open a layer to see the core, mantle, crust and magnetic field at work.' },
  CURRENT: { short: 'The Solar System and the stars around it, right now.',
    shows: 'The Sun, planets and satellites at their real positions today, with real nearby stars beyond. Tap anything to inspect it.' },
  VALIDATION: { short: 'Where predictions are tested against what is overhead.',
    shows: 'The Earth with the International Space Station\'s live footprint and the ring of satellites above, checked against what a radio receiver can pick up.' },
}
