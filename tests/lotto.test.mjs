import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Motore dei lotti: lotto intero (non un run moltiplicato), limiti di linee, cassa, materiali,
// compratori e domanda, scorte al loro valore di vendita, obiettivi, componenti da produrre.
// Nessuna chiamata a EVE: fetch è finto.
const root = resolve(process.cwd())
const require = createRequire(resolve(root, 'package.json'))
const { createServer } = await import(pathToFileURL(require.resolve('vite')).href)
const originalFetch = globalThis.fetch
const memory = new Map()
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
memory.set('ta.impostazioni', JSON.stringify({ lingua: 'it' }))
const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom' })
after(async () => { globalThis.fetch = originalFetch; await server.close() })
const ind = await server.ssrLoadModule('/src/lib/industria.ts')
const lotto = await server.ssrLoadModule('/src/lib/lotto.ts')

const vicino = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ''} ${a} ≠ ${b}`)
const prezzi = {
  11: { sell: { min: '10', percentile: '10', volume: '100000', orderCount: '10' }, buy: { max: '9', volume: '100000' } },
  22: { sell: { min: '3000', percentile: '3000', volume: '1000', orderCount: '10' }, buy: { max: '2500', volume: '1000' } },
  44: { sell: { min: '1', percentile: '1', volume: '1000000', orderCount: '10' }, buy: { max: '0.5', volume: '1000000' } },
}
const adjusted = new Map([[11, 10], [44, 1]])
const t1 = { blueprint: 222, prodotto: 22, quantita: 1, tempo: 3600, materiali: [{ id: 11, q: 100 }], skill: [], tech: 1, invenzione: null }
const par = {
  me: 0, te: 0, decryptor: 0, alpha: false,
  indici: { produzione: 0.05, invenzione: 0.05, copia: 0.05 },
  modoVendita: 'ordine', tasse: { vendita: 0.04, broker: 0.02 }, skill: new Map(), miei: null, linee: 1,
}
const dati = (extra = {}) => ({
  ricetta: t1, par, prezzi, adjusted, orizzonteGiorni: 3, cassa: null, vendutiAlGiorno: null,
  quotaMercato: 0.1, trasporto: false, ...extra,
})
const limite = (r, tipo) => r.limiti.find((l) => l.tipo === tipo).run

test('ricerca del più grande e del più piccolo', () => {
  assert.equal(lotto.piuGrande((n) => n <= 37, 1000), 37)
  assert.equal(lotto.piuGrande(() => true, 50), 50)
  assert.equal(lotto.piuGrande(() => false, 10), 0)
  assert.equal(lotto.piuPiccolo((n) => n >= 13, 100), 13)
  assert.equal(lotto.piuPiccolo(() => false, 10), null)
})

test('il lotto si ricalcola per intero: 10 run costano meno di 10 volte un run (arrotondamento per lavoro)', () => {
  const r = { ...t1, materiali: [{ id: 11, q: 3 }] }
  const uno = lotto.valutaLotto(dati({ ricetta: r, par: { ...par, me: 10 } }), 1)
  const dieci = lotto.valutaLotto(dati({ ricetta: r, par: { ...par, me: 10 } }), 10)
  assert.equal(uno.calcolo.materiali[0].quantita, 3) // 2,7 → 3
  assert.equal(dieci.calcolo.materiali[0].quantita, 27)
  assert.ok(dieci.calcolo.costoMateriali < 10 * uno.calcolo.costoMateriali)
})

test('preventivo del lavoro: valore stimato e aliquote, per confrontarlo con il gioco', () => {
  const c = ind.calcola(t1, { ...par, run: 4 }, prezzi, adjusted)
  assert.equal(c.valoreStimato, 4000)
  assert.deepEqual(c.aliquote, { indice: 0.05, struttura: 0.0025, strutturaDichiarata: false, scc: 0.04, alpha: 0 })
  vicino(c.costoLavoro, 4000 * (0.05 + 0.0025 + 0.04))
})

test('cassa: il lotto si ferma ai run che puoi pagare (materiali e tasse dei lavori)', () => {
  // un run: 1000 di materiali + 92,5 di tasse = 1092,5
  const r = lotto.cercaLotto(dati({ cassa: 5000, vendutiAlGiorno: 1000 }), 'utile')
  assert.equal(limite(r, 'budget'), 4)
  assert.ok(r.scelto.cassa <= 5000)
  assert.equal(r.scelto.run, 4)
  assert.equal(r.vincolo, 'budget')
})

test('lavori da 36 o 48 ore entrano in un piano di più giorni; un originale fa un lavoro alla volta', () => {
  const lungo = { ...t1, tempo: 36 * 3600 }
  const una = lotto.cercaLotto(dati({ ricetta: lungo, par: { ...par, modoVendita: 'subito' } }), 'utile')
  assert.equal(limite(una, 'linee'), 2) // due run: 3 giorni
  // Due linee ma un blueprint solo: il blueprint resta nel lavoro, quindi un lavoro alla volta
  const unoSolo = lotto.cercaLotto(dati({ ricetta: lungo, par: { ...par, modoVendita: 'subito', linee: 2 } }), 'utile')
  assert.equal(limite(unoSolo, 'linee'), 2)
  assert.deepEqual(lotto.valutaLotto(dati({ ricetta: lungo, par: { ...par, linee: 2 } }), 4).calcolo.lavori.map((l) => l.run), [4])
  const unOriginale = new Map([[222, { originale: true, me: 0, te: 0, run: Infinity, copie: 0, occupati: 0 }]])
  assert.deepEqual(lotto.valutaLotto(dati({ ricetta: lungo, par: { ...par, linee: 2, miei: unOriginale } }), 4).calcolo.lavori.map((l) => l.run), [4])
  // Due originali uguali e due linee: due lavori insieme
  const dueOriginali = new Map([[222, { originale: true, me: 0, te: 0, run: Infinity, copie: 0, originali: 2, occupati: 0 }]])
  const due = lotto.cercaLotto(dati({ ricetta: lungo, par: { ...par, modoVendita: 'subito', linee: 2, miei: dueOriginali } }), 'utile')
  assert.equal(limite(due, 'linee'), 4) // due lavori da 2 run: 3 giorni
  const quattro = lotto.valutaLotto(dati({ ricetta: lungo, par: { ...par, linee: 2, miei: dueOriginali } }), 4).calcolo
  assert.deepEqual(quattro.lavori.map((l) => [l.run, l.origine, l.secondi]), [[2, 'originale', 72 * 3600], [2, 'originale', 72 * 3600]])
  assert.equal(quattro.durata, 72 * 3600)
  const quarantotto = lotto.cercaLotto(dati({ ricetta: { ...t1, tempo: 48 * 3600 }, par: { ...par, modoVendita: 'subito' } }), 'utile')
  assert.equal(quarantotto.scelto.run, 1)
  const unGiorno = lotto.cercaLotto(dati({ ricetta: lungo, orizzonteGiorni: 1, par: { ...par, modoVendita: 'subito' } }), 'utile')
  assert.equal(unGiorno.massimo, 0)
  assert.equal(unGiorno.scelto, null)
})

test('domanda: con la tua quota delle vendite la cassa deve tornare entro l’orizzonte; gli obiettivi scelgono lotti diversi', () => {
  // 10 al giorno × quota 10% = 1 pezzo al giorno; un run dura un'ora
  const d = dati({ vendutiAlGiorno: 10 })
  const utile = lotto.cercaLotto(d, 'utile')
  assert.equal(limite(utile, 'domanda'), 2) // 2/24 + 2 giorni ≤ 3; con 3 run 3,125 giorni
  assert.equal(utile.vincolo, 'domanda')
  assert.deepEqual(utile.mancano, ['cassa'])
  assert.equal(utile.minimo, 1)
  assert.equal(utile.scelto.run, 2)
  const rientro = lotto.cercaLotto(d, 'rientro')
  assert.equal(rientro.scelto.run, 1)
  vicino(rientro.scelto.giorniCiclo, 1 / 24 + 1)
})

test('senza le vendite del prodotto: il limite non si applica e lo dico; il rendimento ripiega sull’utile', () => {
  const r = lotto.cercaLotto(dati(), 'rendimento')
  assert.deepEqual(r.mancano, ['cassa', 'vendite'])
  assert.equal(limite(r, 'domanda'), Infinity)
  assert.equal(r.ripiego, true)
  assert.equal(r.scelto.run, r.massimo)
  assert.equal(r.scelto.giorniCiclo, null)
})

test('vendita subito: il lotto non supera i compratori veri (3 + 4 pezzi)', () => {
  const ordine = (id, prezzo, volume) => ({ order_id: id, type_id: 22, location_id: 60003760, system_id: 30000142, price: prezzo, volume_remain: volume, is_buy_order: true, range: 'station', regione: 10000002 })
  const book = { ordini: [ordine(1, 2600, 3), ordine(2, 2500, 4)], luogo: 60003760, sistema: 30000142, regione: 10000002, ora: 0 }
  const r = lotto.cercaLotto(dati({ par: { ...par, modoVendita: 'subito', book } }), 'utile')
  assert.equal(limite(r, 'compratori'), 7)
  assert.equal(r.limiti.find((l) => l.tipo === 'compratori').stimato, false)
  assert.equal(r.scelto.run, 7)
  assert.equal(r.scelto.calcolo.vendita.residuo, 0)
})

test('copie T1: il lotto non supera i loro run, e ogni copia è un lavoro a sé', () => {
  const miei = new Map([[222, { originale: false, me: 10, te: 20, run: 5, copie: 2, runCopie: [2, 3], occupati: 0 }]])
  const r = lotto.cercaLotto(dati({ par: { ...par, miei }, vendutiAlGiorno: 1000 }), 'utile')
  assert.equal(limite(r, 'blueprint'), 5)
  assert.equal(r.scelto.run, 5)
  assert.deepEqual(r.scelto.calcolo.lavori.map((l) => l.run), [3, 2])
  assert.deepEqual(r.scelto.calcolo.blocchi, [])
  assert.deepEqual(ind.lavoriDelleCopie(miei.get(222), 4), [3, 1])
})

test('scorte: riducono la cassa, ma valgono quanto incasseresti vendendole (non zero, non due volte)', () => {
  const s = lotto.valutaLotto(dati({ scorte: new Map([[11, 250]]) }), 10)
  assert.deepEqual(s.scorte, [{ id: 11, usati: 250, valore: 250 * 9 * 0.96, prudente: false }])
  vicino(s.cassa, 10000 - 2500 + 925)
  vicino(s.costoEconomico, 10000 + 925 - 2500 + 2160)
  vicino(s.utile, s.calcolo.ricavo - s.costoEconomico)
  // senza scorte l'utile è più basso di quanto si risparmia rispetto a ricomprarle (2500 − 2160)
  const senza = lotto.valutaLotto(dati(), 10)
  vicino(s.utile - senza.utile, 2500 - 2160)
})

test('il lotto minimo è il più piccolo con il margine minimo; un dato di CCP che manca non dà consigli', () => {
  const r = { ...t1, materiali: [{ id: 11, q: 3 }] }
  const caro = { ...prezzi, 22: { ...prezzi[22], sell: { ...prezzi[22].sell, min: '36' } } }
  const d = dati({ ricetta: r, par: { ...par, me: 10 }, prezzi: caro, vendutiAlGiorno: 100000 })
  const res = lotto.cercaLotto(d, 'utile')
  assert.ok(res.minimo > 1)
  assert.ok(lotto.valutaLotto(d, res.minimo).margine >= 0.1)
  assert.ok(lotto.valutaLotto(d, res.minimo - 1).margine < 0.1)
  const senzaIndice = lotto.cercaLotto(dati({ par: { ...par, indici: { ...par.indici, produzione: NaN } }, vendutiAlGiorno: 1000 }), 'utile')
  assert.equal(senzaIndice.minimo, null)
  assert.equal(senzaIndice.scelto, null)
})

test('stress: prodotto più basso, materiali più cari, vendita più lenta', () => {
  const s = lotto.valutaLotto(dati({ vendutiAlGiorno: 10 }), 2)
  vicino(s.stress.prodotto, s.calcolo.ricavo * 0.9 - s.costoEconomico)
  vicino(s.stress.materiali, s.utile - s.daComprare * 0.1)
  vicino(s.stress.tutti, s.calcolo.ricavo * 0.9 - s.costoEconomico - s.daComprare * 0.1)
  vicino(s.stress.venditaLenta, s.utile / (s.giorniProduzione + 2 * s.giorniVendita))
})

test('componenti: produrli costa meno che comprarli; un ciclo tra componenti si ferma', () => {
  const componente = { blueprint: 1111, prodotto: 11, quantita: 10, tempo: 60, materiali: [{ id: 44, q: 5 }], skill: [], tech: 1, invenzione: null }
  const ciclo = { blueprint: 4444, prodotto: 44, quantita: 1, tempo: 60, materiali: [{ id: 11, q: 1 }], skill: [], tech: 1, invenzione: null }
  const perProdotto = new Map([[11, componente], [44, ciclo], [22, t1]])
  assert.deepEqual(lotto.ricetteCollegate(t1, perProdotto).map((r) => r.prodotto), [11, 44])
  const d = dati()
  const c = ind.calcola(t1, { ...par, run: 10 }, prezzi, adjusted)
  const [alt] = lotto.alternativeMateriali(d, c, perProdotto)
  assert.equal(alt.consiglio, 'produci')
  assert.equal(alt.produrre.run, 100)
  vicino(alt.produrre.costo, 500 + 500 * 0.0925) // 500 pezzi di 44 comprati + tasse del lavoro
  assert.equal(alt.produrre.componenti, 0) // produrre 44 da 11 sarebbe un ciclo: si compra
  assert.equal(alt.subito, 10000)
  assert.ok(alt.conOrdine < alt.subito)
})
