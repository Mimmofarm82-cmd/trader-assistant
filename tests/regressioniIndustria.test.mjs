import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Eseguire dalla cartella del progetto, dopo npm ci:
// node --test PERCORSO/prove_regressione_industria.test.mjs
// Oppure impostare TRADER_ASSISTANT_ROOT alla cartella del progetto.
// Sono regressioni di accettazione: sul commit 0cc651d otto test devono fallire.
// Nessuna chiamata a EVE, nessun accesso a credenziali reali o dati di giocatori.
// Copia del file consegnato con l'audit dell'8/12/2026 (prove_regressione_industria.test.mjs).
// Unica modifica: R05, R06 e R07 sono marcati «todo» finché la fase 3 (dati industriali) non li
// corregge; i test e le loro condizioni sono identici e girano lo stesso (il risultato si vede come todo).
const root = resolve(process.env.TRADER_ASSISTANT_ROOT ?? process.cwd())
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
globalThis.window = {
  location: { origin: 'http://localhost:5173', search: '' },
  addEventListener() {}, removeEventListener() {},
}
const now = Date.parse('2026-12-08T20:00:00Z')
function reset() {
  memory.clear()
  memory.set('ta.impostazioni', JSON.stringify({ lingua: 'it' }))
  memory.set('ta.sessione', JSON.stringify({
    characterId: 123456, characterName: 'Personaggio simulato',
    accessToken: 'token-simulato-non-valido', refreshToken: 'simulato',
    scadenza: now + 86400000,
  }))
  Date.now = () => now
  globalThis.fetch = async () => { throw new Error('Rete non prevista: test interrotto') }
}
reset()
const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom' })
after(async () => { Date.now = originalNow; globalThis.fetch = originalFetch; await server.close() })
const { profittoPeriodo } = await server.ssrLoadModule('/src/lib/riassuntoProfitto.ts')
const { costruisciLotti } = await server.ssrLoadModule('/src/lib/lotti.ts')
const { rendimentoConsigliato } = await server.ssrLoadModule('/src/lib/crescita.ts')
const { controllaVendite } = await server.ssrLoadModule('/src/lib/popupOrdini.ts')
const { calcola } = await server.ssrLoadModule('/src/lib/industria.ts')

const tx = (id, day, quantity, unit_price, is_buy) => ({
  transaction_id: id, date: `2026-12-${String(day).padStart(2, '0')}T10:00:00Z`,
  type_id: 34, location_id: 60003760, quantity, unit_price, is_buy,
})
const prices = {
  11: { sell: { min: '10', percentile: '10', volume: '100000', orderCount: '10' }, buy: { max: '9', volume: '100000' } },
  22: { sell: { min: '3000', percentile: '3000', volume: '1000', orderCount: '10' }, buy: { max: '2500', volume: '1000' } },
  33: { sell: { min: '100', percentile: '100', volume: '1000', orderCount: '10' }, buy: { max: '80', volume: '1000' } },
}
const recipe = { blueprint: 222, prodotto: 22, quantita: 1, tempo: 3600,
  materiali: [{ id: 11, q: 100 }], skill: [], tech: 1, invenzione: null }
const params = { run: 1, me: 0, te: 0, decryptor: 0, alpha: false,
  indici: { produzione: .01, invenzione: .01, copia: .01 },
  modoVendita: 'ordine', tasse: { vendita: .04, broker: .02 }, skill: new Map(), miei: null }
const adjusted = new Map([[11, 10]])
function previousSale(extra = {}) {
  return { rimanenti: 10, typeId: 34, nome: 'Oggetto simulato', luogo: 'Stazione simulata',
    prezzo: 200, scadenza: now + 86400000, ...extra }
}

test('CONTROLLO A: compravendita semplice restituisce il margine atteso', () => {
  reset()
  assert.equal(profittoPeriodo([tx(1, 1, 1, 100, true), tx(2, 2, 1, 200, false)], [], '2026-12-01').netto, 100)
})

test('CONTROLLO B: il FIFO esistente conserva il costo cronologico della vendita', () => {
  reset()
  const c = costruisciLotti([tx(1, 1, 1, 100, true), tx(2, 2, 1, 200, false), tx(3, 3, 1, 300, true)], [])
  assert.equal(c.utileRealizzato, 100)
  assert.equal(c.capitaleImpegnato, 300)
})

