import test from 'node:test'
import assert from 'node:assert/strict'
import { allocaCapitale, convieneModificare, costoReinserimento, costiGiro, normalizzaStoria,
  stressGiro, valutaTrading, type DatiTrading, type ParametriTrading } from '../src/lib/logicaTrading.ts'

const ora = Date.parse('2026-12-06T09:00:00Z')
const p: ParametriTrading = {
  quotaStazione: .25, quotaPersonale: .05, quotaFlussoAcquisto: .5,
  giorniAcquistoMassimi: 2, giorniVenditaMassimi: 3, giorniMinimiPerGiro: 1,
  modificheAcquisto: 1, modificheVendita: 2, scostamentoPerModifica: .005,
  scontoReinserimento: 0, commissioneMinima: 100, margineMinimo: .04,
  ribassoStress: .05, massimoPrezzoSuStorico: 1.15, giorniAttiviMinimi: 25,
  massimoRitardoStoricoGiorni: 2, massimaEtaPrezziMs: 900_000,
}
const tasse = { broker: .02, vendita: .05 }
const storia = Array.from({ length: 60 }, (_, i) => ({
  data: new Date(Date.parse('2026-12-05') - (59 - i) * 86_400_000).toISOString().slice(0, 10),
  media: 120_000, alto: 150_000, basso: 90_000, volume: 10_000,
}))
const dati = (c: Partial<DatiTrading> = {}): DatiTrading => ({ acquisto: 100_000, vendita: 150_000,
  budget: 10_000_000, tasse, storia, prezziConfermati: true, oraPrezzi: ora, ora, ...c })
const senzaModifiche = { ...p, modificheAcquisto: 0, modificheVendita: 0 }
const limiti = { riserva: .2, quotaOggetto: .25, quotaGruppo: .5, quotaTotale: .8, slotPerOggetto: 2 }

