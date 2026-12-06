import { test } from 'node:test'
import assert from 'node:assert/strict'
import { riconciliaPosizioni } from '../src/lib/posizioni.ts'

const JITA = 60003760
const AMARR = 60008494
const lotti = [{ typeId: 34, luogo: JITA, pezzi: 1000 }]

test('senza asset la posizione è solo ipotizzata (stazione d\'acquisto)', () => {
  const r = riconciliaPosizioni(lotti, null)
  assert.equal(r.oggetti[0].stato, 'ipotizzata')
  assert.deepEqual(r.richieste, lotti)
  assert.equal(r.assetLetti, false)
  assert.equal(r.verificati, 0)
})

test('merce trasportata: la liquidazione la cerca dove sta adesso, non dove l\'hai comprata', () => {
  const r = riconciliaPosizioni(lotti, { asset: [{ typeId: 34, luogo: AMARR, pezzi: 1000 }], inVendita: [] })
  assert.equal(r.oggetti[0].stato, 'spostata')
  assert.deepEqual(r.richieste, [{ typeId: 34, luogo: AMARR, pezzi: 1000 }])
  assert.equal(r.verificati, 1000)
})

test('merce consumata o in un contratto: non la vendo due volte, la segnalo come non trovata', () => {
  const r = riconciliaPosizioni(lotti, { asset: [{ typeId: 34, luogo: JITA, pezzi: 300 }], inVendita: [{ typeId: 34, luogo: JITA, pezzi: 200 }] })
  assert.equal(r.oggetti[0].stato, 'parziale')
  assert.equal(r.oggetti[0].nonTrovati, 500)
  assert.deepEqual(r.oggetti[0].dove, [{ luogo: JITA, pezzi: 500, inVendita: 200 }])
  assert.equal(r.richieste.reduce((s, x) => s + x.pezzi, 0), 500)
  const vuoto = riconciliaPosizioni(lotti, { asset: [], inVendita: [] })
  assert.equal(vuoto.oggetti[0].stato, 'non-trovata')
  assert.equal(vuoto.richieste.length, 0)
})

test('pezzi fisici in più (minati o prodotti) non diventano merce di trading; prima la stazione d\'acquisto', () => {
  const r = riconciliaPosizioni(lotti, {
    asset: [{ typeId: 34, luogo: AMARR, pezzi: 5000 }, { typeId: 34, luogo: JITA, pezzi: 800 }],
    inVendita: [],
  })
  assert.deepEqual(r.oggetti[0].dove, [{ luogo: JITA, pezzi: 800, inVendita: 0 }, { luogo: AMARR, pezzi: 200, inVendita: 0 }])
  assert.equal(r.oggetti[0].stato, 'spostata')
  const tutto = riconciliaPosizioni(lotti, { asset: [{ typeId: 34, luogo: JITA, pezzi: 5000 }], inVendita: [] })
  assert.equal(tutto.oggetti[0].stato, 'verificata')
  assert.deepEqual(tutto.richieste, lotti)
})
