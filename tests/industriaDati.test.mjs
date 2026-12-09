import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Dati industriali: copie e run, dati mancanti, compratori veri, scorte con il luogo, cache che scadono.
// Nessuna chiamata a EVE: fetch è finto.
const root = resolve(process.cwd())
const require = createRequire(resolve(root, 'package.json'))
const { createServer } = await import(pathToFileURL(require.resolve('vite')).href)
const originalFetch = globalThis.fetch
const originalNow = Date.now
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
let now = Date.parse('2026-12-09T10:00:00Z')
Date.now = () => now
globalThis.fetch = async () => { throw new Error('Rete non prevista') }
memory.set('ta.impostazioni', JSON.stringify({ lingua: 'it' }))
const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom' })
after(async () => { Date.now = originalNow; globalThis.fetch = originalFetch; await server.close() })
const ind = await server.ssrLoadModule('/src/lib/industria.ts')
const bp = await server.ssrLoadModule('/src/lib/blueprint.ts')
const opp = await server.ssrLoadModule('/src/lib/opportunita.ts')
const esi = await server.ssrLoadModule('/src/lib/esi.ts')

const prezzi = {
  11: { sell: { min: '10', percentile: '10', volume: '100000', orderCount: '10' }, buy: { max: '9', volume: '100000' } },
  22: { sell: { min: '3000', percentile: '3000', volume: '1000', orderCount: '10' }, buy: { max: '2500', volume: '1000' } },
  33: { sell: { min: '100', percentile: '100', volume: '1000', orderCount: '10' }, buy: { max: '80', volume: '1000' } },
}
const t1 = { blueprint: 222, prodotto: 22, quantita: 1, tempo: 3600, materiali: [{ id: 11, q: 100 }], skill: [], tech: 1, invenzione: null }
const t2 = { ...t1, tech: 2, invenzione: { blueprintT1: 111, probabilita: 0.4, run: 10, tempo: 3600, materiali: [{ id: 33, q: 1 }], skill: [], codifica: 999, materialiT1: [{ id: 11, q: 100 }] } }
const par = {
  run: 1, me: 0, te: 0, decryptor: 0, alpha: false,
  indici: { produzione: 0.01, invenzione: 0.01, copia: 0.01 },
  modoVendita: 'ordine', tasse: { vendita: 0.04, broker: 0.02 }, skill: new Map(), miei: null,
}
const adjusted = new Map([[11, 10]])
const copia = (run, me = 2, te = 4) => new Map([[222, { originale: false, me, te, run, copie: 1, occupati: 0 }]])

test('run divisi in lavori: una copia per lavoro', () => {
  assert.deepEqual(ind.dividiInLavori(25, 10), [10, 10, 5])
  assert.deepEqual(ind.dividiInLavori(10, 10), [10])
  assert.deepEqual(ind.dividiInLavori(0, 10), [])
})

test('T2: una copia da un run copre un run, gli altri nove si inventano (copie intere, run avanzati)', () => {
  const c = ind.calcola(t2, { ...par, run: 10, miei: copia(1) }, prezzi, adjusted)
  assert.equal(c.runCoperti, 1)
  assert.equal(c.invenzione.runDaInventare, 9)
  assert.equal(c.invenzione.successiNecessari, 1)
  assert.equal(c.invenzione.runAvanzati, 1)
  assert.deepEqual(c.lavori.map((l) => [l.run, l.me]), [[1, 2], [9, 2]])
  assert.ok(c.pianificabile)
  const tutta = ind.calcola(t2, { ...par, run: 10, miei: copia(10) }, prezzi, adjusted)
  assert.equal(tutta.invenzione, null)
  assert.ok(c.costo > tutta.costo)
})

