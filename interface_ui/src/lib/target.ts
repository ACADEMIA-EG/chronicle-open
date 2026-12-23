/** Turns the name of something in the catalogues into where the scene should go: which view, and which object to select there. */
import { loadExoplanets } from '../hooks/useExoplanets'
import { loadNgc } from '../hooks/useNgcGalaxies'
import type { EpochId } from '../state'
import { findMoon } from './bodyFacts'
import { findExo, planetId } from './exoplanets'
import { findGalaxy } from './galaxies'
import { findNgc } from './ngc'
import { loadCatalog } from './stars'

const WORLDS: Record<string, string> = { SUN: 'SOL', MOON: 'LUNA', MERCURY: 'MERCURY', VENUS: 'VENUS', EARTH: 'EARTH', MARS: 'MARS', JUPITER: 'JUPITER', SATURN: 'SATURN', URANUS: 'URANUS', NEPTUNE: 'NEPTUNE', LUNA: 'LUNA', SOL: 'SOL' }

export async function resolveTarget(name: string): Promise<{ id: string; epoch: EpochId } | null> {
  const here = (id: string) => ({ id, epoch: 'CURRENT' as const })
  const world = WORLDS[name.trim().toUpperCase().replace(/^THE /, '')]
  if (world) return here(world)
  const moon = findMoon(name)
  if (moon) return here(moon)
  const named = findGalaxy(name)
  if (named) return here(named.id)
  const star = (await loadCatalog().catch(() => null))?.lookup(name)
  if (star) return { id: star.id.toUpperCase(), epoch: 'ANCIENT' }
  const exo = await loadExoplanets().then((d) => findExo(d, name)).catch(() => null)
  if (exo) return here(exo.planet ? planetId(exo.planet.name) : exo.host.id)
  const survey = await loadNgc().then((d) => findNgc(d, name)).catch(() => null)
  return survey ? here(survey.id) : null
}
