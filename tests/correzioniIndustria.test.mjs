import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Prove in più sulle correzioni V01–V04 della verifica del 9/12/2026, oltre al file consegnato con la
// verifica (tests/verificaIndustria.test.mjs). Sul commit 963cce3 (prima delle correzioni) passa solo il
// confronto con la somma diretta per n piccoli: le prove «prima: falliva» mostrano il difetto, le altre
// usano campi e funzioni nuovi (completa, copieDai, mieiConCopie, migliore) che prima non c'erano.
// Nessuna chiamata a EVE: fetch è finto. Le quotazioni sono inventate.
const root = resolve(process.env.TRADER_ASSISTANT_ROOT ?? process.cwd())
const require = createRequire(resolve(root, 'package.json'))
const { createServer } = await import(pathToFileURL(require.resolve('vite')).href)
const fetchOriginale = globalThis.fetch
const memory = new Map([['ta.impostazioni', JSON.stringify({ lingua: 'it' })]])
globalThis.localStorage = {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
  key: (i) => [...memory.keys()][i] ?? null,
  get length() { return memory.size },
}
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} }
globalThis.window = { location: { origin: 'http://localhost:5173', search: '' }, addEventListener() {}, removeEventListener() {} }
globalThis.fetch = async () => { throw new Error('Rete non prevista') }
const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom' })
after(async () => { globalThis.fetch = fetchOriginale; await server.close() })
const industria = await server.ssrLoadModule('/src/lib/industria.ts')
const lotto = await server.ssrLoadModule('/src/lib/lotto.ts')
const piano = await server.ssrLoadModule('/src/lib/piano.ts')

const ora = Date.UTC(2026, 11, 9, 12)
const relativo = (a, b, tolleranza, msg = '') =>
  assert.ok(Math.abs(a - b) <= tolleranza * Math.abs(b), `${msg} ${a} invece di ${b}`)

// ---------- fixture (come nel file della verifica) ----------
const originale = { originale: true, me: 0, te: 0, run: Infinity, copie: 0, occupati: 0 }
const prezzo = (sell, buy, buyVolume = 10) => ({
  sell: { min: String(sell), percentile: String(sell), volume: '100000', orderCount: '10' },
  buy: { max: String(buy), volume: String(buyVolume) },
})
const prezzi = { 11: prezzo(10, 9, 100000), 22: prezzo(2100, 2000, 1), 33: prezzo(2100, 2000, 1), 55: prezzo(50, 40, 100000) }
const ricetta = { blueprint: 222, prodotto: 22, quantita: 1, tempo: 3600, materiali: [{ id: 11, q: 100 }], skill: [], tech: 1, invenzione: null }
const par = {
  me: 0, te: 0, decryptor: 0, alpha: false,
  indici: { produzione: 0.01, invenzione: 0.01, copia: 0.01 },
  modoVendita: 'subito', tasse: { vendita: 0.04, broker: 0.02 }, skill: new Map(),
  miei: new Map([[222, originale]]), linee: 2, laboratori: 2,
}
const dati = (r = ricetta, extra = {}) => ({
  ricetta: r, par, prezzi, adjusted: new Map([[11, 10], [55, 50]]),
  orizzonteGiorni: 7, cassa: 1000000, vendutiAlGiorno: 1000, quotaMercato: 0.1, trasporto: false, ...extra,
})
const ordine = (id, price, volume_remain) => ({
  order_id: id, type_id: 22, location_id: 60003760, system_id: 30000142, regione: 10000002,
  price, volume_remain, min_volume: 1, is_buy_order: true, range: 'station',
})
const book = (ordini) => ({ ordini, luogo: 60003760, sistema: 30000142, regione: 10000002, ora })
const risorse = () => ({ ora, orizzonteGiorni: 7, cassa: 1000000, scorte: new Map(), linee: [ora, ora], laboratori: [ora, ora], originali: new Map() })
const candidato = (d) => ({ dati: d, runDaSolo: lotto.cercaLotto(d, 'utile').scelto?.run ?? 0 })
const t2 = (bp, prodotto, blueprintT1 = 111) => ({
  ...ricetta, blueprint: bp, prodotto, tech: 2,
  invenzione: {
    blueprintT1, probabilita: 1, run: 1, tempo: 3600, materiali: [{ id: 55, q: 1 }], skill: [], codifica: 0,
    materialiT1: [{ id: 11, q: 100 }], copiaT1: { tempo: 1800, runMassimi: 10 },
  },
})
const copiaT1 = (run, itemId) => ({ originale: false, me: 0, te: 0, run, copie: 1, runCopie: [run], idCopie: [itemId], occupati: 0 })

// ---------- V03: probabilità binomiale stabile ----------

