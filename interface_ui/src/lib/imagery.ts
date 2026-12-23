/**
 * Real NASA pictures for the objects we can show: a short, hand-picked list (scripts/build_imagery.py), each with its credit, the NASA page
 * it came from and one plain line on what KIND of picture it is (a photograph, a radar map, a mosaic, false colour). The files are shown straight
 * from NASA's image servers; nothing is stored here. There is none for exoplanets (nobody has pictured one's surface) and none for most stars.
 */
import raw from '../data/imagery.json' with { type: 'json' }

export interface ObjectImage {
  nasaId: string
  title: string
  /** One plain line on what kind of picture this is (written by hand from NASA's description). */
  note: string
  credit: string
  date: string
  small: string
  medium: string
  large: string
  /** The picture's own page in the NASA Image and Video Library. */
  page: string
}

/** The only host pictures may come from: the page's Content-Security-Policy lists exactly these (a test checks). */
export const IMAGE_HOSTS = ['https://images-assets.nasa.gov'] as const

const IMAGES = (raw as unknown as { images: Record<string, ObjectImage> }).images

/** The picture for an object id (a registry id like MARS or IO, a galaxy id like GAL-M31), or null when there is none. */
export function imageFor(id: string | null | undefined): ObjectImage | null {
  return id ? IMAGES[id.toUpperCase()] ?? null : null
}

export const IMAGE_COUNT = Object.keys(IMAGES).length
export const IMAGE_IDS: readonly string[] = Object.keys(IMAGES)

/** "Credit: NASA/JPL · NASA Image and Video Library", the line shown under every picture. */
export const creditLine = (img: ObjectImage): string => `Credit: ${img.credit} · NASA Image and Video Library`

/** "5 Mar 2012" from the manifest's ISO date. */
export function prettyDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return iso
  return `${Number(m[3])} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1]} ${m[1]}`
}
