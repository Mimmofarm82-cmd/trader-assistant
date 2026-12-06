import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  aggiungiIntervallo,
  buchi,
  COPERTURA_VUOTA,
  perIdDecrescente,
  registraLettura,
  tutteLePagine,
  type Pagina,
} from '../src/lib/letturaStorico.ts'
import { costruisciLotti, type TransazioneLotto, type VoceRegistroLotto } from '../src/lib/lotti.ts'

const T: TransazioneLotto[] = [
  { transaction_id: 1, date: '2026-12-01T10:00:00Z', type_id: 34, quantity: 1, unit_price: 100, is_buy: true },
  { transaction_id: 2, date: '2026-12-02T10:00:00Z', type_id: 34, quantity: 1, unit_price: 200, is_buy: false },
]
const dono: VoceRegistroLotto = { id: 11, date: '2026-12-03T10:00:00Z', ref_type: 'player_donation', amount: 5 }
const tassa: VoceRegistroLotto = {
  id: 10, date: '2026-12-02T10:00:00Z', ref_type: 'transaction_tax', amount: -10, context_id: 2, context_id_type: 'market_transaction_id',
}
const pagine: Record<number, Pagina<VoceRegistroLotto>> = {
  1: { dati: [dono], pagine: 2, versione: 'v1' },
  2: { dati: [tassa], pagine: 2, versione: 'v1' },
}

test('registro su due pagine: la tassa della seconda pagina entra nell’utile (90, non 100)', async () => {
  const r = await tutteLePagine(async (p) => pagine[p], (x) => x.id)
  assert.equal(r.completa, true)
  const c = costruisciLotti(T, r.voci)
  assert.equal(c.utileRealizzato, 90)
  assert.equal(c.utileCompleto, true)
  assert.equal(c.lotti.find((l) => l.id === 'A1')!.vendite[0].statoTassa, 'confermata')
})

test('seconda pagina fallita: lettura incompleta, nessuna copertura aggiunta, utile segnato incompleto', async () => {
  const r = await tutteLePagine(async (p) => {
    if (p === 2) throw new Error('rete')
    return pagine[p]
  }, (x) => x.id)
  assert.equal(r.completa, false)
  assert.deepEqual(r.voci, [dono])
  const cop = registraLettura(COPERTURA_VUOTA, new Date('2026-12-05T00:00:00Z'), 30, { transazioni: true, registro: r.completa })
  assert.equal(cop.registro.length, 0)
  const c = costruisciLotti(T, r.voci, {}, cop.registro)
  assert.equal(c.utileCompleto, false)
  assert.equal(c.venditeTassaNonTrovata, 1)
  assert.equal(c.lotti.find((l) => l.id === 'A1')!.vendite[0].statoTassa, 'non-disponibile')
})

test('pagine di fotografie diverse: lettura incompleta', async () => {
  const r = await tutteLePagine(async (p) => (p === 2 ? { ...pagine[2], versione: 'v2' } : pagine[1]), (x) => x.id)
  assert.equal(r.completa, false)
  assert.equal(r.motivo, 'fotografia')
})

test('rileggere non duplica tasse né transazioni', async () => {
  const a = await tutteLePagine(async (p) => pagine[p], (x) => x.id)
  const b = await tutteLePagine(async (p) => pagine[p], (x) => x.id)
  const c = costruisciLotti([...T, ...T], [...a.voci, ...b.voci])
  assert.equal(c.utileRealizzato, 90)
  assert.equal(c.transazioniDoppie, 2)
})

test('vendita senza tassa nel periodo letto: «mancante», utile incompleto e non presentato come netto', () => {
  const cop = registraLettura(COPERTURA_VUOTA, new Date('2026-12-05T00:00:00Z'), 30, { transazioni: true, registro: true })
  const c = costruisciLotti(T, [dono], {}, cop.registro)
  const v = c.lotti.find((l) => l.id === 'A1')!
  assert.equal(v.vendite[0].statoTassa, 'mancante')
  assert.equal(v.incompleto, true)
  assert.equal(c.utileCompleto, false)
})

test('tassa trovata ma non attribuibile (due vendite nello stesso secondo): «non assegnata», totale con la tassa', () => {
  const due: TransazioneLotto[] = [
    ...T,
    { transaction_id: 3, date: '2026-12-02T10:00:00Z', type_id: 35, quantity: 1, unit_price: 50, is_buy: false },
  ]
  const senzaRif: VoceRegistroLotto = { id: 12, date: '2026-12-02T10:00:00Z', ref_type: 'transaction_tax', amount: -10 }
  const c = costruisciLotti(due, [senzaRif])
  assert.equal(c.lotti.find((l) => l.id === 'A1')!.vendite[0].statoTassa, 'non-assegnata')
  assert.equal(c.tasseNonAssegnate, 10)
  assert.equal(c.venditeTassaNonTrovata, 0)
  assert.equal(c.utileCompleto, false)
})

test('transazioni: si va indietro con from_id finché non arriva niente di nuovo', async () => {
  const tutte = Array.from({ length: 7 }, (_, i) => ({ transaction_id: 100 - i }))
  const chiamate: (number | undefined)[] = []
  const r = await perIdDecrescente(async (fromId) => {
    chiamate.push(fromId)
    const prima = fromId === undefined ? tutte : tutte.filter((x) => x.transaction_id < fromId)
    return prima.slice(0, 3) // CCP ne manda poche per volta
  }, (x) => x.transaction_id)
  assert.equal(r.completa, true)
  assert.equal(r.voci.length, 7)
  assert.deepEqual(chiamate, [undefined, 98, 95, 94])
})

test('transazioni: una chiamata successiva fallita lascia la lettura incompleta', async () => {
  const r = await perIdDecrescente(async (fromId) => {
    if (fromId !== undefined) throw new Error('rete')
    return [{ transaction_id: 5 }]
  }, (x) => x.transaction_id)
  assert.equal(r.completa, false)
  assert.equal(r.voci.length, 1)
})

test('copertura: intervalli uniti e buchi visibili', () => {
  let c = aggiungiIntervallo([], { da: '2026-01-01', a: '2026-01-31' })
  c = aggiungiIntervallo(c, { da: '2026-01-20', a: '2026-02-10' })
  c = aggiungiIntervallo(c, { da: '2026-03-01', a: '2026-03-31' })
  assert.deepEqual(c, [
    { da: '2026-01-01', a: '2026-02-10' },
    { da: '2026-03-01', a: '2026-03-31' },
  ])
  assert.deepEqual(buchi(c, '2025-12-15', '2026-04-05'), [
    { da: '2025-12-15', a: '2026-01-01' },
    { da: '2026-02-10', a: '2026-03-01' },
    { da: '2026-03-31', a: '2026-04-05' },
  ])
})
