import test from 'node:test'
import assert from 'node:assert/strict'
import { capitaleDisponibile, liquida, modificaOAspetta, type DatiModifica, type OrdineBook } from '../src/lib/capitale.ts'
import { costruisciLotti } from '../src/lib/lotti.ts'
import { allocaCapitale } from '../src/lib/logicaTrading.ts'

const gruppo = (id: number) => (id === 34 ? 'Materiali' : 'Navi')
const lotti = costruisciLotti(
  [
    { transaction_id: 1, date: '2026-11-01T10:00:00Z', type_id: 34, quantity: 100, unit_price: 10, is_buy: true },
    { transaction_id: 2, date: '2026-11-02T10:00:00Z', type_id: 34, quantity: 40, unit_price: 15, is_buy: false },
  ],
  [],
).lotti

test('saldo già al netto dell\'escrow: non si toglie due volte; merce contata una volta', () => {
  const c = capitaleDisponibile(1_000_000, 200_000, [
    { typeId: 587, acquisto: true, rimanenti: 2, escrow: 300_000 },
    { typeId: 34, acquisto: false, rimanenti: 60 }, // i 60 pezzi rimasti del lotto, messi in vendita
  ], lotti, gruppo)
  assert.equal(c.liquido, 1_000_000)
  assert.equal(c.spendibile, 800_000) // l'escrow NON viene tolto di nuovo
  assert.equal(c.escrow, 300_000)
  assert.equal(c.inventarioACosto, 600) // 60 pz × 10, non contati anche come ordine di vendita
  assert.deepEqual(c.senzaCosto, [])
  assert.deepEqual(c.esposizioni.find((e) => e.typeId === 34), { typeId: 34, gruppo: 'Materiali', capitaleACosto: 600 })
})

test('fondo personale più grande del saldo: spendibile zero, mai negativo', () => {
  const c = capitaleDisponibile(100, 5_000, [], [], gruppo)
  assert.equal(c.spendibile, 0)
})

test('merce in vendita senza acquisto salvato: costo non noto, non zero', () => {
  const c = capitaleDisponibile(1000, 0, [{ typeId: 34, acquisto: false, rimanenti: 90 }], lotti, gruppo)
  assert.deepEqual(c.senzaCosto, [{ typeId: 34, pezzi: 30 }])
  assert.equal(c.inventarioACosto, 600)
})

test('un oggetto già al limite non riceve altro capitale; nessuna proposta supera lo spendibile', () => {
  const c = capitaleDisponibile(1_000_000, 400_000, [{ typeId: 34, acquisto: true, rimanenti: 1, escrow: 400_000 }], [], gruppo)
  const limiti = { riserva: 0.2, quotaOggetto: 0.25, quotaGruppo: 0.5, quotaTotale: 0.8, slotPerOggetto: 2 }
  const piano = allocaCapitale(
    [
      { typeId: 34, gruppo: 'Materiali', costo: 10, quantitaMassima: 100_000, priorita: 10 },
      { typeId: 35, gruppo: 'Navi', costo: 10, quantitaMassima: 100_000, priorita: 5 },
    ],
    c.spendibile, c.esposizioni, 10, limiti,
  )
  assert.equal(piano.parti.find((p) => p.typeId === 34), undefined)
  assert.ok(piano.investito <= c.spendibile)
})

const book = (id: number, price: number, vol: number, extra: Partial<OrdineBook> = {}): OrdineBook => ({
  order_id: id, type_id: 34, location_id: 60003760, system_id: 30000142, price, volume_remain: vol, is_buy_order: true, range: 'station', ...extra,
})

test('liquidazione: il miglior compratore vale solo per i pezzi che vuole, poi i prezzi peggiori', () => {
  const [l] = liquida([{ typeId: 34, luogo: 60003760, sistema: 30000142, pezzi: 100 }], [book(1, 10, 10), book(2, 8, 50), book(3, 5, 20)], 0.05)
  assert.equal(l.vendibili, 80)
  assert.equal(l.senzaCompratori, 20)
  assert.equal(l.lordo, 10 * 10 + 50 * 8 + 20 * 5)
  assert.equal(l.tassa, 30)
  assert.equal(l.netto, 570)
  assert.deepEqual(l.tranche.map((t) => t.pezzi), [10, 50, 20])
})

