/**
 * Well-known galaxies, clusters and a few extreme objects: J2000 position, distance and size. Values are rounded published figures
 * (about 1 to 5 percent), enough to place them honestly on the sky and to say how far away they are; they are not survey data.
 * `mly` is the distance in millions of light-years (for the most distant objects, the light-travel distance); `kly` the width in thousands of light-years.
 */
export type GalaxyKind = 'spiral' | 'barred spiral' | 'elliptical' | 'lenticular' | 'irregular' | 'dwarf' | 'starburst' | 'merger' | 'ring' | 'radio galaxy' | 'cluster' | 'quasar'

export interface Galaxy {
  id: string
  name: string
  aliases: string[]
  ra: number
  dec: number
  mly: number
  kind: GalaxyKind
  kly: number
  note: string
  /** Real orientation on the sky (survey galaxies only): position angle in degrees east of north, and minor/major axis ratio. */
  pa?: number
  axis?: number
  /** True for the OpenNGC survey galaxies (drawn as small sprites; a full disc only when the camera is close). */
  survey?: boolean
}

const g = (id: string, name: string, aliases: string[], ra: number, dec: number, mly: number, kind: GalaxyKind, kly: number, note: string): Galaxy =>
  ({ id: `GAL-${id}`, name, aliases, ra, dec, mly, kind, kly, note })