test('conti verificabili: commissioni sui due lati, tassa solo sulla vendita', () => {
  const c = costiGiro(100, 150, 1000, tasse, senzaModifiche)
  assert.equal(c.brokerAcquisto, 2000)
  assert.equal(c.brokerVendita, 3000)
  assert.equal(c.tassaVendita, 7500)
  assert.equal(c.capitaleNecessario, 105000)
  assert.equal(c.netto, 37500)
})
test('commissioni minime sull’intero ordine, anche quando il tasso è zero', () => {
  const c = costiGiro(10, 20, 1, { broker: 0, vendita: 0 }, senzaModifiche)
  assert.equal(c.capitaleNecessario, 210)
  assert.equal(c.netto, -190)
})
test('reinserimento a prezzo minore e quantità rimanente', () => {
  assert.equal(costoReinserimento(100000, 90000, 4, .02, .5, 100), 3600)
  assert.equal(costoReinserimento(100000, 110000, 4, .02, .5, 100), 5200)
  assert.equal(costoReinserimento(100000, 110000, 0, .02, .5, 100), 0)
})
test('le modifiche riservano ISK e peggiorano il profitto', () => {
  const base = costiGiro(100000, 150000, 20, tasse, senzaModifiche)
  const modificato = costiGiro(100000, 150000, 20, tasse, p)
  assert.ok(modificato.reinserimenti > 0)
  assert.ok(modificato.netto < base.netto)
  assert.ok(modificato.capitaleNecessario > base.capitaleNecessario)
})
test('stress conserva le commissioni iniziali e aggiunge il costo della discesa', () => {
  const c = costiGiro(100000, 150000, 20, tasse, p), s = stressGiro(c, tasse, p)
  assert.equal(s.brokerVendita, c.brokerVendita)
  assert.ok(s.reinserimenti > c.reinserimenti)
  assert.ok(s.netto < c.netto)
})
test('rifiuta NaN, importi negativi, frazioni di pezzi e overflow', () => {
  assert.throws(() => costiGiro(NaN, 150, 20, tasse, p))
  assert.throws(() => costiGiro(100, 150, 1.5, tasse, p))
  assert.throws(() => costiGiro(1e14, 2e14, 1000, tasse, p))
  assert.equal(valutaTrading(dati({ budget: -1 }), p).ammissibile, false)
})
test('occasione sana: quantità intera e budget comprensivo di tutti i costi', () => {
  const v = valutaTrading(dati(), p)
  assert.equal(v.ammissibile, true)
  assert.ok(Number.isInteger(v.quantita) && v.quantita > 0)
  assert.ok(v.costi!.capitaleNecessario <= dati().budget)
  assert.ok(v.profittoStress >= 0)
})
test('profitto giornaliero divide per acquisto PIÙ vendita', () => {
  const v = valutaTrading(dati(), p)
  assert.ok(v.giorniGiro >= v.giorniAcquisto + v.giorniVendita - 1e-10)
  assert.equal(v.profittoGiornaliero, v.costi!.netto / v.giorniGiro)
  assert.ok(v.giorniGiro > 1)
})
test('non moltiplica per la regione intera né per tutti i giorni ignorando i lati', () => {
  const v = valutaTrading(dati(), p)
  assert.equal(v.volumeRegione, 10000)
  assert.equal(v.acquistiAlGiornoIpotizzati, 62.5)
  assert.equal(v.venditeAlGiornoIpotizzate, 62.5)
})
test('nessun consiglio con prezzi non verificati, scaduti o futuri', () => {
  for (const c of [{ prezziConfermati: false }, { oraPrezzi: ora - 901000 }, { oraPrezzi: ora + 120000 }])
    assert.deepEqual(valutaTrading(dati(c), p).motivi, ['dati'])
})
test('storico insufficiente o non recente: nessuna proposta', () => {
  assert.deepEqual(valutaTrading(dati({ storia: [] }), p).motivi, ['storico'])
  assert.deepEqual(valutaTrading(dati({ storia: storia.slice(0, 30) }), p).motivi, ['storico'])
})
test('giorni mancanti non aumentano la media del volume', () => {
  const v = valutaTrading(dati({ storia: storia.slice(-25) }), p)
  assert.equal(v.volumeRegione, 250000 / 30)
})
test('normalizzazione scarta il giorno corrente, date impossibili e duplicati', () => {
  const a = storia.at(-1)!
  const n = normalizzaStoria([a, { ...a }, { ...a, data: '2026-02-30' }, { ...a, data: '2026-12-06' }], ora)
  assert.equal(n.length, 1)
})
test('storico invertito dà lo stesso risultato', () => {
  assert.deepEqual(valutaTrading(dati(), p), valutaTrading(dati({ storia: [...storia].reverse() }), p))
})
test('bolla e prezzi incrociati sono scartati', () => {
  assert.deepEqual(valutaTrading(dati({ vendita: 300000 }), p).motivi, ['bolla'])
  assert.deepEqual(valutaTrading(dati({ vendita: 90000 }), p).motivi, ['prezzi'])
})
test('non forza un pezzo quando il flusso non basta', () => {
  const v = valutaTrading(dati({ storia: storia.map((g) => ({ ...g, volume: 1 })) }), p)
  assert.equal(v.quantita, 0)
  assert.deepEqual(v.motivi, ['flusso'])
})
test('budget sotto il costo con commissioni: nessun pezzo', () => {
  assert.deepEqual(valutaTrading(dati({ budget: 100000 }), p).motivi, ['budget'])
})
test('il ribasso può scartare uno spread positivo', () => {
  const v = valutaTrading(dati({ vendita: 116000 }), p)
  assert.ok(v.motivi.includes('margine') || v.motivi.includes('stress'))
})
test('il piano conserva riserva e limite per categoria', () => {
  const candidati = Array.from({ length: 8 }, (_, i) => ({ typeId: i + 1, gruppo: 'moduli', costo: 10, quantitaMassima: 100, priorita: 9 - i }))
  const a = allocaCapitale(candidati, 1000, [], 20, limiti)
  assert.equal(a.investito, 500)
  assert.ok(a.parti.every((x) => x.capitale <= 250))
  assert.ok(a.liberi >= a.riservaISK)
})
test('escrow già detratto dal saldo non viene sottratto una seconda volta', () => {
  const a = allocaCapitale([{ typeId: 2, gruppo: 'navi', costo: 10, quantitaMassima: 100, priorita: 1 }],
    600, [{ typeId: 1, gruppo: 'moduli', capitaleACosto: 400 }], 10, limiti)
  assert.equal(a.parti[0].capitale, 250)
})
test('esposizione già al limite impedisce il nuovo acquisto sullo stesso oggetto', () => {
  const a = allocaCapitale([{ typeId: 1, gruppo: 'moduli', costo: 10, quantitaMassima: 100, priorita: 1 }],
    750, [{ typeId: 1, gruppo: 'moduli', capitaleACosto: 250 }], 10, limiti)
  assert.equal(a.parti.length, 0)
})
test('slot ignoti non significano slot infiniti; un solo slot non basta al piano prudente', () => {
  const c = [{ typeId: 1, gruppo: 'moduli', costo: 10, quantitaMassima: 100, priorita: 1 }]
  assert.equal(allocaCapitale(c, 1000, [], null, limiti).parti.length, 0)
  assert.equal(allocaCapitale(c, 1000, [], 1, limiti).parti.length, 0)
})
test('il piano deduplica i type_id e calcola le fee minime sulla quantità ridotta', () => {
  const c = { typeId: 1, gruppo: 'moduli', costo: 10, quantitaMassima: 1000, priorita: 1,
    costoTotale: (q: number) => q * 10 + 200 }
  const a = allocaCapitale([c, c], 1000, [], 10, limiti)
  assert.equal(a.parti.length, 1)
  assert.equal(a.parti[0].quantita, 5)
  assert.equal(a.parti[0].capitale, 250)
})
test('modificare costa: senza un vantaggio sufficiente conviene aspettare', () => {
  assert.equal(convieneModificare(1000, 1200, 1.5), false)
  assert.equal(convieneModificare(1000, 2000, 1.5), true)
  assert.equal(convieneModificare(1000, NaN, 1.5), false)
})
test('proprietà su 100 budget: nessuna quantità supera budget, flusso o tempi massimi', () => {
  for (let i = 1; i <= 100; i++) {
    const budget = i * 237591
    const v = valutaTrading(dati({ budget }), p)
    if (!v.costi) continue
    assert.ok(v.costi.capitaleNecessario <= budget)
    assert.ok(v.giorniAcquisto <= p.giorniAcquistoMassimi + 1e-10)
    assert.ok(v.giorniVendita <= p.giorniVenditaMassimi + 1e-10)
    assert.ok(Number.isFinite(v.profittoGiornaliero))
  }
})
test('regressione: una quota personale migliore negli acquisti non accelera le vendite', () => {
  const base = valutaTrading(dati(), p)
  const acquistiVeloci = valutaTrading(dati(), { ...p, quotaPersonaleAcquisto: p.quotaPersonale * 2.5 })
  assert.equal(acquistiVeloci.venditeAlGiornoIpotizzate, base.venditeAlGiornoIpotizzate)
  assert.equal(acquistiVeloci.acquistiAlGiornoIpotizzati, base.acquistiAlGiornoIpotizzati * 2.5)
  const venditeLente = valutaTrading(dati(), { ...p, quotaPersonaleVendita: p.quotaPersonale * 0.5 })
  assert.equal(venditeLente.acquistiAlGiornoIpotizzati, base.acquistiAlGiornoIpotizzati)
  assert.ok(venditeLente.venditeAlGiornoIpotizzate < base.venditeAlGiornoIpotizzate)
  assert.equal(valutaTrading(dati(), { ...p, quotaPersonaleVendita: 0 }).ammissibile, false) // quota non valida
})
