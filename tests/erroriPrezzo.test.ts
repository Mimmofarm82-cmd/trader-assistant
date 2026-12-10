import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analizzaErrore, leggiStorico, puoEssereErrore, type DatiErrore, type ParametriErrori } from '../src/lib/analisiErrori.ts'

const HUB = { stazione: 60003760, sistema: 30000142, regione: 10000002 }
const ALTRA_STAZIONE = 60003466
const ADESSO = Date.UTC(2026, 11, 9, 12)
const PAR: ParametriErrori = { sconto: 0.3, guadagnoMinimo: 1000, giorniConScambiMinimi: 3, giorniRivendita: 7, quotaRivendita: 0.1, variazioneMassima: 3 }
const TASSE = { vendita: 0.05, broker: 0.02 }

const vende = (id: number, prezzo: number, pezzi: number, luogo = HUB.stazione) => ({
  order_id: id,
  type_id: 34,
  location_id: luogo,
  system_id: HUB.sistema,
  price: prezzo,
  volume_remain: pezzi,
  is_buy_order: false,
})
const compra = (id: number, prezzo: number, pezzi: number, altro: { min_volume?: number; luogo?: number; range?: string } = {}) => ({
  order_id: id,
  type_id: 34,
  location_id: altro.luogo ?? HUB.stazione,
  system_id: HUB.sistema,
  price: prezzo,
  volume_remain: pezzi,
  min_volume: altro.min_volume ?? 1,
  range: altro.range ?? 'station',
  is_buy_order: true,
})
/** Sette giorni di storico: `media` e `volume` al giorno; `recenti` cambia la media dei due giorni più vicini. */
const storia = (media = 100, volume = 1000, giorni = 7, recenti?: number) =>
  Array.from({ length: giorni }, (_, i) => ({
    date: new Date(ADESSO - (i + 1) * 86_400_000).toISOString().slice(0, 10),
    volume,
    average: recenti !== undefined && i < 2 ? recenti : media,
  }))
