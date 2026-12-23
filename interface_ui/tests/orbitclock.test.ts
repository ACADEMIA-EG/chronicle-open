import test from 'node:test'
import assert from 'node:assert/strict'
import { stepOrbitTime } from '../src/lib/orbitClock.ts'

test('orbit time only moves while running, and speed changes never make it jump', () => {
  assert.equal(stepOrbitTime(5, 0.016, 'pause'), 5)
  const a = stepOrbitTime(0, 1 / 60, 'fast'), b = stepOrbitTime(0, 1 / 60, 'slow')
  assert.ok(a > b && b > 0)
  assert.ok(Math.abs(a - 0.24 / 60) < 1e-12)                         // 'fast' is the old speed
  assert.ok(Math.abs(stepOrbitTime(2, 1 / 60, 'normal') - 2 - stepOrbitTime(0, 1 / 60, 'normal')) < 1e-12)   // the step does not depend on where the clock is
})

test('a long frame (hidden tab) moves the planets by at most a tenth of a second', () => {
  assert.equal(stepOrbitTime(0, 60, 'fast'), stepOrbitTime(0, 0.1, 'fast'))
  assert.equal(stepOrbitTime(1, -3, 'fast'), 1)
})
