/** The OpenNGC galaxy survey (CC-BY-SA 4.0): ~3,300 bright galaxies beyond the named ones, parsed into the same shape as `data/galaxies.ts`. */
import { GALAXY_BY_ID, type Galaxy, type GalaxyKind } from '../data/galaxies.ts'

export interface NgcRaw {
  kinds: string[]
  how: string[]
  cols: string[]
  rows: Array<Array<string | number | null>>
}
export interface NgcData {
  galaxies: Galaxy[]
  byId: Map<string, Galaxy>
  index: Map<string, Galaxy>
}

const compact = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '')
const A_AN: Record<string, string> = { spiral: 'A spiral', 'barred spiral': 'A barred spiral', elliptical: 'An elliptical', lenticular: 'A lens-shaped', irregular: 'An irregular' }

export function parseNgc(raw: NgcRaw): NgcData {
  const col = Object.fromEntries(raw.cols.map((c, i) => [c, i]))
  const galaxies: Galaxy[] = []
  const byId = new Map<string, Galaxy>(), index = new Map<string, Galaxy>()
  for (const r of raw.rows) {
    const gid = String(r[col.id])
    const id = `GAL-${gid}`
    if (GALAXY_BY_ID.has(id)) continue
    const des = gid.replace(/^(NGC|IC)/, '$1 ')
    const common = String(r[col.name] || ''), m = Number(r[col.m]) || 0
    const kind = raw.kinds[Number(r[col.kind])] as GalaxyKind
    const how = raw.how[Number(r[col.how])] ?? raw.how[0]
    const g: Galaxy = {
      id, name: common ? `${common} (${des})` : m ? `${des} (M${m})` : des, aliases: [des, ...(common ? [common] : []), ...(m ? [`M${m}`] : [])],
      ra: Number(r[col.ra]), dec: Number(r[col.dec]), mly: Number(r[col.mly]), kind, kly: Number(r[col.kly]),
      note: `${A_AN[kind] ?? 'A'} galaxy from the OpenNGC survey (apparent brightness B ${Number(r[col.bmag]).toFixed(1)}). Its distance is ${how}, so treat it as approximate`,
      pa: r[col.pa] == null ? undefined : Number(r[col.pa]), axis: r[col.axis] == null ? undefined : Number(r[col.axis]), survey: true,
    }
    galaxies.push(g)
    byId.set(id, g)
    for (const a of g.aliases) index.set(compact(a), g)
  }
  return { galaxies, byId, index }
}

/** A survey galaxy named by `text` ("NGC 1365", "ic342", "M88", "Fornax A"), else null. */
export function findNgc(data: NgcData, text: string): Galaxy | null {
  const q = compact(text.replace(/^messier\s*/i, 'm'))
  return q.length >= 2 ? data.index.get(q) ?? null : null
}