export const GALAXIES: readonly Galaxy[] = [
  // our neighbourhood (the Local Group)
  g('SGR-DSPH', 'Sagittarius Dwarf', ['sagittarius dwarf', 'sag dwarf', 'sgr dwarf'], 283.83, -30.55, 0.07, 'dwarf', 10, 'The closest known galaxy, being torn apart by the Milky Way'),
  g('LMC', 'Large Magellanic Cloud', ['lmc', 'large magellanic cloud', 'magellanic cloud'], 80.89, -69.76, 0.163, 'irregular', 32, 'A satellite of the Milky Way, visible to the naked eye in the southern sky'),
  g('SMC', 'Small Magellanic Cloud', ['smc', 'small magellanic cloud'], 13.19, -72.83, 0.2, 'irregular', 19, 'Another satellite of the Milky Way, home to the first measured stellar distance ladder'),
  g('DRACO', 'Draco Dwarf', ['draco dwarf'], 260.05, 57.92, 0.254, 'dwarf', 3, 'A faint dwarf galaxy rich in dark matter'),
  g('URSA-MINOR', 'Ursa Minor Dwarf', ['ursa minor dwarf'], 227.28, 67.22, 0.2, 'dwarf', 4, 'A faint dwarf galaxy orbiting the Milky Way'),
  g('SCULPTOR-DWARF', 'Sculptor Dwarf', ['sculptor dwarf'], 15.04, -33.71, 0.29, 'dwarf', 5, 'A faint dwarf companion of the Milky Way'),
  g('FORNAX-DWARF', 'Fornax Dwarf', ['fornax dwarf'], 40.0, -34.45, 0.46, 'dwarf', 5, 'A dwarf galaxy with its own globular clusters'),
  g('NGC6822', "Barnard's Galaxy", ['barnards galaxy', 'ngc 6822'], 296.24, -14.8, 1.6, 'irregular', 7, 'An irregular galaxy with bright star-forming nebulae'),
  g('IC1613', 'IC 1613', ['ic 1613'], 16.19, 2.12, 2.4, 'irregular', 10, 'A nearby irregular galaxy used to measure distances'),
  g('M31', 'Andromeda Galaxy', ['andromeda', 'andromeda galaxy', 'm31', 'ngc 224'], 10.68, 41.27, 2.54, 'spiral', 220, 'The nearest large galaxy, on course to merge with the Milky Way in about 4.5 billion years'),
  g('M32', 'M32', ['m32', 'ngc 221'], 10.67, 40.87, 2.65, 'elliptical', 6.5, 'A compact companion of Andromeda'),
  g('M110', 'M110', ['m110', 'ngc 205'], 10.09, 41.69, 2.69, 'elliptical', 17, 'Another companion of Andromeda'),
  g('M33', 'Triangulum Galaxy', ['triangulum', 'triangulum galaxy', 'm33', 'ngc 598'], 23.46, 30.66, 2.73, 'spiral', 60, 'The third-largest galaxy of our Local Group'),
  // the nearest groups
  g('NGC253', 'Sculptor Galaxy', ['sculptor galaxy', 'silver coin', 'ngc 253'], 11.89, -25.29, 11.4, 'starburst', 90, 'A dusty spiral forming stars at a furious rate'),
  g('M81', "Bode's Galaxy", ['m81', 'bodes galaxy', 'ngc 3031'], 148.89, 69.07, 11.8, 'spiral', 90, 'A grand-design spiral with a supermassive black hole'),
  g('M82', 'Cigar Galaxy', ['m82', 'cigar galaxy', 'ngc 3034'], 148.97, 69.68, 11.4, 'starburst', 37, 'Blasting gas out of its centre after a close pass of M81'),
  g('IC342', 'IC 342', ['ic 342', 'hidden galaxy'], 56.7, 68.1, 10.7, 'spiral', 75, "A large spiral hidden behind the Milky Way's dust"),
  g('MAFFEI1', 'Maffei 1', ['maffei 1'], 39.15, 59.65, 9.8, 'elliptical', 40, 'A giant elliptical galaxy hidden behind the Milky Way'),
  g('NGC2403', 'NGC 2403', ['ngc 2403'], 114.21, 65.6, 10, 'spiral', 50, 'A spiral in the M81 group'),
  g('NGC4258', 'M106', ['m106', 'ngc 4258'], 184.74, 47.3, 23.7, 'spiral', 135, 'Its black hole gave a clean measurement of cosmic distance'),
  g('CENA', 'Centaurus A', ['centaurus a', 'cen a', 'ngc 5128'], 201.37, -43.02, 13, 'radio galaxy', 60, 'A galaxy with a dark dust lane and a roaring black hole'),
  g('M83', 'Southern Pinwheel', ['m83', 'southern pinwheel', 'ngc 5236'], 204.25, -29.87, 14.7, 'barred spiral', 55, 'A barred spiral with many recent supernovae'),
  g('M94', "Croc's Eye (M94)", ['m94', 'croc eye', 'crocs eye', 'ngc 4736'], 192.72, 41.12, 16, 'spiral', 50, 'A spiral with a bright inner ring of new stars'),
  g('M64', 'Black Eye Galaxy', ['m64', 'black eye galaxy', 'ngc 4826'], 194.18, 21.68, 17, 'spiral', 54, 'A dark band of dust across its bright core'),
  g('M101', 'Pinwheel Galaxy', ['m101', 'pinwheel', 'pinwheel galaxy', 'ngc 5457'], 210.8, 54.35, 21, 'spiral', 170, 'A big, face-on spiral with lopsided arms'),
  g('NGC6946', 'Fireworks Galaxy', ['fireworks galaxy', 'ngc 6946'], 308.72, 60.15, 22, 'spiral', 40, 'Ten supernovae seen in a century'),
  g('M51', 'Whirlpool Galaxy', ['m51', 'whirlpool', 'whirlpool galaxy', 'ngc 5194'], 202.47, 47.2, 23, 'spiral', 76, 'The first galaxy seen to have spiral arms, tugged by a smaller companion'),
  g('NGC4631', 'Whale Galaxy', ['whale galaxy', 'ngc 4631'], 190.53, 32.54, 25, 'spiral', 130, 'An edge-on spiral shaped like a whale'),
  g('M63', 'Sunflower Galaxy', ['m63', 'sunflower galaxy', 'ngc 5055'], 198.96, 42.03, 29, 'spiral', 98, 'A spiral with many short, flocculent arms'),
  g('M104', 'Sombrero Galaxy', ['m104', 'sombrero', 'sombrero galaxy', 'ngc 4594'], 190.0, -11.62, 29, 'spiral', 50, 'A bright bulge and a dark dust ring like a hat'),
  g('NGC891', 'NGC 891', ['ngc 891'], 35.64, 42.35, 30, 'spiral', 100, 'An edge-on spiral showing its dust lanes'),
  g('M74', 'Phantom Galaxy', ['m74', 'phantom galaxy', 'ngc 628'], 24.17, 15.78, 32, 'spiral', 95, 'A near-perfect face-on spiral'),
  g('NGC3115', 'Spindle Galaxy', ['spindle galaxy', 'ngc 3115'], 151.31, -7.72, 32, 'lenticular', 50, 'A lens-shaped galaxy with a huge central black hole'),
  g('M65', 'M65', ['m65', 'ngc 3623'], 169.73, 13.09, 35, 'spiral', 100, 'Part of the Leo Triplet'),
  g('M66', 'M66', ['m66', 'ngc 3627'], 170.06, 12.99, 36, 'spiral', 100, 'Part of the Leo Triplet, stretched by its neighbours'),
  g('NGC4565', 'Needle Galaxy', ['needle galaxy', 'ngc 4565'], 189.09, 25.99, 42, 'spiral', 130, 'A spiral seen exactly edge-on'),
  g('NGC4038', 'Antennae Galaxies', ['antennae', 'antennae galaxies', 'ngc 4038', 'ngc 4039'], 180.47, -18.87, 45, 'merger', 100, 'Two galaxies colliding right now'),
  g('NGC7331', 'NGC 7331', ['ngc 7331'], 339.27, 34.42, 45, 'spiral', 130, 'A twin of the Milky Way seen from a tilt'),
  g('M77', 'Cetus A (M77)', ['m77', 'ngc 1068'], 40.67, -0.01, 47, 'spiral', 100, 'A galaxy with a very active, dust-wrapped black hole'),
  // the Virgo Cluster, about 54 million light-years away
  g('M87', 'Virgo A (M87)', ['m87', 'virgo a', 'ngc 4486'], 187.71, 12.39, 53.5, 'elliptical', 120, 'A giant whose black hole was the first ever imaged'),
  g('M49', 'M49', ['m49', 'ngc 4472'], 187.44, 8.0, 56, 'elliptical', 157, 'The brightest galaxy of the Virgo Cluster'),
  g('M60', 'M60', ['m60', 'ngc 4649'], 190.92, 11.55, 54, 'elliptical', 120, 'A giant elliptical next to a small spiral'),
  g('M84', 'M84', ['m84', 'ngc 4374'], 186.27, 12.89, 60, 'lenticular', 100, 'A heart of the Virgo Cluster'),
  g('M86', 'M86', ['m86', 'ngc 4406'], 186.55, 12.95, 52, 'lenticular', 100, 'Falling towards the middle of the Virgo Cluster'),
  g('M100', 'M100', ['m100', 'ngc 4321'], 185.73, 15.82, 55, 'spiral', 107, 'A grand-design spiral in the Virgo Cluster'),
  g('M99', 'M99', ['m99', 'ngc 4254'], 184.71, 14.42, 50, 'spiral', 90, 'A lopsided spiral in the Virgo Cluster'),
  g('M61', 'M61', ['m61', 'ngc 4303'], 185.48, 4.47, 52, 'spiral', 100, 'A spiral rich in supernovae'),
  g('NGC1300', 'NGC 1300', ['ngc 1300'], 49.92, -19.41, 61, 'barred spiral', 110, 'A textbook barred spiral'),
  g('NGC1365', 'Great Barred Spiral', ['great barred spiral', 'ngc 1365'], 53.4, -36.14, 56, 'barred spiral', 200, 'One of the largest barred spirals nearby'),
  g('NGC1399', 'Fornax Cluster (NGC 1399)', ['fornax cluster', 'ngc 1399'], 54.62, -35.45, 62, 'cluster', 150, 'The heart of the Fornax Cluster'),
  // farther out
  g('NGC1275', 'Perseus A (NGC 1275)', ['perseus a', 'perseus cluster', 'ngc 1275'], 49.95, 41.51, 237, 'radio galaxy', 130, 'The giant at the middle of the Perseus Cluster, with filaments of glowing gas'),
  g('STEPHAN', "Stephan's Quintet", ['stephans quintet', 'stephan quintet'], 339.0, 33.96, 290, 'cluster', 200, 'A tight group of galaxies pulling on each other'),
  g('COMA', 'Coma Cluster', ['coma cluster', 'abell 1656'], 194.95, 27.98, 320, 'cluster', 4000, 'A swarm of thousands of galaxies'),
  g('CARTWHEEL', 'Cartwheel Galaxy', ['cartwheel galaxy'], 9.42, -33.72, 500, 'ring', 150, 'A ring of new stars after a head-on collision'),
  g('HOAG', "Hoag's Object", ['hoags object'], 229.35, 21.59, 600, 'ring', 120, 'A ring galaxy with a yellow core and a blue ring'),
  g('CYGNUS-A', 'Cygnus A', ['cygnus a'], 299.87, 40.73, 760, 'radio galaxy', 300, 'One of the strongest radio sources in the sky'),
  g('IC1101', 'IC 1101', ['ic 1101'], 227.73, 5.74, 1040, 'elliptical', 4000, 'One of the largest galaxies known'),
  g('3C273', '3C 273', ['3c 273', 'quasar'], 187.28, 2.05, 2400, 'quasar', 1, 'The first quasar identified: a black hole outshining its whole galaxy'),
  g('JADES-Z14', 'JADES-GS-z14-0', ['jades', 'jades gs z14 0', 'most distant galaxy'], 53.08, -27.85, 13500, 'dwarf', 1.6, 'Among the earliest galaxies ever seen: its light left about 290 million years after the Big Bang'),
]

export const GALAXY_BY_ID: ReadonlyMap<string, Galaxy> = new Map(GALAXIES.map((x) => [x.id, x]))
