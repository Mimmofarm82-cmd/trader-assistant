import test from 'node:test'
import assert from 'node:assert/strict'
import { costruisciLotti, ripartisci, type TransazioneLotto, type VoceRegistroLotto } from '../src/lib/lotti.ts'

let id = 1
const compra = (q: number, p: number, data: string, type = 34): TransazioneLotto => ({
  transaction_id: id++, date: data, type_id: type, quantity: q, unit_price: p, is_buy: true, location_id: 60003760,
})
const vendi = (q: number, p: number, data: string, type = 34): TransazioneLotto => ({
  transaction_id: id++, date: data, type_id: type, quantity: q, unit_price: p, is_buy: false, location_id: 60003760,
})
const tassa = (importo: number, data: string, vendita?: number): VoceRegistroLotto => ({
  id: id++, date: data, ref_type: 'transaction_tax', amount: -importo,
  ...(vendita ? { context_id: vendita, context_id_type: 'market_transaction_id' } : {}),
})

test('ripartisci conserva il totale in centesimi', () => {
  const parti = ripartisci(1000, [1, 1, 1])
  assert.deepEqual(parti, [333, 334, 333])
  assert.equal(parti.reduce((s, x) => s + x, 0), 1000)
  assert.deepEqual(ripartisci(0, [2, 3]), [0, 0])
  assert.deepEqual(ripartisci(5, []), [])
})

test('FIFO: le vendite consumano prima il lotto più vecchio, anche a metà', () => {
  const a = compra(10, 100, '2026-11-01T10:00:00Z')
  const b = compra(10, 200, '2026-11-02T10:00:00Z')
  const v = vendi(15, 300, '2026-11-03T10:00:00Z')
  const c = costruisciLotti([a, b, v], [])
  const la = c.lotti.find((l) => l.id === 'A' + a.transaction_id)!
  const lb = c.lotti.find((l) => l.id === 'A' + b.transaction_id)!
  assert.equal(la.quantitaResidua, 0)
  assert.equal(lb.quantitaResidua, 5)
  assert.equal(la.risultato, 10 * 300 - 1000)
  assert.equal(lb.risultato, 5 * 300 - 1000)
  assert.equal(lb.costoResiduo, 1000)
  assert.equal(c.capitaleImpegnato, 1000)
  assert.equal(c.pezziResidui, 5)
  assert.equal(c.utileRealizzato, 2000 + 500)
})

test('vendite parziali: costi e tasse sommano esattamente al totale del lotto', () => {
  const a = compra(3, 100.01, '2026-11-01T10:00:00Z') // 300,03 ISK: non divisibile in tre parti uguali
  const v1 = vendi(1, 150, '2026-11-02T10:00:00Z')
  const v2 = vendi(1, 150, '2026-11-02T11:00:00Z')
  const v3 = vendi(1, 150, '2026-11-02T12:00:00Z')
  const r = [tassa(1.01, v1.date, v1.transaction_id), tassa(1.01, v2.date, v2.transaction_id), tassa(1.01, v3.date, v3.transaction_id)]
  const c = costruisciLotti([a, v1, v2, v3], r)
  const l = c.lotti[0]
  const costi = l.vendite.reduce((s, v) => s + Math.round(v.costo! * 100), 0)
  assert.equal(costi, 30003)
  const risultati = l.vendite.reduce((s, v) => s + Math.round(v.risultato! * 100), 0)
  assert.equal(risultati, Math.round(l.risultato! * 100))
  assert.equal(Math.round(l.risultato! * 100), 45000 - 30003 - 303)
  assert.equal(l.costoResiduo, 0)
  assert.equal(c.tasseNonAssegnate, 0)
})

test('importazioni ripetute non duplicano i profitti', () => {
  const a = compra(10, 100, '2026-11-01T10:00:00Z')
  const v = vendi(10, 150, '2026-11-02T10:00:00Z')
  const t = tassa(30, v.date, v.transaction_id)
  const una = costruisciLotti([a, v], [t])
  const due = costruisciLotti([a, v, a, v], [t, t])
  assert.equal(due.utileRealizzato, una.utileRealizzato)
  assert.equal(due.utileRealizzato, 500 - 30)
  assert.equal(due.transazioniDoppie, 2)
  assert.equal(due.lotti.length, 1)
})

