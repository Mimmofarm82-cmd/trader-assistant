import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Prove dei requisiti industriali della verifica del 9/12/2026 (struttura esatta e disponibilità sul posto,
// esiti dell'invenzione, consuntivo dei lotti industriali, acquisti e preventivo verificati).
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
const lotto = await server.ssrLoadModule('/src/lib/lotto.ts')
const piano = await server.ssrLoadModule('/src/lib/piano.ts')
const struttura = await server.ssrLoadModule('/src/lib/strutturaIndustria.ts')
const { MOTORE_INDUSTRIA } = await server.ssrLoadModule('/src/config.ts')

const ORA = 3_600_000
const ora = Date.UTC(2026, 11, 9, 12)
const JITA = 30000142
const STAZIONE_HUB = 60003760
const ALTRA_STAZIONE = 60003466 // stessa sistema, altra stazione
const STRUTTURA = 1_035_466_617_946 // una struttura dei giocatori
const hub = { sistema: JITA, stazione: STAZIONE_HUB, regione: 10000002, nome: 'Jita' }

// ---------- fixture ----------
const prezzo = (sell, buy, buyVolume = 10) => ({
  sell: { min: String(sell), percentile: String(sell), volume: '100000', orderCount: '10' },
  buy: { max: String(buy), volume: String(buyVolume) },
})
const prezzi = { 11: prezzo(10, 9, 100000), 22: prezzo(2100, 2000, 100), 33: prezzo(2100, 2000, 100), 55: prezzo(50, 40, 100000) }
const ricetta = { blueprint: 222, prodotto: 22, quantita: 1, tempo: 3600, materiali: [{ id: 11, q: 100 }], skill: [], tech: 1, invenzione: null }
const originale = { originale: true, me: 0, te: 0, run: Infinity, copie: 0, occupati: 0 }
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
const risorse = (extra = {}) => ({ ora, orizzonteGiorni: 7, cassa: 1000000, scorte: new Map(), linee: [ora, ora], laboratori: [ora, ora], originali: new Map(), ...extra })
const candidato = (d) => ({ dati: d, runDaSolo: lotto.cercaLotto(d, 'utile').scelto?.run ?? 0 })

// ---------- requisito 1: struttura esatta e disponibilità sul posto ----------

test('Struttura: un blueprint è sul posto solo nella struttura scelta', () => {
  const p = struttura.posizione
  // Con la struttura scelta
  assert.deepEqual(p(STRUTTURA, JITA, JITA, STRUTTURA), { fuori: null, ore: 0, verificata: true })
  assert.deepEqual(p(ALTRA_STAZIONE, JITA, JITA, STRUTTURA), { fuori: ALTRA_STAZIONE, ore: MOTORE_INDUSTRIA.oreSpostamento, verificata: true })
  assert.deepEqual(p(60000004, 30000001, JITA, STRUTTURA), { fuori: 60000004, ore: MOTORE_INDUSTRIA.oreTrasporto, verificata: true })
  // Senza struttura: conta il sistema, ma niente è verificato
  assert.deepEqual(p(ALTRA_STAZIONE, JITA, JITA, null), { fuori: null, ore: 0, verificata: false })
  assert.deepEqual(p(60000004, 30000001, JITA, null), { fuori: 60000004, ore: MOTORE_INDUSTRIA.oreTrasporto, verificata: false })
  // Senza sapere dove sta: non verificato
  assert.equal(p(null, null, JITA, STRUTTURA).verificata, false)
})

test('Struttura: la stazione o struttura di un blueprint viene dagli asset, anche dentro un contenitore', () => {
  const radici = new Map([[5001, STRUTTURA]])
  assert.equal(struttura.radiceDi({ itemId: 5001, luogoId: 9_999_999 }, radici), STRUTTURA) // in un contenitore
  assert.equal(struttura.radiceDi({ itemId: 5002, luogoId: ALTRA_STAZIONE }, radici), ALTRA_STAZIONE)
  assert.equal(struttura.radiceDi({ itemId: 5003, luogoId: 9_999_999 }, null), null)
  assert.equal(struttura.eLuogoDiLavoro(JITA), false)
})

test('Struttura: il viaggio dei materiali dall’hub dipende dalla stazione esatta', () => {
  assert.deepEqual(lotto.viaggioDaHub(hub, JITA, STAZIONE_HUB), { trasporto: false, oreViaggio: 0 })
  assert.deepEqual(lotto.viaggioDaHub(hub, JITA, null), { trasporto: false, oreViaggio: 0 })
  assert.deepEqual(lotto.viaggioDaHub(hub, JITA, STRUTTURA), { trasporto: true, oreViaggio: MOTORE_INDUSTRIA.oreSpostamento })
  assert.deepEqual(lotto.viaggioDaHub(hub, 30000144, STRUTTURA), { trasporto: true, oreViaggio: MOTORE_INDUSTRIA.oreTrasporto })
  // Il ciclo del lotto conta le ore di viaggio (andata e ritorno)
  const s0 = lotto.valutaLotto(dati(), 10)
  const s1 = lotto.valutaLotto(dati(ricetta, lotto.viaggioDaHub(hub, JITA, STRUTTURA)), 10)
  assert.ok(Math.abs(s1.giorniCiclo - s0.giorniCiclo - (2 * MOTORE_INDUSTRIA.oreSpostamento) / 24) < 1e-9)
})

test('Struttura: un originale altrove si porta prima del primo lavoro, una volta sola', () => {
  const d = dati(ricetta, { par: { ...par, linee: 1 } })
  const ris = risorse({
    linee: [ora],
    originali: new Map([[222, [ora + MOTORE_INDUSTRIA.oreSpostamento * ORA]]]),
    luoghiOriginali: new Map([[222, [ALTRA_STAZIONE]]]),
  })
  const p = piano.pianifica([candidato(d), candidato(dati(ricetta, { par: { ...par, linee: 1 }, prezzi: { ...prezzi } }))], ris, 'utile', 1)
  assert.ok(p.lotti.length >= 1)
  const primo = p.lotti[0].lavori.find((x) => x.fase === 'produzione')
  assert.ok(primo.inizio >= ora + MOTORE_INDUSTRIA.oreSpostamento * ORA, 'il lavoro aspetta lo spostamento')
  assert.deepEqual(p.spostamenti, [{ blueprint: 222, itemId: null, da: ALTRA_STAZIONE }])
})

test('Struttura: una copia altrove si porta e il suo lavoro aspetta il viaggio', () => {
  const miei = new Map([[222, { originale: false, me: 0, te: 0, run: 4, copie: 1, runCopie: [4], idCopie: [8001], occupati: 0 }]])
  const c = candidato(dati(ricetta, { par: { ...par, miei, linee: 1 } }))
  const copie = piano.copieDai([c], ora, (id) => (id === 8001 ? { fuori: STRUTTURA, ore: 2 } : { fuori: null, ore: 0 }))
  assert.deepEqual(copie.get(222), [{ itemId: 8001, run: 4, libera: ora + 2 * ORA, fuori: STRUTTURA }])
  const p = piano.pianifica([c], risorse({ linee: [ora], copie }), 'utile', 1)
  const lav = p.lotti[0].lavori.find((x) => x.fase === 'produzione')
  assert.ok(lav.inizio >= ora + 2 * ORA)
  assert.deepEqual(lav.copie, [8001])
  assert.deepEqual(p.spostamenti, [{ blueprint: 222, itemId: 8001, da: STRUTTURA }])
})

test('Struttura: la scelta salvata nelle impostazioni si controlla', async () => {
  memory.set('ta.impostazioni', JSON.stringify({ lingua: 'it', strutturaIndustria: { luogoId: 'x' } }))
  const imp1 = await server.ssrLoadModule('/src/lib/impostazioni.ts?prova=1')
  assert.equal(imp1.leggiImpostazioni().strutturaIndustria, null)
  memory.set('ta.impostazioni', JSON.stringify({ lingua: 'it', strutturaIndustria: { luogoId: STRUTTURA, nome: 'Fabbrica', sistemaId: JITA } }))
  const imp2 = await server.ssrLoadModule('/src/lib/impostazioni.ts?prova=2')
  assert.deepEqual(imp2.leggiImpostazioni().strutturaIndustria, { luogoId: STRUTTURA, nome: 'Fabbrica', sistemaId: JITA })
  memory.set('ta.impostazioni', JSON.stringify({ lingua: 'it' }))
})
