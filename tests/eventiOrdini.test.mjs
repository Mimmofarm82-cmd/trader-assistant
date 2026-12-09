import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Un riempimento produce un solo effetto: lo stesso evento riletto (altra scheda, foto non salvata,
// ricarica) non torna come popup. Stessa impostazione delle regressioni: Vite in memoria, niente rete.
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
globalThis.window ??= { location: { origin: 'http://localhost:5173', search: '' }, addEventListener() {}, removeEventListener() {} }
const now = Date.parse('2026-12-08T20:00:00Z')
memory.set('ta.impostazioni', JSON.stringify({ lingua: 'it' }))
memory.set('ta.sessione', JSON.stringify({ characterId: 1, characterName: 'Prova', accessToken: 'x', refreshToken: 'x', scadenza: now + 86400000 }))
Date.now = () => now
globalThis.fetch = async () => { throw new Error('Rete non prevista') }
const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom' })
after(async () => { Date.now = originalNow; globalThis.fetch = originalFetch; await server.close() })
const { controllaVendite } = await server.ssrLoadModule('/src/lib/popupOrdini.ts')

const foto = { 5: { rimanenti: 10, typeId: 34, nome: 'Oggetto', luogo: 'Stazione', luogoId: 60003760, prezzo: 200, scadenza: now + 86400000, vistoIl: now - 600000 } }
const ordine = { id: 5, acquisto: false, rimanenti: 8, typeId: 34, nome: 'Oggetto', luogo: 'Stazione', luogoId: 60003760, prezzo: 200, scadenza: new Date(now + 86400000) }

test('lo stesso riempimento letto due volte produce un solo popup', async () => {
  memory.set('ta.vendite-aperte', JSON.stringify(foto))
  const primo = await controllaVendite(1, [ordine], null)
  assert.equal(primo.length, 1)
  assert.equal(primo[0].pezzi, 2)
  assert.equal(primo[0].id, 'v:5:8')
  // Un'altra scheda aveva ancora la foto vecchia: stesso evento, nessun effetto in più
  memory.set('ta.vendite-aperte', JSON.stringify(foto))
  const secondo = await controllaVendite(1, [ordine], null)
  assert.equal(secondo.length, 0)
})

test('ordine sparito con storico assente dopo l’attesa: avviso «da verificare», nessuna vendita', async () => {
  memory.set('ta.vendite-aperte', JSON.stringify({ 6: { ...foto[5], sparitoDa: now - 3 * 3600000 } }))
  globalThis.fetch = async () => new Response('[]', { headers: { 'Content-Type': 'application/json' } })
  const r = await controllaVendite(1, [], { vendita: 0.04, broker: 0.02 })
  assert.equal(r.length, 1)
  assert.equal(r[0].tipo, 'verifica')
  assert.equal(r[0].pezzi, 10)
  assert.equal(r[0].profitto, undefined)
  globalThis.fetch = async () => { throw new Error('Rete non prevista') }
})
