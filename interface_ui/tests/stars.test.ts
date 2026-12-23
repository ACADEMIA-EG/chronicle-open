import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ASTERISMS, buildCatalog, drift } from '../src/lib/stars.ts'

const rows = JSON.parse(readFileSync(new URL('../src/data/stars.json', import.meta.url), 'utf8')).rows
const cat = buildCatalog(rows)

const sepArcsec = (a: [number, number], b: [number, number]) => {
  const r = Math.PI / 180
  const c = Math.sin(a[1] * r) * Math.sin(b[1] * r) + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.cos((a[0] - b[0]) * r)
  return (Math.acos(Math.min(1, c)) * 3600) / r
}

test('catalogue has the bright stars with stable ids', () => {
  assert.ok(cat.stars.length > 1500)
  assert.equal(cat.byId.get('SIRIUS')?.designation, 'Alp CMa')
  assert.ok(cat.byId.get('CIH'), 'Gamma Cassiopeiae is "Cih" in HYG')
  assert.equal(new Set(cat.stars.map((s) => s.id)).size, cat.stars.length, 'ids are unique')
})

test('every asterism star exists in the catalogue', () => {
  for (const a of ASTERISMS) for (const [p, q] of a.lines) {
    assert.ok(cat.byId.has(p), `${a.name}: ${p}`)
    assert.ok(cat.byId.has(q), `${a.name}: ${q}`)
  }
})

test('lookup by name, designation and HIP number', () => {
  const sirius = cat.byId.get('SIRIUS')
  assert.equal(cat.lookup('sirius'), sirius)
  assert.equal(cat.lookup('alp cma'), sirius)
  assert.equal(cat.lookup(`HIP ${sirius!.hip}`), sirius)
  assert.equal(cat.lookup('not a star'), undefined)
})

test('drift: none at the epoch, proper-motion-sized elsewhere', () => {
  const s = cat.byId.get('SIRIUS')!
  assert.deepEqual(drift(s.ra, s.dec, s.pmra, s.pmdec, 2000), [s.ra, s.dec])
  const total = Math.hypot(s.pmra, s.pmdec) / 1000 // arcsec/yr
  const moved = sepArcsec([s.ra, s.dec], drift(s.ra, s.dec, s.pmra, s.pmdec, 3000))
  assert.ok(Math.abs(moved - total * 1000) < 2, `moved ${moved}″`)
  const back = sepArcsec([s.ra, s.dec], drift(s.ra, s.dec, s.pmra, s.pmdec, -1000))
  assert.ok(Math.abs(back - total * 3000) < 5, `moved ${back}″`)
})

test('drift stays sane at the pole', () => {
  const p = cat.byId.get('POLARIS')!
  const [ra, dec] = drift(p.ra, p.dec, p.pmra, p.pmdec, 15000)
  assert.ok(ra >= 0 && ra < 360 && dec < 90 && dec > 80)
  assert.ok(sepArcsec([p.ra, p.dec], [ra, dec]) < 60 * 60, 'moves well under a degree in 13,000 years')
})
