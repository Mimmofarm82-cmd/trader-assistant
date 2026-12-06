import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CAMPO,
  GRUPPI_VALIDI,
  leggiPercorso,
  migraMenu,
  PAGINE,
  percorso,
  posizioneDa,
  versoPosizione,
  type Gruppo,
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
