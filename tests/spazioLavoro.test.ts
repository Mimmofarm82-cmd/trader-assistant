import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  aggiungi,
  ARCHIVIO_VUOTO,
  archivioSpazioValido,
  cambiaLarghezza,
  conDisposizione,
  disposizioneDi,
  iniziale,
  mancanti,
  sposta,
  togli,
} from '../src/lib/spazioLavoro.ts'
import { byteDi, daCopiare, eSpazioPieno, impronta, senzaSessione } from '../src/lib/spazio.ts'

const ids = (d: { pannelli: { id: string }[] }) => d.pannelli.map((x) => x.id)

test('disposizioni iniziali; sul telefono tutti i pannelli normali', () => {
  assert.deepEqual(ids(iniziale('trading', 'computer')), ['capitale', 'ordini', 'occasioni', 'preferiti'])
  assert.deepEqual(ids(iniziale('mining', 'computer')), ['mining', 'capitale', 'lavori'])
  assert.deepEqual(ids(iniziale('industria', 'computer')), ['lavori', 'capitale', 'mining'])
  assert.ok(iniziale('trading', 'computer').pannelli.some((x) => x.larghezza === 'larga'))
  assert.ok(iniziale('trading', 'telefono').pannelli.every((x) => x.larghezza === 'normale'))
})

test('per personaggio e per dispositivo, separati', () => {
  const mia = togli(iniziale('trading', 'computer'), 'preferiti')
  const a = conDisposizione(ARCHIVIO_VUOTO, 7, 'computer', mia)
  assert.deepEqual(ids(disposizioneDi(a, 7, 'computer')), ['capitale', 'ordini', 'occasioni'])
  assert.deepEqual(ids(disposizioneDi(a, 7, 'telefono')), ids(iniziale('trading', 'telefono')))
  assert.deepEqual(ids(disposizioneDi(a, 8, 'computer')), ids(iniziale('trading', 'computer')))
  assert.deepEqual(ARCHIVIO_VUOTO.personaggi, {})
})

test('spostare, togliere, aggiungere e allargare', () => {
  const d = iniziale('mining', 'computer')
  assert.deepEqual(ids(sposta(d, 'capitale', -1)), ['capitale', 'mining', 'lavori'])
  assert.deepEqual(ids(sposta(d, 'lavori', 1)), ids(d))
  assert.equal(sposta(d, 'mining', -1), d)
  const t = togli(d, 'capitale')
  assert.deepEqual(mancanti(t), ['capitale', 'ordini', 'occasioni', 'preferiti'])
  assert.deepEqual(ids(aggiungi(t, 'capitale')), ['mining', 'lavori', 'capitale'])
  assert.equal(aggiungi(d, 'mining'), d)
  assert.equal(cambiaLarghezza(d, 'mining').pannelli[0].larghezza, 'normale')
  assert.equal(cambiaLarghezza(d, 'capitale').pannelli[1].larghezza, 'larga')
})

test('archivio letto da un backup: tiene solo quello che riconosce', () => {
  assert.equal(archivioSpazioValido(null), null)
  assert.equal(archivioSpazioValido({ versione: 2, personaggi: {} }), null)
  assert.equal(archivioSpazioValido({ versione: 1, personaggi: [] }), null)
  const v = archivioSpazioValido({
    versione: 1,
    personaggi: {
      '7': {
        computer: {
          preset: 'trading',
          pannelli: [{ id: 'ordini', larghezza: 'larga' }, { id: 'ordini' }, { id: 'virus', larghezza: 'larga' }, { id: 'capitale', larghezza: 'enorme' }],
          extra: 'x',
        },
        telefono: { preset: 'sconosciuto', pannelli: [] },
      },
      abc: { computer: { preset: 'trading', pannelli: [] } },
    },
  })
  assert.deepEqual(v, {
    versione: 1,
    personaggi: { '7': { computer: { preset: 'trading', pannelli: [{ id: 'ordini', larghezza: 'larga' }, { id: 'capitale', larghezza: 'normale' }] } } },
  })
})

test('copia di sicurezza: impronte, sessione mai copiata', () => {
  assert.equal(impronta('abc'), impronta('abc'))
  assert.notEqual(impronta('abc'), impronta('abd'))
  assert.ok(impronta('').startsWith('0:'))
  assert.deepEqual(daCopiare(['ta.sessione', 'ta.pg.1', 'altro', 'ta.impostazioni']), ['ta.impostazioni', 'ta.pg.1'])
  const p = JSON.parse(senzaSessione(JSON.stringify({ nome: 'X', sessione: '{"token":"s"}', dati: { 'ta.registro': '[]' } }))!)
  assert.equal(p.sessione, null)
  assert.deepEqual(p.dati, { 'ta.registro': '[]' })
  assert.equal(senzaSessione('non json'), null)
  assert.equal(senzaSessione('{"nome":"X"}'), null)
  assert.equal(byteDi('ab', 'cde'), 10)
  assert.ok(eSpazioPieno({ name: 'QuotaExceededError' }))
  assert.ok(eSpazioPieno({ code: 22 }))
  assert.ok(!eSpazioPieno(new Error('x')))
})