const dati = (ordini: DatiErrore['ordini'], altro: Partial<DatiErrore> = {}): DatiErrore => ({
  typeId: 34,
  hub: HUB,
  ordini,
  storia: storia(),
  tasse: TASSE,
  cassa: null,
  adesso: ADESSO,
  ...altro,
})
const errore = (d: DatiErrore, p = PAR) => {
  const e = analizzaErrore(d, p)
  assert.ok('errore' in e, `atteso un errore, motivo: ${'motivo' in e ? e.motivo : ''}`)
  return e.errore
}
const vicino = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} invece di ${b}`)

test('Errore singolo: guadagno dopo tassa e commissione, rivendendo un tick sotto il prezzo giusto', () => {
  const e = errore(dati([vende(1, 50, 100), vende(2, 100, 500)]))
  assert.equal(e.ordineId, 1)
  assert.equal(e.giusto, 100)
  assert.equal(e.daComprare, 100)
  assert.equal(e.prezzoLimite, 50)
  assert.equal(e.conOrdine.prezzo, 99.99)
  assert.equal(e.conOrdine.capacita, 700) // 1000 al giorno × 7 giorni × 10%
  vicino(e.guadagno, 100 * (99.99 * 0.93 - 50))
  vicino(e.sconto, 0.5)
})

test('Più ordini sbagliati insieme (prima: il secondo venditore era sbagliato anche lui e l’errore spariva)', () => {
  const e = errore(dati([vende(1, 40, 50), vende(2, 45, 30), vende(3, 100, 500)]))
  assert.deepEqual(
    e.ordini.map((o) => [o.ordineId, o.daComprare]),
    [
      [1, 50],
      [2, 30],
    ],
  )
  assert.equal(e.pezzi, 80)
  assert.equal(e.prezzoLimite, 45)
  assert.equal(e.riferimento, 100)
})

test('Vendita subito ai compratori della stazione quando rende più di un ordine; quantità minima e altre stazioni rispettate', () => {
  const ordini = [
    vende(1, 50, 100),
    vende(2, 100, 500),
    compra(10, 99, 30), // netto 94,05: meglio dell'ordine (92,99)
    compra(11, 99.5, 500, { min_volume: 1000 }), // vuole almeno 1000 pezzi: non compra
    compra(12, 99.9, 500, { luogo: ALTRA_STAZIONE }), // raggio «stazione» in un'altra stazione: non raggiungibile
  ]
  const e = errore(dati(ordini))
  assert.equal(e.subito.pezzi, 30)
  assert.equal(e.subito.prezzoMinimo, 99)
  assert.equal(e.conOrdine.pezzi, 70)
  vicino(e.guadagno, 30 * (99 * 0.95 - 50) + 70 * (99.99 * 0.93 - 50))
})

test('Un compratore che riceverebbe meno del suo minimo non conta: i pezzi vanno all’ordine', () => {
  const ordini = [vende(1, 50, 100), vende(2, 100, 500), compra(10, 99.8, 20), compra(11, 99.5, 80, { min_volume: 50 })]
  // Con 3000 ISK si comprano 60 pezzi: 20 al primo compratore, 40 al secondo (che ne vuole almeno 50)
  const e = errore(dati(ordini, { cassa: 3000 }))
  assert.equal(e.daComprare, 60)
  assert.equal(e.subito.pezzi, 20)
  assert.equal(e.conOrdine.pezzi, 40)
  assert.equal(e.limite, 'cassa')
})

test('Si conta solo quello che il mercato riassorbe (prima: tutti i pezzi, come se si vendessero da soli)', () => {
  // Oggetto caro e poco scambiato: 10 pezzi al giorno, se ne rivendono 7 in 7 giorni
  const e = errore(dati([vende(1, 500_000, 100), vende(2, 1_000_000, 5)], { storia: storia(1_000_000, 10) }), {
    ...PAR,
    guadagnoMinimo: 1_000_000,
  })
  assert.equal(e.daComprare, 7)
  assert.equal(e.scartati, 93)
  assert.equal(e.limite, 'rivendita')
  vicino(e.guadagno, 7 * (999_900 * 0.93 - 500_000)) // circa 3 milioni, non 50 come diceva il calcolo di prima
})

test('La cassa limita gli acquisti, e senza portafoglio letto lo si dice', () => {
  const e = errore(dati([vende(1, 50, 100), vende(2, 100, 500)], { cassa: 2000 }))
  assert.equal(e.daComprare, 40)
  assert.equal(e.limite, 'cassa')
  assert.equal(e.cassaNota, true)
  assert.equal(errore(dati([vende(1, 50, 100), vende(2, 100, 500)])).cassaNota, false)
  assert.deepEqual(analizzaErrore(dati([vende(1, 50, 100), vende(2, 100, 500)], { cassa: 10 }), PAR), { motivo: 'senza-cassa' })
})

test('Dopo le tasse un errore piccolo non vale (prima: guadagno contato prima delle tasse)', () => {
  // Lordo (100 − 69) × 100 = 3100 ISK; netto (99,99 × 0,93 − 69) × 100 ≈ 2399 ISK
  const e = analizzaErrore(dati([vende(1, 69, 100), vende(2, 100, 500)]), { ...PAR, guadagnoMinimo: 3000 })
  assert.equal('motivo' in e && e.motivo, 'guadagno-basso')
  assert.ok('guadagno' in e && Math.abs(e.guadagno! - 100 * (99.99 * 0.93 - 69)) < 1e-6)
})

test('Media non affidabile o prezzo che scende: nessun errore segnalato', () => {
  const ordini = [vende(1, 50, 100), vende(2, 100, 500)]
  assert.deepEqual(analizzaErrore(dati(ordini, { storia: storia(100, 1000, 2) }), PAR), { motivo: 'storico-scarso' })
  assert.deepEqual(analizzaErrore(dati(ordini, { storia: storia(100, 1000, 7, 60) }), PAR), { motivo: 'prezzo-in-calo' })
  // Tutti i venditori molto sotto la media: è il mercato che è sceso
  assert.deepEqual(analizzaErrore(dati([vende(1, 50, 100), vende(2, 55, 500)]), PAR), { motivo: 'nessun-riferimento' })
  assert.deepEqual(analizzaErrore(dati([vende(1, 50, 100)]), PAR), { motivo: 'pochi-venditori' })
})

test('Un venditore economico in un’altra stazione non è un errore dell’hub; nessuno sotto soglia, nessun errore', () => {
  assert.deepEqual(analizzaErrore(dati([vende(1, 20, 100, ALTRA_STAZIONE), vende(2, 100, 500), vende(3, 101, 50)]), PAR), {
    motivo: 'nessun-errore',
  })
  // Il prezzo giusto è il più basso fra primo venditore normale e media: 75 non è il 30% sotto 100
  assert.deepEqual(analizzaErrore(dati([vende(1, 75, 100), vende(2, 100, 500)]), PAR), { motivo: 'nessun-errore' })
})

test('Il prezzo giusto è prudente: con il primo venditore normale sotto la media si usa lui', () => {
  const e = errore(dati([vende(1, 50, 100), vende(2, 80, 500)]))
  assert.equal(e.giusto, 80)
  assert.equal(e.conOrdine.prezzo, 79.99)
  vicino(e.sconto, 1 - 50 / 80)
})

test('Mercato che salta di continuo: la media non vale e non si segnala niente (prima: errore segnalato)', () => {
  // Prezzi medi dei giorni fra 30 e 120: nessun prezzo giusto
  const storia = [30, 120, 40, 110, 35, 100, 90].map((media, i) => ({
    date: new Date(ADESSO - (7 - i) * 86_400_000).toISOString().slice(0, 10),
    volume: 1000,
    average: media,
  }))
  assert.deepEqual(analizzaErrore(dati([vende(1, 20, 100), vende(2, 100, 500)], { storia }), PAR), { motivo: 'prezzo-instabile' })
})

test('Prezzo crollato ieri, con un venditore caro rimasto indietro: non è un errore (prima: errore segnalato)', () => {
  // Media dei 7 giorni circa 100, ma l'ultimo giorno si è scambiato a 55 e quasi tutti vendono lì
  const storia = [100, 100, 100, 100, 100, 85, 55].map((media, i) => ({
    date: new Date(ADESSO - (7 - i) * 86_400_000).toISOString().slice(0, 10),
    volume: 1000,
    average: media,
  }))
  const ordini = [vende(1, 52, 300), vende(2, 54, 200), vende(3, 55, 500), vende(4, 150, 2)]
  assert.deepEqual(analizzaErrore(dati(ordini, { storia }), PAR), { motivo: 'nessun-errore' })
  // Con il prezzo dell'ultimo giorno a 100 invece l'errore c'è
  const stabile = storia.map((g) => ({ ...g, average: 100 }))
  assert.ok('errore' in analizzaErrore(dati([vende(1, 52, 300), vende(4, 100, 2)], { storia: stabile }), PAR))
})

test('Controllo senza ordini: si scarta solo quello che non può essere un errore che vale la pena', () => {
  const r = leggiStorico(storia(1000, 10_000), ADESSO, PAR)
  assert.ok('riassunto' in r)
  const { riassunto } = r
  assert.equal(riassunto.tetto, 1000)
  const tasse = { vendita: 0.05 }
  const par = { ...PAR, guadagnoMinimo: 1_000_000 }
  assert.equal(puoEssereErrore(800, 100_000, 0, riassunto, par, tasse, null), false) // non abbastanza sotto
  assert.equal(puoEssereErrore(600, 10, 0, riassunto, par, tasse, null), false) // troppo pochi pezzi: al massimo 3.500 ISK
  assert.equal(puoEssereErrore(600, 10_000, 0, riassunto, par, tasse, null), true)
  assert.equal(puoEssereErrore(600, 10_000, 0, riassunto, par, tasse, 600_000), false) // la cassa ne paga 1.000: 350.000 ISK
  assert.equal(puoEssereErrore(600, 10, 200_000, riassunto, par, tasse, null), true) // un compratore che paga molto
})
