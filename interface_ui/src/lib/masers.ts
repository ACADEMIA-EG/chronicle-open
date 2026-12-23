/**
 * The measured spiral-arm tracers: about 200 young star-forming regions whose distances were measured directly by radio interferometry
 * (Reid et al. 2019, ApJ 885, 131; scripts/build_masers.py). Each carries the catalogue's own arm label; we group those labels into the
 * familiar arms. Distance is 1 / parallax, so the farthest ones are the least certain (the table gives no per-source uncertainty).
 */
import raw from '../data/masers.json' with { type: 'json' }
import { galacticFromLB, type MapStar } from './galaxymap.ts'

export interface ArmFamily { name: string; color: string; codes: readonly string[] }

/** The catalogue's arm codes, grouped (our reading of the codes: near/far segments of one arm are put together). */
export const ARM_FAMILIES: readonly ArmFamily[] = [
  { name: 'Perseus', color: '#ff7b7b', codes: ['Per'] },
  { name: 'Sagittarius', color: '#6ed0ff', codes: ['SgN', 'SgF'] },
  { name: 'Scutum-Centaurus', color: '#ffd166', codes: ['ScN', 'ScF', 'CtN', 'CrN'] },
  { name: 'Norma', color: '#c792ea', codes: ['Nor'] },
  { name: 'Outer', color: '#7fe0a8', codes: ['Out', 'OSC'] },
  { name: 'Local (Orion) arm', color: '#ff9d5c', codes: ['Loc', 'LoS'] },
  { name: 'Other segments', color: '#9aa7c2', codes: ['3kN', '3kF', 'GC', 'Con', 'AqS', '???'] },
]

export const familyOf = (code: string): ArmFamily => ARM_FAMILIES.find((f) => f.codes.includes(code)) ?? ARM_FAMILIES[ARM_FAMILIES.length - 1]

const ROWS = (raw as unknown as { rows: Array<[string, number, number, number, string]> }).rows

/** Distance in light-years from a parallax in milliarcseconds (1 / parallax is in kiloparsecs). */
export const distanceLy = (parallaxMas: number): number => (1 / parallaxMas) * 1000 * 3.26156   // 3.26156 light-years to the parsec

export const MASER_COUNT = ROWS.length

/** The tracers as map points (galaxy-centred frame). */
export function masersAsPoints(): MapStar[] {
  const seen = new Map<string, number>()
  return ROWS.map(([name, l, b, plx, code]) => {
    const f = familyOf(code)
    const d = distanceLy(plx)
    const n = (seen.get(name) ?? 0) + 1                     // a source measured twice (G123.06-06.30) keeps both measurements
    seen.set(name, n)
    return { id: n > 1 ? `${name}#${n}` : name, name, kind: 'maser', color: f.color, p: galacticFromLB(l, b, d), distLy: d, l, b, arm: f.name }
  })
}

export const SOURCE = (raw as unknown as { source: string }).source