test('T1: una copia con meno run del lotto blocca il lotto; con l’originale no', () => {
  const c = ind.calcola(t1, { ...par, run: 10, miei: copia(3, 10, 20) }, prezzi, adjusted)
  assert.equal(c.pianificabile, false)
  assert.equal(c.eseguibile, false)
  assert.deepEqual(c.blocchi, [{ tipo: 'run-blueprint', hai: 3, servono: 10 }])
  const bpo = ind.calcola(t1, { ...par, run: 10, miei: new Map([[222, { originale: true, me: 10, te: 20, run: Infinity, copie: 0, occupati: 0 }]]) }, prezzi, adjusted)
  assert.ok(bpo.pianificabile)
  assert.equal(bpo.runCoperti, 10)
})

test('indice di costo o prezzo di riferimento mancanti: calcolo incompleto, non zero confermato', () => {
  const ok = ind.calcola(t1, par, prezzi, adjusted)
  assert.equal(ok.datiCompleti, true)
  const senzaIndice = ind.calcola(t1, { ...par, indici: { produzione: NaN, invenzione: NaN, copia: NaN } }, prezzi, adjusted)
  assert.equal(senzaIndice.datiCompleti, false)
  assert.deepEqual(senzaIndice.qualita.mancanze, [{ tipo: 'indice', attivita: 'produzione' }])
  const senzaRif = ind.calcola(t1, par, prezzi, new Map())
  assert.deepEqual(senzaRif.qualita.mancanze, [{ tipo: 'prezzo-riferimento', id: 11 }])
})

test('tassa della struttura dichiarata: cambia il costo del lavoro ed è segnata come dichiarata', () => {
  const npc = ind.calcola(t1, par, prezzi, adjusted)
  const mia = ind.calcola(t1, { ...par, struttura: { tassa: 0.05, data: '2026-12-09' } }, prezzi, adjusted)
  assert.ok(mia.costoLavoro > npc.costoLavoro)
  assert.ok(mia.qualita.stati.includes('dichiarato'))
  assert.ok(!npc.qualita.stati.includes('dichiarato'))
})

test('invenzione: tentativi interi, probabilità e cassa distinte (esempio 0,4 e cinque tentativi)', () => {
  const c = ind.calcola(t2, { ...par, run: 10 }, prezzi, adjusted)
  assert.equal(c.invenzione.successiNecessari, 1)
  assert.equal(c.invenzione.tentativiMedi, 2.5)
  assert.deepEqual(ind.datacoreNecessari(c), [{ id: 33, quantita: 3 }])
  assert.ok(Math.abs(ind.probabilitaAlmeno(1, 5, 0.4) - 0.92224) < 1e-9)
  assert.equal(ind.probabilitaAlmeno(2, 1, 0.9), 0)
  assert.ok(c.invenzione.cassaMedia >= c.invenzione.costo)
})

const ordine = (id, prezzo, volume, extra = {}) => ({ order_id: id, type_id: 22, location_id: 60003760, system_id: 30000142, price: prezzo, volume_remain: volume, is_buy_order: true, range: 'station', regione: 10000002, ...extra })
const book = (ordini) => ({ ordini, luogo: 60003760, sistema: 30000142, regione: 10000002, ora: now })

test('vendita subito dal book: due compratori consumati in ordine, quantità minima rispettata', () => {
  const b = book([ordine(1, 100, 3), ordine(2, 90, 10, { min_volume: 5 })])
  const sei = ind.venditaDalBook(22, 6, b, 0.04)
  assert.equal(sei.vendibili, 3) // il secondo vuole almeno 5 pezzi: ne restano 3
  assert.equal(sei.residuo, 3)
  const otto = ind.venditaDalBook(22, 8, b, 0.04)
  assert.equal(otto.vendibili, 8)
  assert.equal(otto.lordo, 3 * 100 + 5 * 90)
})

test('vendita subito dal book: raggio rispettato (stazione diversa no, regione sì)', () => {
  const b = book([ordine(1, 200, 5, { location_id: 60008494, system_id: 30002187 }), ordine(2, 150, 5, { location_id: 60008494, system_id: 30002187, range: 'region' })])
  const v = ind.venditaDalBook(22, 10, b, 0)
  assert.equal(v.vendibili, 5)
  assert.equal(v.prezzoMedio, 150)
})

