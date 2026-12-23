/**
 * Real sky-survey pictures at the position of any catalogued star, planet-host star or galaxy, fetched on request from CDS (Strasbourg)'s
 * hips2fits service. The browser loads the picture straight from CDS (the page's policy allows exactly that host), so nothing is stored here.
 * Three whole-sky surveys: optical (DSS2), near-infrared (2MASS) and mid-infrared (WISE). Not for solar-system bodies, which move.
 */
import type { RealPoint } from './measure.ts'

export const SKY_HOST = 'https://alasky.cds.unistra.fr' as const

export type SkyBand = 'optical' | 'near-ir' | 'mid-ir'

export interface BandInfo { id: SkyBand; label: string; hips: string; survey: string; credit: string }

export const BANDS: readonly BandInfo[] = [
  { id: 'optical', label: 'Optical', hips: 'CDS/P/DSS2/color', survey: 'Digitized Sky Survey (DSS2), colour',
    credit: 'The Digitized Sky Surveys were produced at the Space Telescope Science Institute under U.S. Government grant NAG W-2166. They are based on photographic data from the Oschin Schmidt Telescope on Palomar Mountain and the UK Schmidt Telescope.' },
  { id: 'near-ir', label: 'Near infrared', hips: 'CDS/P/2MASS/color', survey: 'Two Micron All Sky Survey (2MASS), colour',
    credit: 'The Two Micron All Sky Survey is a joint project of the University of Massachusetts and IPAC/Caltech, funded by NASA and the National Science Foundation.' },
  { id: 'mid-ir', label: 'Mid infrared', hips: 'CDS/P/allWISE/color', survey: 'AllWISE (Wide-field Infrared Survey Explorer), colour',
    credit: 'The Wide-field Infrared Survey Explorer is a joint project of UCLA and JPL/Caltech, funded by NASA.' },
]

export const SERVICE_CREDIT = 'Pictures delivered by the hips2fits service of the Centre de Données astronomiques de Strasbourg (CDS).'

/** Which things get a sky picture: fixed objects with a direction on the sky (not planets and moons, which move). */
export const hasSky = (p: RealPoint | null | undefined): p is RealPoint & { ra: number; dec: number } =>
  !!p && p.ra != null && p.dec != null && (p.kind === 'star' || p.kind === 'host' || p.kind === 'exoplanet' || p.kind === 'galaxy') && p.distLy != null && p.distLy > 0

/** The apparent size of an object in arc-minutes, from its real size (thousand light-years) and distance (million light-years). */
export const angularSizeArcmin = (klyAcross: number, mlyAway: number): number => ((klyAcross / 1000) / mlyAway) * (180 / Math.PI) * 60

export const FOV_MIN_ARCMIN = 1
export const FOV_MAX_ARCMIN = 300
export const clampFov = (arcmin: number): number => Math.min(FOV_MAX_ARCMIN, Math.max(FOV_MIN_ARCMIN, arcmin))

/** Stars brighter than about 3.5th magnitude saturate the survey plates: the picture is mostly glare round them. */
export const BRIGHT_MAG = 3.5
export const saturates = (magnitude: number | null | undefined): boolean => magnitude != null && magnitude < BRIGHT_MAG

/** A sensible first field of view (arc-minutes across): a galaxy about two and a half times its size, a star's neighbourhood 15′ wide (45′ for a star bright enough to glare). */
export function defaultFovArcmin(kind: RealPoint['kind'], sizeArcmin?: number | null, magnitude?: number | null): number {
  if (kind === 'galaxy') return clampFov(sizeArcmin != null && sizeArcmin > 0 ? Math.max(4, sizeArcmin * 2.5) : 10)
  return saturates(magnitude) ? 45 : 15
}

/** The address of the picture: a square of `fovArcmin` across centred on (ra, dec) in degrees, `px` pixels wide. */
export function skyUrl(ra: number, dec: number, fovArcmin: number, band: SkyBand, px = 512): string {
  const b = BANDS.find((x) => x.id === band) ?? BANDS[0]
  const q = new URLSearchParams({ hips: b.hips, width: String(px), height: String(px), fov: (clampFov(fovArcmin) / 60).toFixed(5), projection: 'TAN', coordsys: 'icrs',
    ra: ra.toFixed(5), dec: dec.toFixed(5), format: 'jpg' })
  return `${SKY_HOST}/hips-image-services/hips2fits?${q.toString()}`
}

/** A link to explore the same place in the Aladin Lite sky viewer. */
export function aladinUrl(ra: number, dec: number, fovArcmin: number, band: SkyBand): string {
  const b = BANDS.find((x) => x.id === band) ?? BANDS[0]
  const q = new URLSearchParams({ target: `${ra.toFixed(5)} ${dec >= 0 ? '+' : ''}${dec.toFixed(5)}`, fov: (clampFov(fovArcmin) / 60).toFixed(4), survey: b.hips })
  return `https://aladin.cds.unistra.fr/AladinLite/?${q.toString()}`
}

/** "20′" or "2.5°" for a field of view. */
export const formatFov = (arcmin: number): string => (arcmin >= 60 ? `${+(arcmin / 60).toFixed(1)}°` : `${Math.round(arcmin * 10) / 10}′`)
