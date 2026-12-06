import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calibra, chiaveCalibrazione, fattoreCalibrato, fattoriCalibrati, migraOsservazione, registraOsservazioni,
  type OrdineVisto, type Osservazione, type TransazioneVista,
} from '../src/lib/apprendimento.ts'

const P = {
  giorniFiducia: 10, fattoreMinimo: 0.2, fattoreMassimo: 2.5, giorniMassimiPerOrdine: 90, attesaStoricoMs: 2 * 3_600_000, giorniStoricoOrdini: 90,
  media: { ordini: 3, giorni: 5 }, alta: { ordini: 5, giorni: 14 }, massimoOsservazioni: 2000,
}
const G = 86_400_000
const T0 = Date.parse('2026-11-01T00:00:00Z')
const ordine = (id: number, rimanenti: number, extra: Partial<OrdineVisto> = {}): OrdineVisto => ({
  id, typeId: 34, luogoId: 60003760, acquisto: false, totali: 1000, rimanenti, prezzo: 10, ultimaModifica: T0,
  venditeGiorno: 10_000, quotaLato: 0.5, ...extra,
})

test('stesso ordine visto più volte: una sola osservazione, le modifiche si contano', () => {
  let oss = registraOsservazioni({}, [ordine(1, 1000)], null, [], T0 + G, P)
  oss = registraOsservazioni(oss, [ordine(1, 800)], null, [], T0 + 2 * G, P)
  oss = registraOsservazioni(oss, [ordine(1, 800, { prezzo: 9.9 })], null, [], T0 + 3 * G, P)
  oss = registraOsservazioni(oss, [ordine(1, 800, { prezzo: 9.9 })], null, [], T0 + 3 * G, P)
  assert.equal(Object.keys(oss).length, 1)
  assert.equal(oss['1'].modifiche, 1)
  assert.equal(oss['1'].rimanenti, 800)
  assert.equal(oss['1'].stato, 'aperto')
})

test('ordine sparito: in attesa finché lo storico non risponde, poi annullato con i pezzi veri', () => {
  let oss = registraOsservazioni({}, [ordine(1, 600)], null, [], T0 + G, P)
  oss = registraOsservazioni(oss, [], null, [], T0 + 2 * G, P)
  assert.equal(oss['1'].stato, 'in-attesa')
  oss = registraOsservazioni(oss, [], [{ order_id: 1, state: 'cancelled', volume_remain: 550 }], [], T0 + 2 * G + 1000, P)
  assert.equal(oss['1'].stato, 'annullato')
  assert.equal(oss['1'].rimanenti, 550)
})

const ORA = 3_600_000
const iso = (ms: number) => new Date(ms).toISOString()
const tx = (id: number, quando: number, quantita: number, extra: Partial<TransazioneVista> = {}): TransazioneVista => ({
  transaction_id: id, quantity: quantita, date: iso(quando), type_id: 34, location_id: 60003760, is_buy: false, ...extra,
})
const copertoFinoA = (ms: number) => [{ da: iso(T0 - 30 * G), a: iso(ms) }]

test('ordine sparito e assente dallo storico: senza prova dei pezzi è solo «probabilmente completato»', () => {
  let oss = registraOsservazioni({}, [ordine(1, 600)], null, [], T0 + G, P)
  oss = registraOsservazioni(oss, [], [], [], T0 + 3 * G, P)
  assert.equal(oss['1'].stato, 'in-attesa') // appena sparito: non lo do per venduto
  oss = registraOsservazioni(oss, [], [], [], T0 + 3 * G + 3 * ORA, P)
  assert.equal(oss['1'].stato, 'completato-ipotesi')
  assert.equal(oss['1'].rimanenti, 600) // i pezzi non dimostrati non diventano venduti
  assert.equal(oss['1'].conferma, undefined)
})

test('regressione: 100 giorni via con 1.000 pezzi invenduti non diventa un successo confermato', () => {
  let oss = registraOsservazioni({}, [ordine(1, 1000)], null, [], T0 + G, P)
  oss = registraOsservazioni(oss, [], [], [], T0 + 101 * G, P)
  oss = registraOsservazioni(oss, [], [], [], T0 + 101 * G + 3 * ORA, P)
  assert.equal(oss['1'].stato, 'non-verificabile') // più vecchio di quanto lo storico di CCP conserva
  assert.equal(oss['1'].rimanenti, 1000)
  const [c] = calibra(Object.values(oss), ipotesi, T0 + 102 * G, P)
  assert.equal(c.pezzi, 0) // nessun riempimento inventato
  assert.equal(c.incerti, 1)
  assert.equal(c.ordini, 0) // e non aumenta la fiducia
  assert.equal(fattoreCalibrato(c), 1)
})