/** Somma diretta dei termini: esatta (in double) per n piccoli, usata come confronto indipendente. */
function sommaDiretta(k, n, p) {
  let s = 0
  for (let i = Math.max(0, k); i <= n; i++) {
    let c = 1
    for (let j = 1; j <= i; j++) c = (c * (n - i + j)) / j
    s += c * p ** i * (1 - p) ** (n - i)
  }
  return s
}

test('V03: per n piccoli le due code coincidono con la somma diretta', () => {
  for (let n = 1; n <= 40; n++)
    for (const p of [0.01, 0.1, 0.25, 0.4, 0.5, 0.75, 0.99])
      for (let k = 0; k <= n + 1; k++) {
        const atteso = Math.min(1, sommaDiretta(k, n, p))
        const x = industria.probabilitaAlmeno(k, n, p)
        assert.ok(Math.abs(x - atteso) <= 1e-12 + 1e-9 * atteso, `k=${k} n=${n} p=${p}: ${x} invece di ${atteso}`)
      }
})

test('V03: code rarissime e quasi certe restano tali, fino a 100.000 tentativi (prima: falliva)', () => {
  // Valore di confronto della verifica, calcolato in logaritmi con una formula indipendente
  relativo(industria.probabilitaAlmeno(1000, 2000, 0.4), 9.897223276899892e-20, 1e-6, 'P(X ≥ 1000 | 2000, 0,4)')
  // Media 40.000, deviazione circa 155: 50.000 successi sono quasi impossibili, 30.000 quasi certi
  assert.ok(industria.probabilitaAlmeno(50000, 100000, 0.4) < 1e-100)
  assert.ok(1 - industria.probabilitaAlmeno(30000, 100000, 0.4) < 1e-12)
  assert.ok(Math.abs(industria.probabilitaAlmeno(40000, 100000, 0.4) - 0.5) < 0.01)
  // Cala sempre se chiedo più successi
  let prima = 1
  for (const k of [1, 1000, 39000, 40000, 40500, 41000, 50000, 99999, 100000]) {
    const x = industria.probabilitaAlmeno(k, 100000, 0.4)
    assert.ok(x >= 0 && x <= prima + 1e-15, `k=${k}: ${x} dopo ${prima}`)
    prima = x
  }
})

test('V03: probabilità vicine a zero e a uno (prima: falliva)', () => {
  relativo(industria.probabilitaAlmeno(1, 10, 1e-12), 1e-11, 1e-6, 'un successo con p minuscola')
  relativo(industria.probabilitaAlmeno(2, 10, 1e-6), 45e-12, 1e-4, 'due successi con p piccola')
  relativo(1 - industria.probabilitaAlmeno(10, 10, 1 - 1e-12), 1e-11, 1e-3, 'tutti i successi con p quasi 1')
  assert.equal(industria.probabilitaAlmeno(0, 5, 0.4), 1)
  assert.equal(industria.probabilitaAlmeno(6, 5, 0.4), 0)
  assert.equal(industria.probabilitaAlmeno(3, 5, 0), 0)
  assert.equal(industria.probabilitaAlmeno(3, 5, 1), 1)
})

// ---------- V01: la convenienza non è monotona ----------

test('V01: anche oltre 128 run (ricerca limitata) il lotto che rende non sparisce (prima: falliva)', () => {
  const r = { ...ricetta, materiali: [{ id: 11, q: 60 }] }
  // 100 compratori a 1.000 ISK, poi tutti a 1 ISK: oltre 100 pezzi ogni run perde
  const b = book([ordine(1, 1000, 100), ordine(2, 1, 100000)])
  const d = dati(r, { par: { ...par, book: b, linee: 1 } })
  const res = lotto.cercaLotto(d, 'utile')
  assert.ok(res.massimo > 128, `massimo ${res.massimo}`)
  assert.equal(res.completa, false)
  assert.equal(lotto.accettabile(lotto.valutaLotto(d, res.massimo)), false, 'il lotto più grande perde')
  assert.ok(res.scelto, 'il lotto conveniente resta')
  assert.equal(res.scelto.run, 100, 'il migliore per utile è dove finiscono i compratori buoni')
  assert.equal(res.minimo, 1)
})

test('V01: fino a 128 run si provano tutte le quantità', () => {
  const r = { ...ricetta, materiali: [{ id: 11, q: 60 }] }
  const d = dati(r, { par: { ...par, book: book([ordine(1, 1000, 5), ordine(2, 1, 5)]), linee: 1 } })
  const res = lotto.cercaLotto(d, 'utile')
  assert.equal(res.completa, true)
  assert.equal(res.provate, res.massimo)
  assert.equal(res.scelto.run, 5)
  // Rendono abbastanza i lotti da 1 a 6 run (il sesto vende un pezzo a 1 ISK ma resta sopra il margine minimo), non il massimo
  assert.deepEqual(res.candidati.map((s) => s.run), [1, 2, 3, 4, 5, 6])
  assert.equal(lotto.accettabile(lotto.valutaLotto(d, res.massimo)), false)
})

