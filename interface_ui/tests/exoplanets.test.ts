import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MEASURED, classify, findExo, orbitRadius, parseExoplanets, planetBlurb, planetOffset, planetRows, waterZone, type ExoPlanet } from '../src/lib/exoplanets.ts'

const data = parseExoplanets(JSON.parse(readFileSync(new URL('../src/data/exoplanets.json', import.meta.url), 'utf8')))
const planet = (name: string) => data.planets.find((p) => p.name === name) as ExoPlanet

test('the archive snapshot is big, positioned and grouped by star', () => {
  assert.ok(data.planets.length > 5000 && data.hosts.length > 3500)
  for (const p of data.planets) assert.ok(p.ra >= 0 && p.ra < 360 && p.dec >= -90 && p.dec <= 90 && p.ly > 0, p.name)
  assert.ok(data.byId.get('EXO-TRAPPIST-1')!.planets.length >= 7)
})

test('well-known worlds are classified sensibly (as estimates)', () => {
  assert.equal(classify(planet('TRAPPIST-1 e')).kind, 'rocky')
  assert.equal(classify(planet('HD 209458 b')).kind, 'hot-jupiter')
  assert.equal(classify(planet('55 Cnc e')).kind, 'super-earth') // dense (6.7 g/cm3): a rock-and-lava world, not a gas planet
  assert.equal(classify(planet('Kepler-186 f')).kind, 'rocky') // 1.17 Earth-widths
  assert.equal(classify({ ...planet('HD 209458 b'), radius: 4, density: null, mass: 20 }).kind, 'ice-giant')
  assert.equal(classify({ ...planet('HD 209458 b'), radius: null, mass: 1 }).kind, 'rocky') // falls back on the mass
  assert.equal(classify({ ...planet('HD 209458 b'), radius: null, mass: null }).kind, 'unknown')
})

test('liquid water is an estimate from the heat received, and giants have no surface', () => {
  assert.equal(waterZone(planet('TRAPPIST-1 e')), 'possible')
  assert.equal(waterZone(planet('TRAPPIST-1 b')), 'too-hot')
  assert.equal(waterZone(planet('TRAPPIST-1 h')), 'too-cold')
  assert.equal(waterZone({ ...planet('HD 209458 b'), insol: 1.0 }), 'giant-in-zone')
  assert.equal(waterZone({ ...planet('HD 209458 b'), insol: null, eqt: null }), 'unknown')
})

test('measured air is kept apart from estimates', () => {
  assert.ok(planetBlurb(planet('WASP-39 b')).includes('MEASURED air: carbon dioxide'))
  assert.ok(!planetBlurb(planet('TRAPPIST-1 e')).includes('MEASURED'))
  assert.ok(planetBlurb(planet('TRAPPIST-1 e')).includes('an estimate, not a measurement'))
  for (const name of Object.keys(MEASURED)) assert.ok(data.planets.some((p) => p.name === name), `${name} is in the archive`)
})

test('names find planets and stars however they are typed', () => {
  assert.equal(findExo(data, 'trappist 1 e')?.planet?.name, 'TRAPPIST-1 e')
  assert.equal(findExo(data, 'Kepler-186 f')?.host.name, 'Kepler-186')
  assert.equal(findExo(data, 'proxima cen')?.planet, null)
  assert.equal(findExo(data, 'proxima centauri b')?.planet?.name, 'Proxima Cen b')
  assert.equal(findExo(data, 'mars'), null)
})

test('orbits are compressed but ordered, and the card has the facts', () => {
  assert.ok(orbitRadius(0.02) < orbitRadius(0.2) && orbitRadius(0.2) < orbitRadius(2) && orbitRadius(2) < orbitRadius(30) && orbitRadius(30) < 3)
  const a = planetOffset(planet('TRAPPIST-1 b'), 0), b = planetOffset(planet('TRAPPIST-1 b'), 1)
  assert.ok(Math.hypot(a.x, a.z) > 0 && (a.x !== b.x || a.z !== b.z))
  const rows = Object.fromEntries(planetRows(planet('TRAPPIST-1 e')))
  assert.ok(rows['Kind (estimate)'] && rows['Distance'].includes('light-years') && rows['Found'].includes('transit'))
})
