import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// Ambiente browser simulato, senza token, personaggi o credenziali reali.
const memoria = new Map([['ta.impostazioni', JSON.stringify({ lingua: 'it' })]])
globalThis.localStorage = { getItem: (k) => memoria.get(k) ?? null,
  setItem: (k, v) => memoria.set(k, v), removeItem: (k) => memoria.delete(k) }
globalThis.window = { location: { origin: 'http://localhost:5173' }, addEventListener() {}, removeEventListener() {} }
const originale = globalThis.fetch
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' })
after(async () => { globalThis.fetch = originale; await server.close() })
const occasioni = await server.ssrLoadModule('/src/lib/occasioni.ts')
const esi = await server.ssrLoadModule('/src/lib/esi.ts')
const { HUB, LOGICA_TRADING } = await server.ssrLoadModule('/src/config.ts')
const hub = HUB[0]
const base = { location_id: hub.stazione, system_id: hub.sistema, issued: '2026-12-01T10:00:00Z',
  volume_remain: 10000, min_volume: 1, range: 'station' }
const ordine = (price, is_buy_order, extra = {}) => ({ ...base, price, is_buy_order, ...extra })

test('anche una sola unità al prezzo migliore determina la quotazione', () => {
  const v = occasioni.prezziVivi([ordine(100, true), ordine(150, false), ordine(110, false, { volume_remain: 1 })], hub, 10000)
  assert.equal(v.migliorVendita, 110)
  assert.equal(v.esche, 0)
})
test('ordini con raggio numerico: verifica la distanza, non li ignora', () => {
  const libro = [ordine(100, true), ordine(150, false),
    ordine(120, true, { location_id: 999, system_id: 888, range: '5' })]
  assert.equal(occasioni.prezziVivi(libro, hub, 10000), null)
  assert.equal(occasioni.prezziVivi(libro, hub, 10000, new Map([[888, 4]])).migliorAcquisto, 120)
  assert.equal(occasioni.prezziVivi(libro, hub, 10000, new Map([[888, 8]])).migliorAcquisto, 100)
})
test('paginenazione ESI: non unisce snapshot discordanti', async () => {
  globalThis.fetch = async (url) => new Response('[1]', { headers: { 'X-Pages': '2',
    'Last-Modified': String(url).includes('page=1') ? 'Sun, 06 Dec 2026 09:00:00 GMT' : 'Sun, 06 Dec 2026 09:05:00 GMT' } })
  await assert.rejects(() => esi.esiGetTutte('/markets/10000002/orders?type_id=1'), /incompleto/)
})
test('ESI: legge tutte le pagine e ne conserva l’ora dei dati', async () => {
  globalThis.fetch = async () => new Response('[1]', { headers: { 'X-Pages': '2',
    'Last-Modified': 'Sun, 06 Dec 2026 09:00:00 GMT', 'Expires': 'Sun, 06 Dec 2026 09:05:00 GMT' } })
  assert.deepEqual(await esi.esiGetTutte('/markets/10000002/orders?type_id=2'), [1, 1])
  assert.equal(esi.orariEsi('/markets/10000002/orders?type_id=2').dati.toISOString(), '2026-12-06T09:00:00.000Z')
})
test('tick corretti anche al cambio di ordine di grandezza', async () => {
  const { prezzoSopra, prezzoSotto, prezzoValido } = await server.ssrLoadModule('/src/lib/prezzi.ts')
  assert.equal(prezzoSotto(10000), 9999)
  assert.equal(prezzoSopra(9999), 10000)
  for (const p of [.02, .10, 1, 9.99, 99.99, 999.9, 1000, 10000, 1e6, 1e9]) {
    assert.ok(prezzoSopra(p) > p)
    assert.ok(prezzoSotto(p) < p)
    assert.ok(prezzoValido(prezzoSopra(p)))
    assert.ok(prezzoValido(prezzoSotto(p)))
  }
})