// ---------- V02: copie prenotate da tutto il piano ----------

test('V02: una copia T1 usata per produrre non finanzia anche un’invenzione (prima: falliva)', () => {
  // Copia 222 con 5 run, nessun originale: il lotto T1 la consuma, il lotto T2 che si inventa da 222 resta fuori
  const miei = new Map([[222, copiaT1(5, 9001)]])
  const p1 = { ...par, miei, linee: 1 }
  const a = candidato(dati(ricetta, { par: p1, prezzi: { ...prezzi, 22: prezzo(2100, 2000, 100) } }))
  const b = candidato(dati(t2(444, 33, 222), { par: { ...p1, tentativi: 1 } }))
  assert.equal(a.runDaSolo, 5)
  assert.equal(b.runDaSolo, 1)
  const p = piano.pianifica([a, b], risorse(), 'utile')
  assert.equal(p.lotti.length, 1)
  const usati = p.lotti[0].scenario.calcolo.runCoperti + (p.lotti[0].scenario.calcolo.invenzione?.runCopieT1 ?? 0)
  assert.ok(usati <= 5, `usati ${usati} run su 5`)
  assert.equal(p.esclusi[0].motivo, 'copie')
  assert.equal(p.esclusi[0].blueprint, 222)
})

test('V02: una copia resta occupata finché il suo lavoro finisce; il piano scrive quale copia usa (prima: falliva)', () => {
  const miei = new Map([[111, copiaT1(2, 777)]])
  const pp = { ...par, miei, tentativi: 1 }
  const c = [candidato(dati(t2(444, 22), { par: pp })), candidato(dati(t2(445, 33), { par: pp }))]
  const p = piano.pianifica(c, risorse(), 'utile', 1)
  assert.equal(p.lotti.length, 2)
  const inv = p.lotti.map((l) => l.lavori.filter((x) => x.fase === 'invenzione'))
  assert.deepEqual(inv[0][0].copie, [777])
  // Due laboratori liberi, ma una copia sola: il secondo tentativo aspetta che la copia torni
  assert.ok(inv[1][0].inizio >= inv[0][0].fine, `il secondo inizia ${inv[1][0].inizio}, il primo finisce ${inv[0][0].fine}`)
})

test('V02: le copie di partenza si leggono una per una dai blueprint', () => {
  const miei = new Map([[111, { originale: false, me: 0, te: 0, run: 5, copie: 2, runCopie: [2, 3], idCopie: [5, 6], occupati: 0 }]])
  const copie = piano.copieDai([{ dati: dati(ricetta, { par: { ...par, miei } }), runDaSolo: 1 }], ora)
  assert.deepEqual(copie.get(111), [{ itemId: 5, run: 2, libera: ora }, { itemId: 6, run: 3, libera: ora }])
  copie.get(111)[1].run = 0
  const visti = piano.mieiConCopie(miei, copie)
  assert.deepEqual(visti.get(111).runCopie, [2])
  assert.equal(visti.get(111).run, 2)
  copie.get(111)[0].run = 0
  assert.equal(piano.mieiConCopie(miei, copie).has(111), false)
})

// ---------- V04: un solo significato di «rientro veloce» ----------

test('V04: il piano vuoto non vince mai, nemmeno con punteggi negativi (prima: falliva)', () => {
  assert.equal(piano.valorePiano([], 'rientro', ora), -Infinity)
  const s = { giorniCiclo: 3, giorniProduzione: 3, utile: 1000, costoEconomico: 10000, minutiAttivi: 10 }
  const l = { scenario: s, fineProduzione: ora + 3 * 86400000, fineVendite: ora + 3 * 86400000 }
  const pieno = { lotti: [l], valore: piano.valorePiano([l], 'rientro', ora), utile: 1000 }
  const vuoto = { lotti: [], valore: piano.valorePiano([], 'rientro', ora), utile: 0 }
  assert.ok(pieno.valore < 0)
  assert.equal(piano.migliore(pieno, vuoto), true)
  assert.equal(piano.migliore(vuoto, pieno), false)
})

test('V04: a pari rientro vince il piano con più utile', () => {
  const s = (utile) => ({ giorniCiclo: 2, giorniProduzione: 2, utile, costoEconomico: 10000, minutiAttivi: 10 })
  const l = (x) => ({ scenario: x, fineProduzione: ora + 2 * 86400000, fineVendite: ora + 2 * 86400000 })
  const uno = { lotti: [l(s(1000))], valore: piano.valorePiano([l(s(1000))], 'rientro', ora), utile: 1000 }
  const due = { lotti: [l(s(1000)), l(s(500))], valore: piano.valorePiano([l(s(1000)), l(s(500))], 'rientro', ora), utile: 1500 }
  assert.equal(uno.valore, due.valore)
  assert.equal(piano.migliore(due, uno), true)
})
