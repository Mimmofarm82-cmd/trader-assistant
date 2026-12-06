import assert from 'node:assert/strict'
import { test } from 'node:test'
import { profittoPeriodo } from '../src/lib/riassuntoProfitto.ts'

const tr = (id: number, date: string, type_id: number, quantity: number, unit_price: number, is_buy: boolean) => ({
  transaction_id: id,
  date,
  type_id,
  quantity,
  unit_price,
  is_buy,
})

test('profitto del periodo: vendite meno costo medio, tasse e commissioni del periodo', () => {
  const transazioni = [
    tr(1, '2026-12-01T10:00:00Z', 34, 100, 5, true), // costo medio 5
    tr(2, '2026-12-05T10:00:00Z', 34, 60, 8, false), // +180
    tr(3, '2026-11-01T10:00:00Z', 34, 10, 9, false), // fuori periodo
    tr(4, '2026-12-05T11:00:00Z', 99, 1, 1000, false), // nessun costo noto: non contata
  ]
  const registro = [
    { id: 1, date: '2026-12-05T10:00:00Z', ref_type: 'transaction_tax', amount: -20 },
    { id: 2, date: '2026-12-04T10:00:00Z', ref_type: 'brokers_fee', amount: -10 },
    { id: 3, date: '2026-10-04T10:00:00Z', ref_type: 'brokers_fee', amount: -99 }, // fuori periodo
    { id: 4, date: '2026-12-05T10:00:00Z', ref_type: 'market_transaction', amount: 480 },
  ]
  const p = profittoPeriodo(transazioni, registro, '2026-12-01T00:00:00Z')
  assert.equal(p.netto, 180 - 20 - 10)
  assert.equal(p.vendite, 2)
  assert.equal(p.senzaCosto, 1)
})

test('profitto del periodo: senza vendite è zero, con le sole commissioni è negativo', () => {
  const p = profittoPeriodo([], [{ id: 1, date: '2026-12-05T10:00:00Z', ref_type: 'brokers_fee', amount: -15 }], '2026-12-01T00:00:00Z')
  assert.equal(p.netto, -15)
  assert.equal(p.vendite, 0)
})
