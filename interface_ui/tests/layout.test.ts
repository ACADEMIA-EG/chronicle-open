import test from 'node:test'
import assert from 'node:assert/strict'
import { sceneShift } from '../src/lib/layout.ts'

test('nothing in the way: the scene stays exactly centred', () => {
  assert.deepEqual(sceneShift(965, 261, 0, 74, {}), { x: 0, y: 0 })
  assert.deepEqual(sceneShift(965, 261, 0, 74, { card: null, sheetTop: null }), { x: 0, y: 0 })
})

test('a card at the left pushes the centre to the middle of the free area on its right (and closing it brings the scene back)', () => {
  const s = sceneShift(965, 261, 0, 74, { card: { right: 312, bottom: 250, width: 300 } })
  assert.equal(s.x, (312 + 8) / 2)  // the middle of x = 320 .. 965 sits 160 px right of the canvas centre
  assert.equal(s.y, 0)
  assert.deepEqual(sceneShift(965, 261, 0, 74, { card: null }), { x: 0, y: 0 })
})

test('a full-width card on a phone pushes the scene down below it', () => {
  const s = sceneShift(375, 600, 0, 100, { card: { right: 363, bottom: 330, width: 351 } })
  assert.equal(s.x, 0)
  assert.equal(s.y, (330 - 100 + 8) / 2)
})

test('an open bottom sheet pushes the scene up into the visible part', () => {
  const s = sceneShift(375, 700, 0, 0, { sheetTop: 400 })
  assert.equal(s.x, 0)
  assert.equal(s.y, 400 / 2 - 700 / 2)  // centre of the strip above the sheet (y = 200) minus the canvas centre (350)
  assert.equal(sceneShift(375, 700, 0, 0, { sheetTop: 100 }).y, (700 * 0.3) / 2 - 700 / 2) // never squeezed below 30% of the height
})

test('a card plus a sheet combine', () => {
  const s = sceneShift(375, 700, 0, 0, { card: { right: 363, bottom: 150, width: 351 }, sheetTop: 500 })
  assert.equal(s.y, (158 + 500) / 2 - 350)
})
