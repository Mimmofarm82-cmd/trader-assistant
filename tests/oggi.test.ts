import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cassaDelPiano, fineDelPiano, passiDelPiano } from '../src/lib/oggi.ts'
import type { LottoRiconciliato, PianoSalvato } from '../src/lib/piano.ts'

const ORA = Date.UTC(2026, 11, 9, 12)
const H = 3_600_000

// Due lotti: un T1 da 10 run che parte adesso, un T2 con copia → invenzione → produzione
const piano: PianoSalvato = {
  versione: 1,
  characterId: 1,
  creato: ORA - H,
  sistema: 30000142,
  obiettivo: 'utile',
  orizzonteGiorni: 7,
  cassa: 100e6,
  cassaImpegnata: 30e6,
  lotti: [
    { prodotto: 587, blueprint: 691, blueprintT1: null, run: 10, cassa: 10e6, utile: 2e6, fineProduzione: ORA + 20 * H,
      lavori: [{ fase: 'produzione', blueprint: 691, run: 10, posto: 0, inizio: ORA - H, fine: ORA + 20 * H }] },
    { prodotto: 11371, blueprint: 11372, blueprintT1: 691, run: 1, cassa: 20e6, utile: 1e6, fineProduzione: ORA + 60 * H,
      lavori: [
        { fase: 'copia', blueprint: 691, run: 3, posto: 0, inizio: ORA + 20 * H, fine: ORA + 24 * H },
        { fase: 'invenzione', blueprint: 691, run: 3, posto: 0, inizio: ORA + 24 * H, fine: ORA + 36 * H },
        { fase: 'produzione', blueprint: 11372, run: 1, posto: 0, inizio: ORA + 36 * H, fine: ORA + 60 * H },
      ] },
  ],
}

const fase = (f: 'copia' | 'invenzione' | 'produzione', pianificati: number, avviati = 0, pronti = 0, consegnati = 0) =>
  ({ fase: f, pianificati, avviati, pronti, consegnati })

test('Oggi: si avvia quello che il calendario prevede adesso, il resto dice da quando', () => {
  const r: LottoRiconciliato[] = [
    { prodotto: 587, stato: 'da-avviare', fasi: [fase('produzione', 10)] },
    { prodotto: 11371, stato: 'da-avviare', fasi: [fase('copia', 3), fase('invenzione', 3), fase('produzione', 1)] },
  ]
  const passi = passiDelPiano(piano, r, ORA)
  assert.deepEqual(passi.map((x) => [x.lotto, x.tipo, x.fase, x.run, x.ritardo]), [
    [0, 'avvia', 'produzione', 10, false],
    [1, 'prossimo', 'copia', 3, false],
  ])
  assert.equal(passi[1].inizio, ORA + 20 * H)
  assert.deepEqual(cassaDelPiano(piano, r), { daAvviare: 30e6, avviati: 0 })
})

test('Oggi: copie pronte da consegnare prima dell’invenzione, lavori in corso da aspettare, lotto consegnato da vendere', () => {
  const r: LottoRiconciliato[] = [
    { prodotto: 587, stato: 'consegnato', fasi: [fase('produzione', 10, 10, 0, 10)] },
    { prodotto: 11371, stato: 'in-corso', fasi: [fase('copia', 3, 3, 3, 0), fase('invenzione', 3), fase('produzione', 1)] },
  ]
  const passi = passiDelPiano(piano, r, ORA + 25 * H)
  assert.deepEqual(passi.map((x) => [x.lotto, x.tipo, x.fase, x.run]), [
    [1, 'consegna', 'copia', 3],
    [0, 'vendi', null, 10],
  ])
  // Copie consegnate e invenzione avviata: si aspetta
  const dopo: LottoRiconciliato[] = [r[0], { ...r[1], fasi: [fase('copia', 3, 3, 0, 3), fase('invenzione', 3, 3), fase('produzione', 1)] }]
  assert.deepEqual(passiDelPiano(piano, dopo, ORA + 26 * H).map((x) => [x.lotto, x.tipo, x.fase]), [
    [0, 'vendi', null],
    [1, 'aspetta', 'invenzione'],
  ])
  assert.deepEqual(cassaDelPiano(piano, dopo), { daAvviare: 0, avviati: 20e6 })
})

test('Oggi: una fase non ancora avviata quando doveva già finire è in ritardo e va prima', () => {
  const r: LottoRiconciliato[] = [
    { prodotto: 587, stato: 'da-avviare', fasi: [fase('produzione', 10)] },
    { prodotto: 11371, stato: 'in-corso', fasi: [fase('copia', 3, 3, 0, 3), fase('invenzione', 3), fase('produzione', 1)] },
  ]
  const passi = passiDelPiano(piano, r, ORA + 30 * H)
  assert.deepEqual(passi.map((x) => [x.lotto, x.tipo, x.ritardo]), [
    [0, 'avvia', true],
    [1, 'avvia', false],
  ])
  assert.equal(fineDelPiano(piano), ORA - H + 7 * 24 * H)
})

test('Oggi: produzione avviata in parte, il resto da avviare; lotto pronto da consegnare', () => {
  const r: LottoRiconciliato[] = [
    { prodotto: 587, stato: 'in-corso', fasi: [fase('produzione', 10, 4)] },
    { prodotto: 11371, stato: 'pronto', fasi: [fase('copia', 3, 3, 0, 3), fase('invenzione', 3, 3, 0, 3), fase('produzione', 1, 1, 1)] },
  ]
  assert.deepEqual(passiDelPiano(piano, r, ORA).map((x) => [x.lotto, x.tipo, x.fase, x.run]), [
    [1, 'consegna', 'produzione', 1],
    [0, 'avvia', 'produzione', 6],
  ])
})
