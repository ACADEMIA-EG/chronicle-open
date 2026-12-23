/**
 * The real, catalogued position of whatever is selected in the Space view, as a RealPoint for the workspace ruler and the Inspect tab.
 * Planets come from the registry's heliocentric AU, stars/galaxies/exoplanet systems from their catalogue direction and distance. Moons and
 * spacecraft are placed at their planet's position (their offset is negligible at these scales; the label says so).
 */
import { MOONS } from './bodyFacts.ts'
import { SUN, pointFromHelio, pointFromSky, type RealPoint } from './measure.ts'
import { GALAXY_BY_ID, type Galaxy } from '../data/galaxies.ts'
import type { ExoData } from './exoplanets.ts'
import type { StarCatalog } from './stars.ts'

interface HelioNode { node_id: string; name: string; pos_x_au?: number | null; pos_y_au?: number | null; pos_z_au?: number | null }
export interface RealCtx {
  nodes: readonly HelioNode[]
  stars: Pick<StarCatalog, 'byId'> | null
  exo: Pick<ExoData, 'byId' | 'planetById'> | null
  survey: { byId: ReadonlyMap<string, Galaxy> } | null
}

export function realPointFor(id: string, name: string, ctx: RealCtx): RealPoint | null {
  const u = id.toUpperCase()
  if (u === 'SOL') return SUN
  const helio = (nid: string, label: string, kind: RealPoint['kind']): RealPoint | null => {
    const n = ctx.nodes.find((x) => x.node_id === nid)
    return n && n.pos_x_au != null && n.pos_y_au != null && n.pos_z_au != null ? pointFromHelio(id, label, kind, n.pos_x_au, n.pos_y_au, n.pos_z_au) : null
  }
  if (MOONS[u]) return helio(MOONS[u].parent, name, 'moon')
  if (u === 'LUNA') return helio('EARTH', name, 'moon')
  if (u === 'ISS' || u === 'JWST') return helio('EARTH', name, 'other')
  const planet = helio(u, name, 'planet')
  if (planet) return planet
  const s = ctx.stars?.byId.get(u)
  if (s) return pointFromSky(id, name, 'star', s.ra, s.dec, s.dist)
  const g = GALAXY_BY_ID.get(id) ?? ctx.survey?.byId.get(id)
  if (g) return pointFromSky(id, name, 'galaxy', g.ra, g.dec, g.mly * 1e6)
  const ep = ctx.exo?.planetById.get(id)
  if (ep) return pointFromSky(id, name, 'exoplanet', ep.ra, ep.dec, ep.ly)  // an exoplanet shares its star's position
  const h = ctx.exo?.byId.get(id)
  if (h) return pointFromSky(id, name, 'host', h.ra, h.dec, h.ly)
  return null
}
