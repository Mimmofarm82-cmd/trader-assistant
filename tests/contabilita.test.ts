import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contabilitaDi, costoProssimiPezzi, costoResiduoMedio, marginiVendite } from '../src/lib/contabilita.ts'
import { costruisciLotti } from '../src/lib/lotti.ts'
import { profittoPeriodo } from '../src/lib/riassuntoProfitto.ts'

const tx = (id: number, giorno: number, quantity: number, unit_price: number, is_buy: boolean, type_id = 34) => ({
  transaction_id: id,
  date: `2026-12-${String(giorno).padStart(2, '0')}T10:00:00Z`,
  type_id,
  quantity,
  unit_price,
  is_buy,
  location_id: 60003760,
})
const DA = '2026-12-01T00:00:00Z'

test('invariante 1: un acquisto successivo non cambia il costo attribuito a una vendita precedente', () => {
  const prima = [tx(1, 1, 10, 100, true), tx(2, 2, 4, 150, false)]
  const dopo = [...prima, tx(3, 3, 10, 999, true), tx(4, 4, 2, 50, true)]
  const a = marginiVendite(contabilitaDi(prima)).get(2)!
  const b = marginiVendite(contabilitaDi(dopo)).get(2)!
  assert.deepEqual([b.coperti, b.costo, b.incassoCoperto], [a.coperti, a.costo, a.incassoCoperto])
  assert.equal(profittoPeriodo(dopo, [], DA).netto, profittoPeriodo(prima, [], DA).netto)
  assert.equal(profittoPeriodo(prima, [], DA).netto, 4 * 50)
})

test('invariante 2: le quantità si conservano (comprati = venduti con costo + residui)', () => {
  const tr = [tx(1, 1, 10, 100, true), tx(2, 2, 3, 120, false), tx(3, 3, 5, 110, true), tx(4, 4, 9, 130, false), tx(5, 5, 6, 130, false)]
  const c = contabilitaDi(tr)
  const comprati = 15
  const venduti = 3 + 9 + 6
  const coperti = [...marginiVendite(c).values()].reduce((s, m) => s + m.coperti, 0)
  assert.equal(coperti + c.pezziResidui, comprati)
  const senza = [...marginiVendite(c).values()].reduce((s, m) => s + m.quantita - m.coperti, 0)
  assert.equal(coperti + senza, venduti)
  assert.equal(senza, 3) // 18 venduti, 15 comprati: 3 senza origine documentata, mai a costo zero
  assert.equal(profittoPeriodo(tr, [], DA).pezziSenzaCosto, 3)
})

test('un pezzo venduto prima del suo acquisto non prende il costo di un acquisto successivo', () => {
  const tr = [tx(1, 1, 2, 200, false), tx(2, 2, 2, 100, true)]
  const p = profittoPeriodo(tr, [], DA)
  assert.equal(p.netto, 0)
  assert.equal(p.pezziSenzaCosto, 2)
  assert.equal(p.ricavoSenzaCosto.sconosciuto, 400)
  // L'origine dichiarata dal giocatore resta separata dal trading
  const estratto = profittoPeriodo(tr, [], DA, costruisciLotti(tr, [], { 34: 'estratto' }))
  assert.equal(estratto.ricavoSenzaCosto.estratto, 400)
  assert.equal(estratto.netto, 0)
})

test('invariante 3: tasse e commissioni contate una volta sola; quelle non attribuibili restano visibili', () => {
  const tr = [tx(1, 1, 10, 100, true), tx(2, 2, 10, 200, false)]
  const registro = [
    { id: 11, date: tr[1].date, ref_type: 'transaction_tax', amount: -80, context_id: 2, context_id_type: 'market_transaction_id' },
    { id: 12, date: '2026-12-02T11:00:00Z', ref_type: 'brokers_fee', amount: -30 },
    { id: 13, date: '2026-12-03T12:00:00Z', ref_type: 'transaction_tax', amount: -7 }, // nessuna vendita a cui attribuirla
  ]
  const p = profittoPeriodo(tr, [...registro, ...registro], DA) // lo stesso registro letto due volte
  assert.equal(p.lordo, 1000)
  assert.equal(p.tasse, 80 + 7)
  assert.equal(p.commissioni, 30)
  assert.equal(p.netto, 1000 - 87 - 30)
  const c = costruisciLotti(tr, registro)
  assert.deepEqual(c.speseNonAssegnate.map((s) => [s.id, s.tipo, s.importo]), [[12, 'commissione', 30], [13, 'tassa', 7]])
  // Spese pagate prima del periodo non entrano
  assert.equal(profittoPeriodo(tr, registro, '2026-12-03T00:00:00Z').commissioni, 0)
})

test('costo FIFO dei prossimi pezzi e costo storico delle scorte', () => {
  const tr = [tx(1, 1, 5, 100, true), tx(2, 2, 3, 300, true), tx(3, 3, 4, 500, false)]
  const c = contabilitaDi(tr)
  // Restano 1 pezzo a 100 e 3 a 300
  assert.deepEqual(costoProssimiPezzi(c, 34, 2), { costo: 100 + 300, coperti: 2 })
  assert.deepEqual(costoProssimiPezzi(c, 34, 10), { costo: 100 + 900, coperti: 4 })
  assert.equal(costoResiduoMedio(c).get(34), 1000 / 4)
})