test('lo storico di CCP con 0 pezzi rimasti conferma il completamento; un annullamento resta annullato', () => {
  let oss = registraOsservazioni({}, [ordine(1, 600), ordine(2, 600)], null, [], T0 + G, P)
  oss = registraOsservazioni(oss, [], [
    { order_id: 1, state: 'expired', volume_remain: 0 },
    { order_id: 2, state: 'cancelled', volume_remain: 300 },
  ], [tx(9, T0 + 1.5 * G, 300)], T0 + 2 * G, P, copertoFinoA(T0 + 2 * G))
  assert.equal(oss['1'].stato, 'completato')
  assert.equal(oss['1'].conferma, 'storico')
  assert.equal(oss['1'].rimanenti, 0)
  assert.equal(oss['2'].stato, 'annullato')
  assert.equal(oss['2'].rimanenti, 300)
})

test('riempimento riconciliato con le transazioni: quantità vere, fine all\'ultima transazione', () => {
  let oss = registraOsservazioni({}, [ordine(1, 600)], null, [], T0 + G, P)
  const vendite = [tx(11, T0 + 1.5 * G, 400), tx(12, T0 + 2.5 * G, 200), tx(10, T0 + 0.5 * G, 400)] // la 10 è di prima: già contata
  oss = registraOsservazioni(oss, [], null, vendite, T0 + 3 * G, P, copertoFinoA(T0 + 3 * G))
  assert.equal(oss['1'].stato, 'completato')
  assert.equal(oss['1'].conferma, 'transazioni')
  assert.equal(oss['1'].rimanenti, 0)
  assert.equal(oss['1'].fine, T0 + 2.5 * G)
  assert.deepEqual(oss['1'].transazioni, [11, 12])
  // Rileggere non attribuisce di nuovo le stesse transazioni
  const ancora = registraOsservazioni(oss, [], null, vendite, T0 + 4 * G, P, copertoFinoA(T0 + 4 * G))
  assert.deepEqual(ancora['1'].transazioni, [11, 12])
})

test('una transazione non va a due ordini compatibili: resta l\'incertezza', () => {
  let oss = registraOsservazioni({}, [ordine(1, 600), ordine(2, 600)], null, [], T0 + G, P)
  oss = registraOsservazioni(oss, [], null, [tx(11, T0 + 1.5 * G, 600)], T0 + 2 * G, P, copertoFinoA(T0 + 2 * G))
  assert.equal(oss['1'].stato, 'in-attesa')
  assert.equal(oss['2'].stato, 'in-attesa')
  assert.equal(oss['1'].rimanenti, 600)
  assert.equal(oss['2'].rimanenti, 600)
})

test('transazioni senza quantità, fuori dai periodi letti o in eccesso non dimostrano niente', () => {
  const prima = registraOsservazioni({}, [ordine(1, 600)], null, [], T0 + G, P)
  const senzaQuantita = { date: iso(T0 + 1.5 * G), type_id: 34, location_id: 60003760, is_buy: false }
  let oss = registraOsservazioni(prima, [], null, [senzaQuantita], T0 + 2 * G, P, copertoFinoA(T0 + 2 * G))
  assert.equal(oss['1'].rimanenti, 600)
  oss = registraOsservazioni(prima, [], null, [tx(11, T0 + 1.5 * G, 600)], T0 + 2 * G, P, [{ da: iso(T0 + 1.6 * G), a: iso(T0 + 2 * G) }])
  assert.equal(oss['1'].rimanenti, 600) // c'è un buco nei periodi letti
  oss = registraOsservazioni(prima, [], null, [tx(11, T0 + 1.5 * G, 700)], T0 + 2 * G, P, copertoFinoA(T0 + 2 * G))
  assert.equal(oss['1'].rimanenti, 600) // più pezzi di quelli mancanti: c'era un altro ordine
  oss = registraOsservazioni(prima, [], null, [tx(11, T0 + 1.5 * G, 600)], T0 + 2 * G, P)
  assert.equal(oss['1'].rimanenti, 600) // nessuna copertura nota
})

test('migrazione: un «completato» salvato dalla versione vecchia torna incerto e non entra nei conti', () => {
  const vecchio: Osservazione = { ...oss(1, 5, 1000), conferma: undefined }
  const m = migraOsservazione(vecchio)
  assert.equal(m.stato, 'completato-ipotesi')
  assert.equal(m.pezziIgnoti, true)
  assert.deepEqual(migraOsservazione(m), m)
  assert.equal(calibra([vecchio], ipotesi, T0 + 10 * G, P).length, 0)
})