test('liquidazione: esclude i propri ordini, rispetta minimo e raggio, non usa due volte lo stesso ordine', () => {
  const ordini = [
    book(1, 20, 100), // mio
    book(2, 15, 100, { min_volume: 500 }), // minimo troppo alto
    book(3, 12, 30, { location_id: 60000001, system_id: 30000001, range: 'station' }), // altra stazione, raggio stazione
    book(4, 11, 30, { location_id: 60000002, system_id: 30000002, range: '5' }), // 3 salti: arriva
    book(5, 9, 30),
    book(6, 13, 30, { location_id: 1_000_000_000_123, system_id: 30000142, range: 'region' }), // struttura
  ]
  const salti = (da: number) => (da === 30000002 ? 3 : undefined)
  const r = liquida(
    [
      { typeId: 34, luogo: 60003760, sistema: 30000142, pezzi: 40 },
      { typeId: 34, luogo: 60003760, sistema: 30000142, pezzi: 40 }, // un altro lotto dello stesso oggetto
    ],
    ordini, 0, new Set([1]), salti,
  )
  assert.deepEqual(r[0].tranche.map((t) => [t.ordine, t.pezzi]), [[4, 30], [5, 10]])
  assert.deepEqual(r[1].tranche.map((t) => [t.ordine, t.pezzi]), [[5, 20]]) // l'ordine 5 aveva solo 20 pezzi liberi
  assert.equal(r[1].senzaCompratori, 20)
  assert.ok(r[0].strutturaNonVerificata > 0)
})

const base: DatiModifica = {
  acquisto: false, prezzo: 100, nuovoPrezzo: 99.9, rimanenti: 1000, costoModifica: 400, giorniAttesa: 5, giorniDopo: 1,
  prezzoSubito: 90, tassaVendita: 0.05, costoUnitario: 80, venditaPrevista: null, rendimentoGiornaliero: 0.005, margineSicurezza: 1.5,
}

test('modifica: conviene solo se il vantaggio aggiuntivo supera il costo con margine', () => {
  const si = modificaOAspetta(base)
  // capitale 100.000 × 0,5% × 4 giorni = 2000 − perdita di prezzo 0,1 × 1000 × 0,95 = 95 → 1905
  assert.equal(si.vantaggio, 1905)
  assert.equal(si.decisione, 'modifica')
  const caro = modificaOAspetta({ ...base, costoModifica: 1500 })
  assert.equal(caro.decisione, 'aspetta') // 1905 < 1500 × 1,5
  const poco = modificaOAspetta({ ...base, giorniAttesa: 1.2 })
  assert.equal(poco.decisione, 'aspetta')
})

test('modifica: senza stima dei tempi dice «dati insufficienti» ma mostra i conti', () => {
  const e = modificaOAspetta({ ...base, giorniAttesa: null })
  assert.equal(e.decisione, 'dati-insufficienti')
  assert.equal(e.costo, 400)
  assert.equal(e.profittoResiduo, Math.round((1000 * (99.9 * 0.95 - 80) - 400) * 100) / 100)
})

test('modifica di un acquisto: variazione di escrow e incrocio con i venditori', () => {
  const e = modificaOAspetta({ ...base, acquisto: true, prezzo: 50, nuovoPrezzo: 50.1, prezzoSubito: 50.05, venditaPrevista: 60 })
  assert.equal(e.variazioneEscrow, 100)
  assert.equal(e.incrocia, true)
  const v = modificaOAspetta({ ...base, nuovoPrezzo: 89 })
  assert.equal(v.incrocia, true) // vendere a 89 con un compratore a 90: si esegue subito
})

import { alternativeLiberare, type DatiLiberare } from '../src/lib/liberare.ts'

