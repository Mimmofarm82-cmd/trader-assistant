import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fontiIndietro, leggiRevisione, segnaLettura } from '../src/lib/revisione.ts'

const M = 60_000

test('fonti lette in momenti lontani vengono segnalate', () => {
  const t0 = Date.parse('2026-12-06T10:00:00Z')
  assert.deepEqual(fontiIndietro({ saldo: t0, ordini: t0 - 5 * M, storico: t0 - 10 * M }, 30 * M), [])
  assert.deepEqual(fontiIndietro({ saldo: t0, ordini: t0 - 60 * M, storico: t0 - 10 * M }, 30 * M), ['ordini'])
  assert.deepEqual(fontiIndietro({ saldo: t0, ordini: null, storico: t0 - 3 * 60 * M }, 30 * M), ['storico'])
  assert.deepEqual(fontiIndietro({ saldo: t0 }, 30 * M), []) // una fonte sola: niente da confrontare
})

test('ogni lettura cambia la revisione condivisa e ricorda se lo storico è completo', () => {
  const prima = leggiRevisione().versione
  segnaLettura('ordini', 1000)
  segnaLettura('storico', 2000, false)
  const r = leggiRevisione()
  assert.equal(r.versione, prima + 2)
  assert.equal(r.ordini, 1000)
  assert.equal(r.storico, 2000)
  assert.equal(r.storicoCompleto, false)
})