test('pezzi venduti senza acquisto: niente costo zero, vanno nell\'origine dichiarata', () => {
  const v = vendi(100, 50, '2026-11-02T10:00:00Z', 1230)
  const sconosciuto = costruisciLotti([v], [])
  assert.equal(sconosciuto.utileRealizzato, 0)
  assert.equal(sconosciuto.ricavoSenzaCosto.sconosciuto, 5000)
  assert.equal(sconosciuto.lotti[0].risultato, null)
  assert.equal(sconosciuto.lotti[0].vendite[0].costo, null)

  const estratto = costruisciLotti([v], [], { 1230: 'estratto' })
  assert.equal(estratto.lotti[0].origine, 'estratto')
  assert.equal(estratto.ricavoSenzaCosto.estratto, 5000)
  assert.equal(estratto.utileRealizzato, 0)

  // Un dono non diventa un acquisto a zero: una parte comprata e una no
  const a = compra(10, 40, '2026-11-01T10:00:00Z', 1230)
  const misto = costruisciLotti([a, v], [], { 1230: 'dono' })
  assert.equal(misto.utileRealizzato, 10 * 50 - 400)
  assert.equal(misto.ricavoSenzaCosto.dono, 90 * 50)
})

test('una vendita prima di qualsiasi acquisto non usa il lotto comprato dopo', () => {
  const v = vendi(5, 100, '2026-11-01T10:00:00Z')
  const a = compra(5, 80, '2026-11-02T10:00:00Z')
  const c = costruisciLotti([a, v], [])
  assert.equal(c.ricavoSenzaCosto.sconosciuto, 500)
  assert.equal(c.capitaleImpegnato, 400)
})

test('tasse: riferimento esplicito, stima per orario unico, altrimenti non assegnate', () => {
  const a = compra(10, 100, '2026-11-01T10:00:00Z')
  const v1 = vendi(2, 200, '2026-11-02T10:00:00Z')
  const v2 = vendi(2, 200, '2026-11-02T11:00:00Z')
  const v3 = vendi(2, 200, '2026-11-02T12:00:00Z')
  const v4 = vendi(2, 200, '2026-11-02T12:00:00Z') // stesso secondo di v3: non si sa di chi è
  const r = [
    tassa(8, v1.date, v1.transaction_id),
    tassa(8, v2.date),
    tassa(8, v3.date),
    { id: id++, date: '2026-11-01T10:00:00Z', ref_type: 'brokers_fee', amount: -15 },
    { id: id++, date: '2026-11-02T10:00:00Z', ref_type: 'market_transaction', amount: 400 }, // già nelle transazioni
  ]
  const c = costruisciLotti([a, v1, v2, v3, v4], r)
  const vendite = c.lotti[0].vendite
  assert.equal(vendite[0].tassa, 8)
  assert.equal(vendite[0].tassaStimata, false)
  assert.equal(vendite[1].tassa, 8)
  assert.equal(vendite[1].tassaStimata, true)
  assert.equal(vendite[2].tassa, 0)
  assert.equal(c.tasseNonAssegnate, 8)
  assert.equal(c.tasseStimate, 8)
  assert.equal(c.commissioniNonAssegnate, 15)
  // Il market_transaction del registro non si somma alle transazioni
  assert.equal(c.utileRealizzato, 4 * (400 - 200) - 16)
})

test('una vendita che prende da due lotti divide incasso e tassa senza perdere centesimi', () => {
  const a = compra(1, 100, '2026-11-01T10:00:00Z')
  const b = compra(2, 100, '2026-11-01T11:00:00Z')
  const v = vendi(3, 133.33, '2026-11-02T10:00:00Z')
  const c = costruisciLotti([a, b, v], [tassa(1, v.date, v.transaction_id)])
  const tutte = c.lotti.flatMap((l) => l.vendite)
  assert.equal(tutte.reduce((s, x) => s + Math.round(x.incasso * 100), 0), 39999)
  assert.equal(tutte.reduce((s, x) => s + Math.round(x.tassa * 100), 0), 100)
})