test('liberare ISK: vendita parziale lascia il lotto residuo, nessuna commissione già pagata riaddebitata', () => {
  const libro = [book(1, 9, 30), book(2, 8, 40)]
  const [tutto] = liquida([{ typeId: 34, luogo: 60003760, sistema: 30000142, pezzi: 100 }], libro, 0.05)
  const [parte] = liquida([{ typeId: 34, luogo: 60003760, sistema: 30000142, pezzi: 30 }], libro, 0.05)
  const d: DatiLiberare = {
    pezzi: 100, costo: 1000, ordine: { prezzo: 12, rimanenti: 100 }, migliorVendita: 11.5, migliorAcquisto: 9,
    prezzoNuovo: 11.49, tutto, parte, broker: 0.03, tassaVendita: 0.05, scontoReinserimento: 0, commissioneMinima: 100,
    scambiGiorno: 1000, quote: { bassa: 0.0125, alta: 0.1 },
  }
  const a = alternativeLiberare(d)
  const per = Object.fromEntries(a.map((x) => [x.id, x]))
  assert.equal(per.mantieni.costiUlteriori, 0) // la commissione dell'ordine è già pagata
  assert.equal(per.mantieni.superato, true)
  assert.equal(per.mantieni.giorni!.max, Infinity) // superato: può non vendersi
  assert.equal(per.mantieni.iskSubito, 0) // aspettare non libera ISK adesso
  assert.ok(per.abbassa.costiUlteriori >= 100)
  assert.equal(per.abbassa.giorni!.min, 1) // 100 / (1000 × 10%)
  assert.equal(per.subito.pezzi, 70) // solo 70 pezzi hanno compratori
  assert.deepEqual(per.subito.restano, { pezzi: 30, costo: 300 })
  assert.equal(per.subito.iskSubito, per.subito.incassoNetto)
  assert.equal(per.parte.pezzi, 30)
  assert.deepEqual(per.parte.restano, { pezzi: 70, costo: 700 })
  assert.equal(per.parte.utile, Math.round((30 * 9 * 0.95 - 300) * 100) / 100)
})

test('liberare ISK senza un ordine: «metti in vendita» paga la commissione nuova', () => {
  const [l] = liquida([{ typeId: 34, luogo: 60003760, sistema: 30000142, pezzi: 10 }], [], 0.05)
  const a = alternativeLiberare({
    pezzi: 10, costo: 100, ordine: null, migliorVendita: 20, migliorAcquisto: null, prezzoNuovo: 0, tutto: l, parte: l,
    broker: 0.03, tassaVendita: 0.05, scontoReinserimento: 0, commissioneMinima: 100, scambiGiorno: null, quote: { bassa: 0.01, alta: 0.1 },
  })
  assert.equal(a[0].id, 'metti')
  assert.equal(a[0].costiUlteriori, 100) // minimo
  assert.equal(a[0].giorni!.max, Infinity) // senza dati di scambio non prometto tempi
  assert.equal(a.find((x) => x.id === 'subito')!.pezzi, 0)
})

import { simulaPatrimonio, SCENARIO_NEUTRO } from '../src/lib/scenari.ts'

test('simulatore: scenario neutro uguale alla liquidazione, ribassi per categoria e oggetto, dati reali intatti', () => {
  const libro = [book(1, 10, 60), book(2, 8, 40)]
  const [l] = liquida([{ typeId: 34, luogo: 60003760, sistema: 30000142, pezzi: 100 }], libro, 0.05)
  const pos = [{ typeId: 34, luogo: 60003760, categoria: 'Materiali', pezzi: 100, costo: 700, liquidazione: l }]
  const copia = JSON.stringify(pos)
  const lim = { riserva: 0.2, quotaOggetto: 0.25 }
  const n = simulaPatrimonio(pos, SCENARIO_NEUTRO, 10_000, 0.05, lim)
  assert.equal(n.liquidabileScenario, l.netto) // riconcilia con la posizione singola
  assert.equal(n.liquidabileOggi, l.netto)
  const s = simulaPatrimonio(pos, { ...SCENARIO_NEUTRO, ribasso: 0.1, perCategoria: { Materiali: 0.1 }, compratoriRidotti: 0.5 }, 10_000, 0.05, lim)
  const e = s.posizioni[0]
  assert.ok(Math.abs(e.ribasso - 0.19) < 1e-12) // 1 − 0,9 × 0,9
  assert.equal(e.vendibili, 50) // metà dei compratori
  assert.equal(e.bloccati, 50)
  assert.equal(e.capitaleBloccato, 350)
  assert.equal(e.incasso, Math.round((30 * 10 + 20 * 8) * 0.81 * 0.95 * 100) / 100)
  assert.equal(JSON.stringify(pos), copia) // nessun dato reale cambia
})

