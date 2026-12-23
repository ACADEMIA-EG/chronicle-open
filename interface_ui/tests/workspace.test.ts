import test from 'node:test'
import assert from 'node:assert/strict'
import { ALL_ON, DEFAULT_STATE, LAYER_GROUPS, NO_INSTRUMENTS, PRESETS, applyPreset, layerOfNode, parseState, presetMatches } from '../src/lib/workspace.ts'
import { PLANET_CFG, REAL_AU } from '../src/lib/planets.ts'

test('every layer key is described exactly once and every preset names real layers', () => {
  const keys = LAYER_GROUPS.flatMap((g) => g.items.map((i) => i.key)).sort()
  assert.deepEqual(keys, Object.keys(ALL_ON).sort())
  for (const p of PRESETS) for (const k of Object.keys(p.layers)) assert.ok(k in ALL_ON, `${p.name}: ${k}`)
})

test('a preset changes only what it names, and can be recognised afterwards', () => {
  const deep = PRESETS.find((p) => p.name === 'Deep space')!
  const { layers, instruments } = applyPreset(deep, ALL_ON, NO_INSTRUMENTS)
  assert.equal(layers.planets, false); assert.equal(layers.exoplanets, true); assert.equal(layers.quakes, true) // Earth layers untouched
  assert.equal(instruments.skyGrid, true); assert.equal(instruments.axes, false)
  assert.ok(presetMatches(deep, layers)); assert.ok(!presetMatches(deep, ALL_ON))
})

test('scene node ids map to their layer', () => {
  assert.equal(layerOfNode('SOL'), 'sun'); assert.equal(layerOfNode('mars'), 'planets'); assert.equal(layerOfNode('EUROPA'), 'moons')
  assert.equal(layerOfNode('LUNA'), 'moons'); assert.equal(layerOfNode('ISS'), 'spacecraft'); assert.equal(layerOfNode('SIRIUS'), null)
})

test('saved state is read defensively', () => {
  assert.deepEqual(parseState(null), DEFAULT_STATE)
  assert.deepEqual(parseState('{broken'), DEFAULT_STATE)
  const s = parseState(JSON.stringify({ layers: { planets: false, nonsense: true }, instruments: { axes: true, axesFrame: 'ecliptic' }, shells: { GEO: false }, groupsOff: ['STARLINK', 7] }))
  assert.equal(s.layers.planets, false); assert.equal(s.layers.sun, true); assert.equal((s.layers as unknown as Record<string, unknown>).nonsense, undefined)
  assert.equal(s.instruments.axes, true); assert.equal(s.instruments.axesFrame, 'ecliptic'); assert.equal(s.shells.GEO, false); assert.equal(s.shells.LEO, true)
  assert.deepEqual(s.groupsOff, ['STARLINK'])
})

test('planet rings: schematic radii grow with the real distances, in the same order', () => {
  const names = Object.keys(PLANET_CFG)
  for (let i = 1; i < names.length; i++) { assert.ok(PLANET_CFG[names[i]].r > PLANET_CFG[names[i - 1]].r); assert.ok(REAL_AU[names[i]] > REAL_AU[names[i - 1]]) }
  assert.equal(REAL_AU.EARTH, 1)
})

test('no preset looks "active" on a fresh workspace', () => {
  for (const p of PRESETS) assert.ok(!presetMatches(p, DEFAULT_STATE.layers), p.name)
})
