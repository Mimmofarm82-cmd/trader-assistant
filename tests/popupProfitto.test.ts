import { test } from 'node:test'
import assert from 'node:assert/strict'
import { profittoVendita } from '../src/lib/riassuntoProfitto.ts'

test('profitto della vendita: incasso meno tassa e broker, meno costo con il suo broker', () => {
  // 10 pezzi venduti a 100, comprati a 80; tassa 4%, broker 2%
  // 10 × (100 × 0,94 − 80 × 1,02) = 10 × (94 − 81,6) = 124
  const p = profittoVendita(10, 100, 80, { vendita: 0.04, broker: 0.02 })
  assert.ok(p !== null && Math.abs(p - 124) < 1e-9)
  // in perdita: il segno resta negativo
  assert.ok((profittoVendita(1, 80, 80, { vendita: 0.04, broker: 0.02 }) ?? 0) < 0)
})

test('profitto della vendita: senza prezzo d’acquisto non diventa zero', () => {
  assert.equal(profittoVendita(10, 100, undefined, { vendita: 0.04, broker: 0.02 }), null)
  assert.equal(profittoVendita(0, 100, 80, { vendita: 0.04, broker: 0.02 }), null)
})
