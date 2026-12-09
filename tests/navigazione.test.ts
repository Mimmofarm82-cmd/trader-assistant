import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  aperturaVoce,
  CAMPO,
  contaVoce,
  GRUPPI_VALIDI,
  inBassoDi,
  leggiPercorso,
  migraMenu,
  PAGINE,
  pagineVicine,
  percorso,
  posizioneDa,
  PRINCIPALI,
  versoModalita,
  versoPosizione,
  voceDi,
  vociDi,
  type Gruppo,
  type Posizione,
} from '../src/lib/navigazione.ts'

test('installazione nuova: si parte da Inizio e ogni menù apre la sua prima pagina', () => {
  assert.deepEqual(posizioneDa({}), { gruppo: 'inizio', pagina: null })
  assert.deepEqual(posizioneDa({ gruppo: 'trading' }), { gruppo: 'trading', pagina: 'stazione' })
  assert.deepEqual(posizioneDa({ gruppo: 'patrimonio' }), { gruppo: 'patrimonio', pagina: 'capitale' })
  assert.deepEqual(migraMenu({}), {})
})

test('impostazioni salvate con i menù vecchi passano ai menù nuovi', () => {
  assert.deepEqual(migraMenu({ gruppo: 'commercio', schedaCommercio: 'radar' }), { gruppo: 'trading', schedaTrading: 'radar' })
  assert.deepEqual(migraMenu({ gruppo: 'mercato' }), { gruppo: 'trading', schedaTrading: 'mercato' })
  assert.deepEqual(migraMenu({ gruppo: 'ordini', schedaOrdini: 'acquisti' }), { gruppo: 'ordini', schedaOrdini: 'rivendere' })
  assert.deepEqual(migraMenu({ gruppo: 'personaggio', schedaPersonaggio: 'magazzino' }), {
    gruppo: 'patrimonio',
    schedaPatrimonio: 'magazzino',
    schedaPersonaggio: 'profilo',
  })
  // Magazzino ricordato ma un altro menù aperto: resta quel menù
  assert.deepEqual(migraMenu({ gruppo: 'mining', schedaPersonaggio: 'magazzino' }), { gruppo: 'mining', schedaPersonaggio: 'profilo' })
  assert.deepEqual(migraMenu({ gruppo: 'personaggio', schedaPersonaggio: 'base' }), { gruppo: 'personaggio', schedaPersonaggio: 'profilo' })
  // Il campo nuovo, se c'è già, vince su quello vecchio
  assert.deepEqual(migraMenu({ schedaCommercio: 'radar', schedaTrading: 'preferiti' }), { schedaTrading: 'preferiti' })
})

test('la migrazione scarta valori che non esistono', () => {
  assert.deepEqual(migraMenu({ gruppo: 'affari', schedaTrading: 'boh', schedaRisultati: 7 }), {})
  assert.deepEqual(migraMenu({ gruppo: 'risultati', schedaRisultati: 'orari' }), { gruppo: 'risultati', schedaRisultati: 'orari' })
})

test('leggiPercorso: indirizzi nuovi, vecchi e sconosciuti', () => {
  assert.deepEqual(leggiPercorso('#/trading/radar'), { gruppo: 'trading', pagina: 'radar' })
  assert.deepEqual(leggiPercorso('#/trading'), { gruppo: 'trading', pagina: 'stazione' })
  assert.deepEqual(leggiPercorso('#/impostazioni'), { gruppo: 'impostazioni', pagina: null })
  assert.deepEqual(leggiPercorso('#/mercato'), { gruppo: 'trading', pagina: 'mercato' })
  assert.deepEqual(leggiPercorso('#/personaggio/magazzino'), { gruppo: 'patrimonio', pagina: 'magazzino' })
  assert.deepEqual(leggiPercorso('#/ordini/acquisti'), { gruppo: 'ordini', pagina: 'rivendere' })
  assert.deepEqual(leggiPercorso('#/commercio/strategie'), { gruppo: 'trading', pagina: 'strategie' })
  assert.deepEqual(leggiPercorso('#/risultati/statistiche/orari'), { gruppo: 'risultati', pagina: 'orari' })
  assert.equal(leggiPercorso(''), null)
  assert.equal(leggiPercorso('#/'), null)
  assert.equal(leggiPercorso('#/nonesiste'), null)
  assert.equal(leggiPercorso('#/trading/nonesiste'), null)
  assert.equal(leggiPercorso('#/trading/radar/altro'), null)
  assert.equal(leggiPercorso('#/impostazioni/qualcosa'), null)
})

test('andata e ritorno: ogni pagina ha un indirizzo che riporta lì', () => {
  for (const g of GRUPPI_VALIDI as Gruppo[]) {
    const pagine: (string | null)[] = PAGINE[g].length ? [...PAGINE[g]] : [null]
    for (const pagina of pagine) {
      const p = { gruppo: g, pagina }
      assert.deepEqual(leggiPercorso(percorso(p)), p)
      assert.deepEqual(posizioneDa(versoPosizione(p)), p)
    }
  }
})

test('ogni menù con pagine ha il suo campo nelle impostazioni', () => {
  for (const g of GRUPPI_VALIDI) assert.equal(PAGINE[g].length > 0, g in CAMPO, g)
})

// ---------- modalità Industria ----------

const tutteLePagine = (): Posizione[] =>
  GRUPPI_VALIDI.flatMap((g) => (PAGINE[g].length ? PAGINE[g].map((pagina): Posizione => ({ gruppo: g, pagina })) : [{ gruppo: g, pagina: null }]))