let risultato
const tasse = { broker: .02, vendita: .05, accounting: 3, brokerRelations: 3, standing: null }
function simulaRete({ erroreMercato = false } = {}) {
  globalThis.fetch = async (url) => {
    const u = String(url), oggi = Math.floor(Date.now() / 86400000) * 86400000
    const headers = { 'X-Pages': '1', 'Last-Modified': new Date(Date.now() - 60000).toUTCString() }
    let data
    if (u.includes('fuzzwork')) data = { 34: { buy: { max: '100000', min: '98000', orderCount: '3', volume: '30000' },
      sell: { min: '150000', max: '152000', orderCount: '3', volume: '30000' } } }
    else if (u.includes('/types?')) data = [34]
    else if (u.includes('/history?')) data = Array.from({ length: 60 }, (_, i) => ({
      date: new Date(oggi - (60-i) * 86400000).toISOString().slice(0, 10),
      volume: 10000, average: 120000, highest: 150000, lowest: 90000 }))
    else if (u.includes('/orders?')) {
      if (erroreMercato) return new Response('unavailable', { status: 503 })
      data = [ordine(100000, true), ordine(99000, true), ordine(98000, true),
        ordine(150000, false), ordine(151000, false), ordine(152000, false)]
    }
    else if (u.includes('/universe/types/')) data = { published: true, market_group_id: 1 }
    else if (u.includes('/markets/groups/')) data = { name: 'Ship Equipment' }
    else if (u.includes('/universe/names')) data = [{ id: 34, name: 'Oggetto simulato' }]
    else throw new Error('URL non simulato: ' + new URL(u).pathname)
    return new Response(JSON.stringify(data), { headers })
  }
}
test('ricerca end-to-end con reti simulate: nuovo motore effettivamente collegato', async () => {
  simulaRete()
  const r = await occasioni.cercaOccasioni(hub, 10000000, tasse, () => {}, true)
  assert.equal(r.length, 1)
  risultato = r[0]
  assert.equal(r[0].valutazioneTrading.ammissibile, true)
  assert.equal(r[0].profittoGiornaliero, r[0].valutazioneTrading.costi.netto / r[0].valutazioneTrading.giorniGiro)
  assert.equal(r[0].investimento, r[0].valutazioneTrading.costi.capitaleNecessario)
  assert.ok(r[0].prezzi.ora > 0)
})
test('errore CCP: il riassunto Fuzzwork non diventa un consiglio operativo', async () => {
  simulaRete({ erroreMercato: true })
  assert.equal((await occasioni.cercaOccasioni(hub, 10000000, tasse, () => {}, true)).length, 0)
})
test('nuove occasioni non duplicano un tipo già impegnato in ordini', async () => {
  simulaRete()
  assert.equal((await occasioni.cercaOccasioni(hub, 10000000, tasse, () => {}, true,
    occasioni.NESSUN_FILTRO, new Set([34]))).length, 0)
})
test('divisione integrata rispetta quantità, fee, riserva e slot verificati', async () => {
  const { dividi } = await server.ssrLoadModule('/src/lib/divisione.ts')
  const { calcolaPunteggio } = await server.ssrLoadModule('/src/lib/punteggio.ts')
  const p = calcolaPunteggio(risultato.misure)
  const d = dividi([{ o: risultato, p }], 10000000, 2)
  assert.equal(d.parti.length, 1)
  assert.ok(d.investito <= 2500000)
  assert.ok(d.liberi >= 2000000)
  assert.equal(dividi([{ o: risultato, p }], 10000000, null).parti.length, 0)
})
test('scheda React: distingue volume regionale, quantità per giro e ipotesi', async () => {
  const { Scheda } = await server.ssrLoadModule('/src/Occasioni.tsx')
  const { calcolaPunteggio } = await server.ssrLoadModule('/src/lib/punteggio.ts')
  const markup = renderToStaticMarkup(createElement(Scheda, { o: risultato,
    p: calcolaPunteggio(risultato.misure), obiettivo: 'profitto', posizione: 1,
    hub, tasse, onNascondi() {}, onScelta() {} }))
  assert.ok(markup.includes('Scambiati nella regione'))
  assert.ok(markup.includes('Quantità per giro'))
  assert.ok(markup.includes('Scenario provvisorio'))
  assert.ok(markup.includes('Ribasso di prova'))
  assert.equal(LOGICA_TRADING.quotaStazione, .25)
})