const oss = (id: number, giorni: number, venduti: number, stato: Osservazione['stato'] = 'completato'): Osservazione => ({
  id, typeId: 34, luogoId: 60003760, acquisto: false, totali: 1000, rimanenti: 1000 - venduti, prezzo: 10,
  inizio: T0, ultimaVista: T0 + giorni * G, fine: stato === 'aperto' ? undefined : T0 + giorni * G,
  modifiche: 0, scambiGiorno: 5000, stato, conferma: stato === 'completato' ? 'storico' : undefined,
})
const ipotesi = 0.0125 // ipotesi di prova (la vecchia prudente: 25% × 5%)

test('pochi dati: niente correzione (affidabilità bassa, fattore 1)', () => {
  const [c] = calibra([oss(1, 1, 1000)], ipotesi, T0 + 10 * G, P) // riempito in un giorno: quota osservata alta
  assert.equal(c.affidabilita, 'bassa')
  assert.equal(fattoreCalibrato(c), 1)
  assert.ok(c.fattore < 2.5) // e comunque il peso è piccolo
})

test('tempi sottostimati in modo sistematico vengono corretti, con il limite', () => {
  // 5 ordini, ognuno ha venduto solo 50 pezzi in 5 giorni: molto meno dell'ipotesi
  const lenti = [1, 2, 3, 4, 5].map((i) => oss(i, 5, 50))
  const [c] = calibra(lenti, ipotesi, T0 + 30 * G, P)
  assert.equal(c.affidabilita, 'alta')
  assert.ok(c.quotaOsservata! < ipotesi)
  assert.ok(fattoreCalibrato(c) < 1)
  assert.ok(fattoreCalibrato(c) >= 0.2)
})

test('contano anche gli ordini aperti e annullati: non solo i successi', () => {
  const soloSuccessi = calibra([oss(1, 2, 1000), oss(2, 2, 1000), oss(3, 2, 1000)], ipotesi, T0 + 30 * G, P)[0]
  const conFallimenti = calibra(
    [oss(1, 2, 1000), oss(2, 2, 1000), oss(3, 2, 1000), oss(4, 20, 10, 'annullato'), oss(5, 15, 0, 'aperto')],
    ipotesi, T0 + 15 * G, P,
  )[0]
  assert.ok(conFallimenti.quotaUsata < soloSuccessi.quotaUsata)
  assert.equal(conFallimenti.annullati, 1)
})

test('osservazioni duplicate non aumentano la fiducia', () => {
  const o = registraOsservazioni({}, [ordine(1, 500), ordine(1, 500)], null, [], T0 + 6 * G, P)
  assert.equal(Object.keys(o).length, 1)
})

test('in attesa di conferma: non entra nella calibrazione', () => {
  const c = calibra([{ ...oss(1, 3, 100), stato: 'in-attesa' }], ipotesi, T0 + 5 * G, P)
  assert.equal(c.length, 0)
})

test('regressione: acquisti e vendite hanno calibrazioni separate', () => {
  // 5 vendite lente (50 pezzi in 5 giorni) e 5 acquisti rapidissimi (1.000 pezzi in un giorno)
  const vendite = [1, 2, 3, 4, 5].map((i) => oss(i, 5, 50))
  const acquisti = [6, 7, 8, 9, 10].map((i) => ({ ...oss(i, 1, 1000), acquisto: true, fine: T0 + 3 * G, ultimaVista: T0 + 3 * G }))
  const soloVendite = calibra(vendite, ipotesi, T0 + 30 * G, P)
  const insieme = calibra([...vendite, ...acquisti], ipotesi, T0 + 30 * G, P)
  assert.equal(insieme.length, 2)
  const mappa = new Map(insieme.map((c) => [chiaveCalibrazione(c.typeId, c.luogoId, c.acquisto), c]))
  const v = mappa.get(chiaveCalibrazione(34, 60003760, false))!
  const a = mappa.get(chiaveCalibrazione(34, 60003760, true))!
  // Gli acquisti rapidi non accelerano le vendite: stesso fattore che senza acquisti
  assert.equal(v.fattore, soloVendite[0].fattore)
  assert.ok(v.fattore < 1 && a.fattore > 1)
  const f = fattoriCalibrati(mappa, 34, 60003760)
  assert.equal(f.vendita, v.fattore)
  assert.equal(f.acquisto, a.fattore)
  // Un lato senza dati resta all'ipotesi, senza prendere il fattore dell'altro
  assert.equal(fattoriCalibrati(new Map([[chiaveCalibrazione(34, 60003760, true), a]]), 34, 60003760).vendita, 1)
})
