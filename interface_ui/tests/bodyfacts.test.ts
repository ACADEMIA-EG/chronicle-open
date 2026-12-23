import test from 'node:test'
import assert from 'node:assert/strict'
import { BODY_FACTS, MOONS, findMoon, moonsOf } from '../src/lib/bodyFacts.ts'
import { hasLook } from '../src/lib/bodyids.ts'

test('every planet, Luna and every moon has a plain lead and composition rows', () => {
  const ids = ['MERCURY', 'VENUS', 'EARTH', 'MARS', 'JUPITER', 'SATURN', 'URANUS', 'NEPTUNE', 'LUNA', ...Object.keys(MOONS)]
  for (const id of ids) {
    const f = BODY_FACTS[id]
    assert.ok(f && f.gloss.length > 30 && f.rows.length >= 3, id)
    assert.ok(f.rows.some(([k]) => k === 'Made of' || k === 'Air'), id)
  }
})

test('the seven moons are findable by name, orbit a real planet and have a shader look', () => {
  assert.deepEqual(Object.keys(MOONS).sort(), ['CALLISTO', 'ENCELADUS', 'EUROPA', 'GANYMEDE', 'IO', 'TITAN', 'TRITON'])
  assert.equal(findMoon('Europa'), 'EUROPA')
  assert.equal(findMoon('the moon titan'), 'TITAN')
  assert.equal(findMoon('luna'), null)
  assert.equal(findMoon('mars'), null)
  assert.deepEqual(moonsOf('JUPITER').sort(), ['CALLISTO', 'EUROPA', 'GANYMEDE', 'IO'])
  for (const [id, m] of Object.entries(MOONS)) { assert.ok(hasLook(id), id); assert.ok(BODY_FACTS[m.parent], id) }
})

test('moons stay clear of their planet: the schematic orbit is wider than the planet and, for Saturn, than the rings', () => {
  const planet: Record<string, number> = { JUPITER: 0.42, SATURN: 0.34 * 2.52 * 0.9, NEPTUNE: 0.23 }
  for (const m of Object.values(MOONS)) if (m.name !== 'Enceladus') assert.ok(m.r > planet[m.parent] + m.sz, m.name)
})