test('vendita subito nel calcolo: con il book è osservata, con pochi compratori non è eseguibile', () => {
  const c = ind.calcola(t1, { ...par, run: 10, modoVendita: 'subito', book: book([ordine(1, 2500, 4)]) }, prezzi, adjusted)
  assert.equal(c.vendita.fonte, 'book')
  assert.equal(c.vendita.vendibili, 4)
  assert.equal(c.eseguibile, false)
  assert.ok(c.qualita.stati.includes('osservato'))
  assert.equal(Math.round(c.ricavo), Math.round(4 * 2500 * 0.96))
  const agg = ind.venditaAggregata({ buy: { max: '2500', volume: '4' }, sell: {} }, 10, 0.04)
  assert.equal(agg.vendibili, 4)
  assert.equal(agg.residuo, 6)
})

test('blueprint uno per uno: luogo, run, lavoro che li occupa; il riepilogo è una vista', () => {
  const elenco = bp.blueprintDaEsi(
    [
      { item_id: 1, type_id: 222, location_id: 60003760, location_flag: 'Hangar', quantity: -2, runs: 4, material_efficiency: 10, time_efficiency: 20 },
      { item_id: 2, type_id: 222, location_id: 60003760, location_flag: 'Hangar', quantity: -2, runs: 6, material_efficiency: 10, time_efficiency: 20 },
      { item_id: 3, type_id: 333, location_id: 60011866, location_flag: 'Hangar', quantity: -1, runs: -1, material_efficiency: 8, time_efficiency: 16 },
    ],
    [{ job_id: 9, activity_id: 1, blueprint_id: 2, status: 'active', end_date: '2026-12-10T10:00:00Z' }, { job_id: 8, activity_id: 1, blueprint_id: 3, status: 'delivered', end_date: '2026-12-01T10:00:00Z' }],
  )
  assert.equal(elenco[0].run, 4)
  assert.equal(elenco[1].lavoro.id, 9)
  assert.equal(elenco[2].run, null)
  assert.equal(elenco[2].lavoro, null) // lavoro già consegnato: libero
  const r = bp.riepilogoBlueprint(elenco)
  // 9/12/2026: il riepilogo tiene anche l'ID di ogni copia (idCopie), per prenotarle una per una nel piano (V02)
  assert.deepEqual(r.get(222), { originale: false, me: 10, te: 20, run: 10, copie: 2, runCopie: [4, 6], idCopie: [1, 2], occupati: 1 })
  assert.equal(r.get(333).originale, true)
})

test('scorte con il luogo: quelle in un altro sistema non sono disponibili dove costruisci', () => {
  const s = opp.scortePerLuogo(
    [{ typeId: 11, luogo: 60011866, pezzi: 500 }, { typeId: 11, luogo: 60003760, pezzi: 2000 }, { typeId: 33, luogo: 60003760, pezzi: 5 }],
    new Set([60011866]),
  )
  assert.equal(s.qui.get(11), 500)
  assert.equal(s.altrove.get(11), 2000)
  assert.equal(s.qui.get(33), undefined)
})

test('cache ESI: tiene i dati finché CCP non ne ha di nuovi (Expires), poi rilegge', async () => {
  let letture = 0
  globalThis.fetch = async () => {
    letture++
    return new Response('[1]', { headers: { 'Content-Type': 'application/json', Expires: new Date(now + 120_000).toUTCString(), 'Last-Modified': new Date(now - 60_000).toUTCString() } })
  }
  const leggi = () => esi.esiInMemoria('/prova/cache', () => esi.esiGet('/prova/cache'))
  await leggi()
  await leggi()
  assert.equal(letture, 1)
  now += 121_000
  await leggi()
  assert.equal(letture, 2)
  globalThis.fetch = async () => { throw new Error('Rete non prevista') }
})
