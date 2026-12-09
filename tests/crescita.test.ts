import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  attesoDopo,
  confronta,
  consigliFase,
  erroriPiano,
  faseDi,
  PIANO_VUOTO,
  proietta,
  rendimentoConsigliato,
  rendimentoReale,
  type PianoCrescita,
} from '../src/lib/crescita.ts'

const M = 1_000_000
const DA = Date.parse('2026-12-07T00:00:00Z')
const piano = (x: Partial<PianoCrescita> = {}): PianoCrescita => ({ ...PIANO_VUOTO, ...x })

test('crescita: fasi secondo il patrimonio', () => {
  assert.equal(faseDi(45 * M), 'fondamenta')
  assert.equal(faseDi(100 * M), 'crescita')
  assert.equal(faseDi(2000 * M), 'scala')
})

test('crescita: senza calo e senza spese la proiezione è l’interesse composto settimanale', () => {
  const p = piano({ rendimentoGiorno: 0.01, giorniSettimana: 5, calo: false })
  const r = proietta(100 * M, 200 * M, p, DA)
  // 5% a settimana: 1,05^n ≥ 2 → n = 15
  assert.equal(r.arrivo?.n, 15)
  assert.ok(Math.abs(r.settimane[0].capitale - 105 * M) < 1)
  assert.equal(r.problema, null)
  assert.deepEqual(r.tappe.map((x) => x.giaFatta), [true, true, false, false])
  assert.equal(r.tappe[3].settimana?.n, 15)
})

test('crescita: il calo del rendimento allunga i tempi', () => {
  const senza = proietta(50 * M, 1000 * M, piano({ calo: false }), DA)
  const con = proietta(50 * M, 1000 * M, piano({ calo: true }), DA)
  assert.ok(con.arrivo && senza.arrivo && con.arrivo.n > senza.arrivo.n)
  // dalla settimana che parte in fase «crescita» il rendimento scende da 0,8% a 0,5%
  const k = con.settimane.findIndex((s) => s.fase === 'crescita')
  const precedente = con.settimane[k]
  assert.ok(Math.abs(con.settimane[k + 1].profitto - precedente.capitale * 0.005 * 5) < 1)
})

test('crescita: se le spese superano il profitto il piano lo dice, niente date inventate', () => {
  const r = proietta(10 * M, 100 * M, piano({ rendimentoGiorno: 0.001, speseSettimana: 1 * M }), DA)
  assert.equal(r.problema, 'non-cresce')
  assert.equal(r.arrivo, null)
  const lontano = proietta(10 * M, 1e15, piano({ rendimentoGiorno: 0.0001, calo: false }), DA)
  assert.equal(lontano.problema, 'troppo-lontano')
})

test('crescita: confronto con il piano (avanti, in linea, indietro)', () => {
  const p = piano({ rendimentoGiorno: 0.01, calo: false, inizio: new Date(DA).toISOString(), capitaleIniziale: 100 * M })
  const dopo2 = DA + 14 * 86_400_000
  const atteso = attesoDopo(100 * M, p, 14 * 86_400_000)
  assert.ok(Math.abs(atteso - 110.25 * M) < 1)
  assert.equal(confronta(p, dopo2, 110 * M)?.stato, 'in-linea')
  assert.equal(confronta(p, dopo2, 130 * M)?.stato, 'avanti')
  assert.equal(confronta(p, dopo2, 90 * M)?.stato, 'indietro')
  assert.equal(confronta(piano(), dopo2, 90 * M), null) // piano non avviato
})

test('crescita: rendimento reale solo con dati sufficienti, poi usato con prudenza', () => {
  assert.equal(rendimentoReale({ profitto: 5 * M, giorniAttivi: 5, giorniCoperti: 7, vendite: 40 }, 100 * M), null)
  assert.equal(rendimentoReale({ profitto: 5 * M, giorniAttivi: 5, giorniCoperti: 14, vendite: 3 }, 100 * M), null)
  const r = rendimentoReale({ profitto: 5 * M, giorniAttivi: 10, giorniCoperti: 14, vendite: 40 }, 100 * M)
  assert.equal(r, 0.005)
  assert.deepEqual(rendimentoConsigliato(100 * M, r), { valore: 0.004, fonte: 'dati' })
  // Contratto cambiato con la correzione R04: senza dati non c'è una stima; il valore della fase è solo
  // uno scenario manuale dichiarato (prima tornava { valore: 0.008, fonte: 'fase' } come se fosse consigliato)
  assert.deepEqual(rendimentoConsigliato(45 * M, null), { valore: null, fonte: 'non-disponibile', scenarioFase: 0.008 })
})

test('crescita: zero o una perdita osservata non diventano il rendimento positivo della fase (R04)', () => {
  assert.deepEqual(rendimentoConsigliato(50 * M, -0.01), { valore: -0.01, fonte: 'perdita' })
  assert.deepEqual(rendimentoConsigliato(50 * M, 0), { valore: 0, fonte: 'perdita' })
  const perdita = rendimentoReale({ profitto: -2 * M, giorniAttivi: 10, giorniCoperti: 14, vendite: 40 }, 100 * M)
  assert.equal(perdita, -0.002)
  assert.equal(rendimentoConsigliato(100 * M, perdita).fonte, 'perdita')
})

test('crescita: parametri sbagliati evidenziati, skill mancanti elencate', () => {
  assert.deepEqual(erroriPiano(piano({ rendimentoGiorno: 0, giorniSettimana: 8, speseSettimana: -1 }), null), ['obiettivo', 'rendimento', 'giorni', 'spese'])
  assert.deepEqual(erroriPiano(piano(), 100 * M), [])
  const c = consigliFase(45 * M, { accounting: 4, brokerRelations: 2, trade: 5 })
  assert.equal(c.fase, 'fondamenta')
  assert.deepEqual(c.skillMancanti.map((s) => s.chiave), ['brokerRelations', 'retail'])
  // skill non lette: tutte da controllare, nessun livello inventato
  assert.ok(consigliFase(45 * M, null).skillMancanti.every((s) => s.attuale === null))
})