test('simulatore: segnala riserva insufficiente e posizione troppo grande', () => {
  const [l] = liquida([{ typeId: 34, luogo: 60003760, sistema: 30000142, pezzi: 100 }], [book(1, 100, 100)], 0)
  const r = simulaPatrimonio([{ typeId: 34, luogo: 60003760, categoria: 'X', pezzi: 100, costo: 5000, liquidazione: l }], SCENARIO_NEUTRO, 1000, 0, { riserva: 0.2, quotaOggetto: 0.25 })
  assert.deepEqual(r.vincoli.map((v) => v.tipo), ['riserva', 'oggetto'])
})

test('liquidazione: le regioni restano separate (Jita + Amarr = 1.100, non 2.000)', () => {
  const jita = { typeId: 34, luogo: 60003760, sistema: 30000142, regione: 10000002, pezzi: 100 }
  const amarr = { typeId: 34, luogo: 60008494, sistema: 30002187, regione: 10000043, pezzi: 100 }
  const libro = [
    book(1, 10, 1000, { range: 'region', regione: 10000002 }),
    book(2, 1, 1000, { location_id: 60008494, system_id: 30002187, range: 'region', regione: 10000043 }),
  ]
  const [a, b] = liquida([jita, amarr], libro, 0)
  assert.equal(a.netto + b.netto, 1100)
  assert.deepEqual(b.tranche.map((x) => x.ordine), [2])
})

test('liquidazione: un raggio in salti non supera il confine della regione', () => {
  const amarr = { typeId: 34, luogo: 60008494, sistema: 30002187, regione: 10000043, pezzi: 10 }
  // Compratore in un'altra regione «a 2 salti» con raggio 40: non conta
  const [l] = liquida([amarr], [book(1, 10, 100, { location_id: 60000001, system_id: 30000001, range: '40', regione: 10000002 })], 0, new Set(), () => 2)
  assert.equal(l.vendibili, 0)
  // Lo stesso compratore nella regione giusta conta
  const [m] = liquida([amarr], [book(1, 10, 100, { location_id: 60000001, system_id: 30000001, range: '40', regione: 10000043 })], 0, new Set(), () => 2)
  assert.equal(m.vendibili, 10)
})

test('liquidazione: lo stesso ordine non paga due volte fra richieste della stessa regione', () => {
  const a = { typeId: 34, luogo: 60003760, sistema: 30000142, regione: 10000002, pezzi: 60 }
  const b = { typeId: 34, luogo: 60003761, sistema: 30000142, regione: 10000002, pezzi: 60 }
  const [x, y] = liquida([a, b], [book(1, 10, 100, { range: 'region', regione: 10000002 })], 0)
  assert.equal(x.vendibili + y.vendibili, 100)
})

test('istruzioni a mano per tranche: la somma simulata è distinta dal minimo con un prezzo unico', async () => {
  const { sequenzaManuale } = await import('../src/lib/capitale.ts')
  const s = sequenzaManuale(
    [
      { ordine: 1, prezzo: 100, pezzi: 10, luogo: 60003760 },
      { ordine: 2, prezzo: 90, pezzi: 5, luogo: 60003760 },
      { ordine: 3, prezzo: 50, pezzi: 5, luogo: 60004588 },
    ],
    0.05,
  )
  assert.deepEqual(s.passi.map((p) => [p.passo, p.pezzi, p.prezzoMinimo]), [[1, 10, 100], [2, 5, 90], [3, 5, 50]])
  assert.equal(s.passi[0].netto, 950)
  assert.equal(s.simulato, 950 + 427.5 + 237.5)
  assert.equal(s.passi.at(-1)!.nettoFinQui, s.simulato)
  assert.equal(s.prezzoLimiteUnico, 50)
  assert.equal(s.minimoUnPrezzo, 950) // 20 pezzi × 50, meno il 5%
  assert.ok(s.minimoUnPrezzo < s.simulato)
  assert.equal(sequenzaManuale([], 0.05).prezzoLimiteUnico, null)
})
