import test from 'node:test'
import assert from 'node:assert/strict'
import { calibra, fattoreCalibrato, registraOsservazioni, type OrdineVisto, type Osservazione } from '../src/lib/apprendimento.ts'

const P = {
  giorniFiducia: 10, fattoreMinimo: 0.2, fattoreMassimo: 2.5, giorniMassimiPerOrdine: 90, attesaStoricoMs: 2 * 3_600_000,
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

test('ordine sparito e assente dallo storico dopo l\'attesa: completato, fine all\'ultima vendita', () => {
  let oss = registraOsservazioni({}, [ordine(1, 600)], null, [], T0 + G, P)
  oss = registraOsservazioni(oss, [], [], [], T0 + 3 * G, P)
  assert.equal(oss['1'].stato, 'in-attesa') // appena sparito: non lo do per venduto
  const vendita = { date: new Date(T0 + 2.5 * G).toISOString(), type_id: 34, location_id: 60003760, is_buy: false }
  oss = registraOsservazioni(oss, [], [], [vendita], T0 + 3 * G + 3 * 3_600_000, P)
  assert.equal(oss['1'].stato, 'completato')
  assert.equal(oss['1'].rimanenti, 0)
  assert.equal(oss['1'].fine, T0 + 2.5 * G)
})

const oss = (id: number, giorni: number, venduti: number, stato: Osservazione['stato'] = 'completato'): Osservazione => ({
  id, typeId: 34, luogoId: 60003760, acquisto: false, totali: 1000, rimanenti: 1000 - venduti, prezzo: 10,
  inizio: T0, ultimaVista: T0 + giorni * G, fine: stato === 'aperto' ? undefined : T0 + giorni * G,
  modifiche: 0, scambiGiorno: 5000, stato,
})
const ipotesi = 0.0125 // prudente: 25% × 5%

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