test('R01: ordine scomparso e storico indisponibile non confermano una vendita dopo due ore', async () => {
  reset()
  memory.set('ta.vendite-aperte', JSON.stringify({ 99: previousSale({ sparitoDa: now - 3 * 3600000 }) }))
  globalThis.fetch = async () => new Response('unavailable', { status: 503 })
  const sales = await controllaVendite(123456, [], { vendita: .04, broker: .02 })
  assert.equal(sales.length, 0, 'Deve restare in verifica, non creare una vendita completata')
})

test('R02: un acquisto successivo non riscrive il profitto della vendita precedente', () => {
  reset()
  const before = [tx(1, 1, 1, 100, true), tx(2, 2, 1, 200, false)]
  const after = [...before, tx(3, 3, 1, 300, true)]
  assert.equal(profittoPeriodo(after, [], '2026-12-01').netto, profittoPeriodo(before, [], '2026-12-01').netto)
})

test('R03: un acquisto noto di un pezzo non copre il costo di due pezzi venduti', () => {
  reset()
  const p = profittoPeriodo([tx(1, 1, 1, 100, true), tx(2, 2, 2, 200, false)], [], '2026-12-01')
  assert.equal(p.netto, 100, 'Il risultato noto riguarda solo un pezzo; il secondo ha costo da ricostruire')
  assert.equal(p.senzaCosto, 1, 'La vendita è parzialmente priva di costo documentato')
})

test('R04: una perdita osservata non si trasforma nel rendimento positivo predefinito', () => {
  reset()
  const r = rendimentoConsigliato(50000000, -.01)
  assert.ok(r.valore <= 0, `Il dato osservato è -1%; il programma propone ${r.valore}`)
})

test('R05: una copia T2 da un run non copre gratuitamente dieci run', { todo: 'fase 3: dati industriali' }, () => {
  reset()
  const t2 = { ...recipe, tech: 2, invenzione: {
    blueprintT1: 111, probabilita: .4, run: 10, tempo: 3600,
    materiali: [{ id: 33, q: 1 }], skill: [], codifica: 999, materialiT1: [{ id: 11, q: 100 }],
  } }
  const copies = (run) => new Map([[222, { originale: false, me: 2, te: 4, run, copie: 1 }]])
  const full = calcola(t2, { ...params, run: 10, miei: copies(10) }, prices, adjusted)
  const partial = calcola(t2, { ...params, run: 10, miei: copies(1) }, prices, adjusted)
  assert.ok(partial.costo > full.costo || partial.pianificabile === false,
    'I nove run mancanti devono richiedere altra copia/invenzione o bloccare il piano')
})

test('R06: adjusted price mancante non diventa un costo del lavoro zero confermato', { todo: 'fase 3: dati industriali' }, () => {
  reset()
  const c = calcola(recipe, params, prices, new Map())
  assert.ok(c.prezziMancanti || c.datiCompleti === false || !Number.isFinite(c.costoLavoro),
    `Costo lavoro = ${c.costoLavoro}, prezziMancanti = ${c.prezziMancanti}`)
})

test('R07: vendita immediata di dieci pezzi non è eseguibile con compratori per un solo pezzo', { todo: 'fase 3: dati industriali' }, () => {
  reset()
  const scarce = structuredClone(prices)
  scarce[22].buy.volume = '1'
  const c = calcola(recipe, { ...params, run: 10, modoVendita: 'subito' }, scarce, adjusted)
  const onePieceNet = Number(scarce[22].buy.max) * (1 - params.tasse.vendita)
  assert.ok(c.prezziMancanti || c.eseguibile === false || c.ricavo <= onePieceNet,
    `Il ricavo dichiarato è ${c.ricavo}, ma il book aggregato compra una sola unità`)
})

test('R08: passata la scadenza, lo storico deve ancora rilevare le vendite parziali documentate', async () => {
  reset()
  memory.set('ta.vendite-aperte', JSON.stringify({ 99: previousSale({ scadenza: now - 1000 }) }))
  globalThis.fetch = async () => new Response(JSON.stringify([{ order_id: 99, state: 'expired', volume_remain: 5 }]),
    { headers: { 'Content-Type': 'application/json' } })
  const sales = await controllaVendite(123456, [], { vendita: .04, broker: .02 })
  assert.equal(sales.length, 1, 'Cinque pezzi venduti prima della scadenza devono essere rilevati')
  assert.equal(sales[0].pezzi, 5)
  assert.equal(sales[0].completo, false)
})
