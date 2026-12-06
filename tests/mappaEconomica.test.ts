import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Ricetta } from '../src/lib/industria.ts'
import type { Roccia } from '../src/lib/minerale.ts'
import type { RispostaFuzzwork } from '../src/lib/trasporto.ts'
import {
  confrontaMargini,
  costruisciGrafo,
  perTipo,
  prezziConVariazione,
  ricetteDaSimulare,
  sottografo,
  valoreRaffinato,
  variazioneValida,
} from '../src/lib/mappaEconomica.ts'

const ricetta = (prodotto: number, materiali: [number, number][], quantita = 1, inv: [number, number][] | null = null): Ricetta => ({
  blueprint: prodotto + 1000,
  prodotto,
  quantita,
  tempo: 60,
  materiali: materiali.map(([id, q]) => ({ id, q })),
  skill: [],
  tech: inv ? 2 : 1,
  invenzione: inv
    ? { blueprintT1: 1, probabilita: 0.3, run: 10, tempo: 60, materiali: inv.map(([id, q]) => ({ id, q })), skill: [], codifica: 0, materialiT1: [] }
    : null,
})
const roccia = (id: number, nome: string, materiali: [number, number][], compressa = false): Roccia => ({
  id,
  nome,
  gruppo: 'Veldspar',
  porzione: 100,
  volume: compressa ? 0.001 : 0.1,
  skill: 0,
  materiali: materiali.map(([id, q]) => ({ id, q })),
  compressa,
})

const ricette = [ricetta(500, [[34, 100], [35, 10]], 1), ricetta(501, [[34, 5]], 10), ricetta(600, [[500, 2]], 1, [[20, 8]])]
const rocce = [roccia(1230, 'Veldspar', [[34, 400]]), roccia(62516, 'Compressed Veldspar', [[34, 400]], true)]
const g = costruisciGrafo(ricette, rocce, ['v2', 'v1'])

test('legami tipizzati dalle ricette e dalle rocce', () => {
  assert.equal(g.versione, 'v1+v2')
  const usi34 = g.usi.get(34)!
  assert.deepEqual(usi34.map((l) => [l.a, l.tipo, l.quantita, l.resa]), [
    [500, 'produzione', 100, 1],
    [501, 'produzione', 5, 10],
  ])
  const origini34 = g.origini.get(34)!
  assert.deepEqual(origini34.map((l) => [l.da, l.tipo, l.resa]), [
    [1230, 'raffinazione', 400],
    [62516, 'raffinazione', 400],
  ])
  assert.deepEqual(g.usi.get(1230)!.map((l) => [l.a, l.tipo]), [
    [34, 'raffinazione'],
    [62516, 'compressione'],
  ])
  assert.deepEqual(g.usi.get(20)!.map((l) => [l.a, l.tipo]), [[600, 'invenzione']])
})

test('sottografo conservato per versione e raggruppato per tipo', () => {
  const s = sottografo(g, 34)
  assert.equal(sottografo(g, 34), s)
  const altra = costruisciGrafo(ricette, rocce, ['v3'])
  assert.notEqual(sottografo(altra, 34), s)
  assert.equal(sottografo(g, 999).usi.length, 0)
  const gr = perTipo(sottografo(g, 500).origini)
  assert.deepEqual([...gr.keys()], ['produzione'])
  assert.deepEqual(gr.get('produzione')!.map((l) => l.da), [34, 35])
})

test('variazione di prezzo su un solo oggetto, senza toccare gli originali', () => {
  const lato = (v: number) => ({ max: String(v), min: String(v), orderCount: '5', volume: '100', percentile: String(v) })
  const prezzi: RispostaFuzzwork = { '34': { buy: lato(4), sell: lato(5) }, '35': { buy: lato(9), sell: lato(10) } }
  const nuovi = prezziConVariazione(prezzi, 34, 0.2)
  assert.equal(Number(nuovi['34'].sell.percentile), 6)
  assert.equal(Number(nuovi['34'].buy.max), 4.8)
  assert.equal(nuovi['35'], prezzi['35'])
  assert.equal(prezzi['34'].sell.percentile, '5')
  assert.equal(prezziConVariazione(prezzi, 77, 0.2), prezzi)
  assert.ok(variazioneValida(-0.9) && variazioneValida(5))
  assert.ok(!variazioneValida(-0.95) && !variazioneValida(6) && !variazioneValida(NaN))
})

test('ricette da simulare: dove il materiale pesa di più, con limite', () => {
  const perProdotto = new Map(ricette.map((r) => [r.prodotto, r]))
  assert.deepEqual(ricetteDaSimulare(g, perProdotto, 34, 5).map((r) => r.prodotto), [500, 501])
  assert.deepEqual(ricetteDaSimulare(g, perProdotto, 34, 1).map((r) => r.prodotto), [500])
  assert.deepEqual(ricetteDaSimulare(g, perProdotto, 1230, 5), [])
})

test('confronto dei margini dal più colpito e quota nel costo', () => {
  const m = (profitto: number, costo: number) => ({ profitto, margine: profitto / costo, costo, incompleto: false })
  const c = confrontaMargini([
    { prodotto: 1, prima: m(100, 1000), dopo: m(90, 1010), costoMateriale: 100 },
    { prodotto: 2, prima: m(50, 500), dopo: m(0, 550), costoMateriale: 500 },
  ])
  assert.deepEqual(c.map((x) => [x.prodotto, x.differenza, x.peso]), [
    [2, -50, 1],
    [1, -10, 0.1],
  ])
})

test('valore raffinato con la resa data, null se manca un prezzo', () => {
  const r = roccia(1, 'X', [[34, 400], [35, 100]])
  assert.equal(valoreRaffinato(r, 0.5, (id) => ({ 34: 5, 35: 10 })[id]), (400 * 0.5 * 5 + 100 * 0.5 * 10) / 100)
  assert.equal(valoreRaffinato(r, 0.5, (id) => (id === 34 ? 5 : undefined)), null)
})
