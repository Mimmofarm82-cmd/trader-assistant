import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  esitoDalloStorico,
  riconciliaSparito,
  transazioniDellOrdine,
  type OrdineSparito,
} from '../src/lib/riconciliaOrdini.ts'

const ORA = 3_600_000
const G = 24 * ORA
const T0 = Date.parse('2026-12-01T00:00:00Z')
const REGOLE = { attesaStoricoMs: 2 * ORA, giorniStoricoOrdini: 90 }
const iso = (ms: number) => new Date(ms).toISOString()

const sparito = (extra: Partial<OrdineSparito> = {}): OrdineSparito => ({
  id: 1,
  typeId: 34,
  luogoId: 60003760,
  acquisto: false,
  rimanenti: 10,
  vistoIl: T0,
  sparitoDa: T0 + ORA,
  inizio: T0 - G,
  ...extra,
})
const nessuna = () => null

test('storico non leggibile: resta in verifica anche dopo ore, senza pezzi', () => {
  for (const dopo of [3 * ORA, 2 * G, 30 * G]) {
    const r = riconciliaSparito(sparito(), { letto: false }, nessuna, T0 + ORA + dopo, REGOLE)
    assert.equal(r.stato, 'in-verifica')
    assert.equal(r.motivo, 'storico-non-disponibile')
    assert.equal(r.pezzi, 0)
    assert.equal(r.rimanenti, 10)
  }
  // Oltre quello che lo storico di CCP conserva non si potrà più verificare: avviso, mai pezzi venduti
  const tardi = riconciliaSparito(sparito(), { letto: false }, nessuna, T0 + 91 * G, REGOLE)
  assert.equal(tardi.stato, 'non-confermato')
  assert.equal(tardi.pezzi, 0)
})

test('storico letto ma ordine assente: in verifica durante l’attesa, poi «non confermato» senza pezzi', () => {
  const vuoto = { letto: true as const, chiusi: [] }
  assert.equal(riconciliaSparito(sparito(), vuoto, nessuna, T0 + 2 * ORA, REGOLE).stato, 'in-verifica')
  const r = riconciliaSparito(sparito(), vuoto, nessuna, T0 + 4 * ORA, REGOLE)
  assert.equal(r.stato, 'non-confermato')
  assert.equal(r.motivo, 'assente-dallo-storico')
  assert.equal(r.pezzi, 0)
  // Un ordine più vecchio dello storico di CCP: l'assenza non dice niente
  const vecchio = riconciliaSparito(sparito({ inizio: T0 - 100 * G }), vuoto, nessuna, T0 + 4 * ORA, REGOLE)
  assert.equal(vecchio.motivo, 'fuori-dallo-storico')
})

test('lo storico di CCP decide i pezzi: anche un ordine scaduto può aver venduto in parte', () => {
  const r = riconciliaSparito(sparito(), { letto: true, chiusi: [{ order_id: 1, state: 'expired', volume_remain: 5 }] }, nessuna, T0 + 2 * ORA, REGOLE)
  assert.deepEqual([r.stato, r.pezzi, r.rimanenti, r.conferma], ['scaduto', 5, 5, 'storico'])
  assert.equal(esitoDalloStorico(10, { order_id: 1, state: 'expired', volume_remain: 0 }).stato, 'completato')
  assert.equal(esitoDalloStorico(10, { order_id: 1, state: 'cancelled', volume_remain: 10 }).pezzi, 0)
})

test('transazioni: confermano solo se l’ordine è l’unico che poteva riceverle e il periodo è letto per intero', () => {
  const x = sparito()
  const copertura = [{ da: iso(T0 - G), a: iso(T0 + 2 * G) }]
  const vendita = { transaction_id: 7, quantity: 4, date: iso(T0 + 30 * 60_000), type_id: 34, location_id: 60003760, is_buy: false }
  const sola = transazioniDellOrdine(x, [], [vendita], new Set(), copertura)
  assert.deepEqual(sola && { pezzi: sola.pezzi, ids: sola.ids }, { pezzi: 4, ids: [7] })
  // Un altro ordine aperto dello stesso oggetto, lato e stazione: ambigua, niente attribuzione
  const altro = { id: 2, typeId: 34, luogoId: 60003760, acquisto: false }
  assert.equal(transazioniDellOrdine(x, [altro], [vendita], new Set(), copertura), null)
  // In un'altra stazione non disturba
  assert.ok(transazioniDellOrdine(x, [{ ...altro, luogoId: 1 }], [vendita], new Set(), copertura))
  // Periodo non letto per intero, transazione già usata, stazione ignota: niente
  assert.equal(transazioniDellOrdine(x, [], [vendita], new Set(), [{ da: iso(T0 + 2 * ORA), a: iso(T0 + G) }]), null)
  assert.equal(transazioniDellOrdine(x, [], [vendita], new Set([7]), copertura), null)
  assert.equal(transazioniDellOrdine({ ...x, luogoId: undefined }, [], [vendita], new Set(), copertura), null)
  // Parziale: 4 pezzi confermati, gli altri 6 restano da spiegare
  const r = riconciliaSparito(x, { letto: false }, () => transazioniDellOrdine(x, [], [vendita], new Set(), copertura), T0 + 5 * ORA, REGOLE)
  assert.deepEqual([r.stato, r.pezzi, r.rimanenti, r.conferma], ['in-verifica', 4, 6, 'transazioni'])
})
