import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Eseguire dalla cartella del repository dopo npm ci:
// node --test PERCORSO/prove_completamento_industria.test.mjs
// Revisione verificata: 8233297d1848fc144edb801f97a8528d9afe6f3a.
// Nessuna rete reale, nessun token, nessuna modifica ai dati del giocatore.
// Copia del file consegnato con la verifica del 9/12/2026 (prove_completamento_industria.test.mjs):
// test e condizioni identici all'originale. Sul commit 963cce3: 2 controlli passano, V01-V04 falliscono.
const root = resolve(process.env.TRADER_ASSISTANT_ROOT ?? process.cwd())
const require = createRequire(resolve(root, 'package.json'))
const { createServer } = await import(pathToFileURL(require.resolve('vite')).href)
const fetchOriginale = globalThis.fetch
const memory = new Map([['ta.impostazioni', JSON.stringify({ lingua: 'it' })]])
globalThis.localStorage = {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => memory.set(k, String(v)), removeItem: (k) => memory.delete(k),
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
const GIORNO = 86400000
const originale = { originale: true, me: 0, te: 0, run: Infinity, copie: 0, occupati: 0 }
const prezzo = (sell, buy, buyVolume = 10) => ({
  sell: { min: String(sell), percentile: String(sell), volume: '100000', orderCount: '10' },
  buy: { max: String(buy), volume: String(buyVolume) },
})
const prezzi = { 11: prezzo(10, 9, 100000), 22: prezzo(2100, 2000, 1), 33: prezzo(2100, 2000, 1), 55: prezzo(50, 40, 100000) }
const ricetta = { blueprint: 222, prodotto: 22, quantita: 1, tempo: 3600,
  materiali: [{ id: 11, q: 100 }], skill: [], tech: 1, invenzione: null }
const par = { me: 0, te: 0, decryptor: 0, alpha: false,
  indici: { produzione: .01, invenzione: .01, copia: .01 },
  modoVendita: 'subito', tasse: { vendita: .04, broker: .02 }, skill: new Map(),
  miei: new Map([[222, originale]]), linee: 2, laboratori: 2 }
const dati = (r = ricetta, extra = {}) => ({ ricetta: r, par, prezzi, adjusted: new Map([[11, 10], [55, 50]]),
  orizzonteGiorni: 7, cassa: 1000000, vendutiAlGiorno: 1000, quotaMercato: .1,
  trasporto: false, ...extra })
const ordine = (id, price, volume_remain) => ({ order_id: id, type_id: 22, location_id: 60003760,
  system_id: 30000142, regione: 10000002, price, volume_remain,
  min_volume: 1, is_buy_order: true, range: 'station' })
const book = (ordini) => ({ ordini, luogo: 60003760, sistema: 30000142, regione: 10000002, ora })
const risorse = () => ({ ora, orizzonteGiorni: 7, cassa: 1000000,
  scorte: new Map(), linee: [ora, ora], laboratori: [ora, ora], originali: new Map() })
const candidato = (d) => ({ dati: d, runDaSolo: lotto.cercaLotto(d, 'utile').scelto?.run ?? 0 })

function dueT2(runT1) {
  const copia = { originale: false, me: 0, te: 0, run: runT1,
    copie: 1, runCopie: [runT1], occupati: 0 }
  const miei = new Map([[111, copia]])
  const t2 = (bp, prodotto) => ({ ...ricetta, blueprint: bp, prodotto, tech: 2,
    invenzione: { blueprintT1: 111, probabilita: 1, run: 1, tempo: 3600,
      materiali: [{ id: 55, q: 1 }], skill: [], codifica: 0,
      materialiT1: [{ id: 11, q: 100 }], copiaT1: { tempo: 1800, runMassimi: 10 } } })
  return [t2(444, 22), t2(445, 33)].map((r) => candidato(dati(r, { par: { ...par, miei, tentativi: 1 } })))
}

test('CONTROLLO A: la probabilita del piccolo esempio resta 0,92224', () => {
  assert.ok(Math.abs(industria.probabilitaAlmeno(1, 5, .4) - .92224) < 1e-12)
})

test('CONTROLLO B: con due run T1 reali i due prodotti possono essere pianificati', () => {
  const candidati = dueT2(2)
  assert.ok(candidati.every((c) => c.runDaSolo === 1))
  const p = piano.pianifica(candidati, risorse(), 'utile')
  assert.equal(p.lotti.length, 2)
})

test('V01: un lotto piccolo conveniente non sparisce se il massimo vende a prezzi peggiori', () => {
  const r = { ...ricetta, materiali: [{ id: 11, q: 60 }] }
  const b = book([ordine(1, 1000, 5), ordine(2, 1, 5)])
  const d = dati(r, { par: { ...par, book: b, linee: 1 } })
  assert.ok(lotto.accettabile(lotto.valutaLotto(d, 5)), 'Cinque pezzi sono convenienti e fattibili')
  assert.equal(lotto.accettabile(lotto.valutaLotto(d, 10)), false, 'Dieci pezzi perdono a causa del secondo compratore')
  const trovato = lotto.cercaLotto(d, 'utile')
  assert.ok(trovato.scelto !== null, 'La ricerca deve conservare un lotto conveniente, anche quando il massimo perde')
  assert.ok(trovato.scelto.run >= 1 && trovato.scelto.run <= 5)
})

test('V02: un solo run di copia T1 non finanzia due invenzioni su prodotti diversi', () => {
  const candidati = dueT2(1)
  assert.ok(candidati.every((c) => c.runDaSolo === 1), 'Ogni candidato e valido se considerato da solo')
  const p = piano.pianifica(candidati, risorse(), 'utile')
  const usati = p.lotti.reduce((s, l) => s + (l.scenario.calcolo.invenzione?.runCopieT1 ?? 0), 0)
  assert.ok(usati <= 1, `Il piano prenota ${usati} run della stessa copia T1, ma ne possiede uno solo`)
  assert.equal(p.lotti.length, 1, 'Senza originale T1 non si puo copiare un secondo run')
})

test('V03: una coda binomiale rarissima non diventa probabilita uno per underflow', () => {
  const p = industria.probabilitaAlmeno(1000, 2000, .4)
  // Media 800. Per Hoeffding, P(X >= 1000) <= exp(-2*200^2/2000) = exp(-40).
  // Il controllo usa un limite largo (1e-10), non richiede una specifica libreria numerica.
  assert.ok(Number.isFinite(p) && p >= 0 && p < 1e-10,
    `Probabilita restituita ${p}; deve essere estremamente vicina a zero, mai il 100%`)
})

test('V04: rientro veloce mantiene lo stesso criterio nel lotto e nel piano', () => {
  const scenario = (giorni, utile) => ({ giorniCiclo: giorni, giorniProduzione: giorni,
    utile, costoEconomico: 100000, minutiAttivi: 10 })
  const veloce = scenario(1, 12000)
  const lento = scenario(10, 180000)
  assert.ok(lotto.punteggio(veloce, 'rientro') > lotto.punteggio(lento, 'rientro'),
    'Il lotto singolo definisce rientro come il ciclo piu breve')
  const l = (s) => ({ scenario: s, fineProduzione: ora + s.giorniProduzione * GIORNO,
    fineVendite: ora + s.giorniCiclo * GIORNO })
  assert.ok(piano.valorePiano([l(veloce)], 'rientro', ora) > piano.valorePiano([l(lento)], 'rientro', ora),
    'Con lo stesso obiettivo anche il piano deve preferire il rientro piu breve')
})