test('modalità Trading: le voci sono i menù di prima, con tutte le loro pagine', () => {
  assert.deepEqual(
    vociDi('trading').map((v) => v.id),
    PRINCIPALI,
  )
  for (const v of vociDi('trading')) assert.deepEqual(pagineVicine('trading', v.pagine[0]).length, v.pagine.length > 1 ? v.pagine.length : 0)
  assert.deepEqual(posizioneDa({}), { gruppo: 'inizio', pagina: null })
  assert.equal(voceDi('trading', { gruppo: 'ordini', pagina: 'contratti' })?.id, 'ordini')
})

test('modalità Industria: il flusso del lavoro, ogni pagina in una voce sola e con un indirizzo valido', () => {
  assert.deepEqual(
    vociDi('industria').map((v) => v.id),
    ['oggi', 'pianifica', 'scorte', 'produzione', 'vendite', 'mining', 'risultati'],
  )
  const viste = new Set<string>()
  for (const v of vociDi('industria'))
    for (const p of v.pagine) {
      const k = percorso(p)
      assert.ok(!viste.has(k), `${k} in due voci`)
      viste.add(k)
      assert.deepEqual(leggiPercorso(k), p, k) // lo stesso indirizzo delle due modalità
      assert.equal(voceDi('industria', p)?.id, v.id)
    }
  // Le pagine fuori dai menù dell'industria sono queste, e restano raggiungibili dal loro indirizzo
  const fuori = tutteLePagine()
    .filter((p) => !viste.has(percorso(p)))
    .map(percorso)
  assert.deepEqual(fuori, [
    '#/inizio',
    '#/trading/stazione',
    '#/trading/trasporto',
    '#/trading/preferiti',
    '#/trading/radar',
    '#/trading/calcolatore',
    '#/trading/strategie',
    '#/personaggio/profilo',
    '#/personaggio/piano',
    '#/impostazioni',
  ])
  assert.deepEqual(inBassoDi('industria'), ['oggi', 'pianifica', 'produzione', 'vendite'])
})

test('indirizzi delle voci dell’industria: #/vendite apre la prima pagina, #/pianifica/piano il piano', () => {
  assert.deepEqual(leggiPercorso('#/oggi'), { gruppo: 'oggi', pagina: null })
  assert.deepEqual(leggiPercorso('#/vendite'), { gruppo: 'ordini', pagina: 'ordini' })
  assert.deepEqual(leggiPercorso('#/pianifica/piano'), { gruppo: 'industria', pagina: 'piano' })
  assert.deepEqual(leggiPercorso('#/scorte/contratti'), { gruppo: 'ordini', pagina: 'contratti' })
  assert.deepEqual(leggiPercorso('#/produzione'), { gruppo: 'industria', pagina: 'lavori' })
  assert.equal(leggiPercorso('#/vendite/radar'), null)
  assert.equal(leggiPercorso('#/vendite/ordini/altro'), null)
  // Gli indirizzi vecchi valgono anche con i menù dell'industria
  assert.deepEqual(leggiPercorso('#/ordini/acquisti'), { gruppo: 'ordini', pagina: 'rivendere' })
  assert.equal(voceDi('industria', leggiPercorso('#/ordini/acquisti')!)?.id, 'vendite')
})

test('cambiare modalità: dalla prima pagina a Oggi e ritorno; Impostazioni e pagine comuni restano', () => {
  assert.deepEqual(versoModalita('industria', { gruppo: 'inizio', pagina: null }), { modalita: 'industria', gruppo: 'oggi' })
  assert.deepEqual(versoModalita('trading', { gruppo: 'oggi', pagina: null }), { modalita: 'trading', gruppo: 'inizio' })
  assert.deepEqual(versoModalita('industria', { gruppo: 'industria', pagina: 'piano' }), { modalita: 'industria' })
  assert.deepEqual(versoModalita('industria', { gruppo: 'impostazioni', pagina: null }), { modalita: 'industria' })
  assert.deepEqual(versoModalita('industria', { gruppo: 'trading', pagina: 'radar' }), { modalita: 'industria', gruppo: 'oggi' })
  assert.deepEqual(versoModalita('trading', { gruppo: 'trading', pagina: 'radar' }), { modalita: 'trading' })
  assert.equal(posizioneDa({ ...versoModalita('industria', { gruppo: 'inizio', pagina: null }) }).gruppo, 'oggi')
  // Una modalità sconosciuta salvata nel browser si scarta
  assert.deepEqual(migraMenu({ modalita: 'boh', gruppo: 'oggi' }), { gruppo: 'oggi' })
  assert.deepEqual(migraMenu({ modalita: 'industria' }), { modalita: 'industria' })
})

test('una voce riapre la pagina lasciata se viene da un menù solo; i pallini sommano le pagine', () => {
  const pianifica = vociDi('industria').find((v) => v.id === 'pianifica')!
  assert.deepEqual(aperturaVoce(pianifica, { schedaIndustria: 'piano' }), { gruppo: 'industria', pagina: 'piano' })
  assert.deepEqual(aperturaVoce(pianifica, { schedaIndustria: 'lavori' }), { gruppo: 'industria', pagina: 'classifica' })
  const vendite = vociDi('industria').find((v) => v.id === 'vendite')!
  assert.deepEqual(aperturaVoce(vendite, { schedaOrdini: 'rivendere' }), { gruppo: 'ordini', pagina: 'ordini' })
  const c = { ordini: 2, 'ordini/ordini': 2, 'ordini/rivendere': 3, oggi: 1 }
  assert.equal(contaVoce(vendite, c), 5)
  assert.equal(contaVoce(vociDi('industria')[0], c), 1)
  assert.equal(contaVoce(vociDi('trading').find((v) => v.id === 'ordini')!, c), 2) // come prima: il numero del menù
})
