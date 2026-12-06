import test from 'node:test'
import assert from 'node:assert/strict'
import { calcolaSoglie, controllaGiro, prezzoDiPareggio } from '../src/lib/soglie.ts'
import { prezzoValido } from '../src/lib/prezzi.ts'
import type { ParametriTrading } from '../src/lib/logicaTrading.ts'

const p: ParametriTrading = {
  quotaStazione: .25, quotaPersonale: .05, quotaFlussoAcquisto: .5,
  giorniAcquistoMassimi: 2, giorniVenditaMassimi: 3, giorniMinimiPerGiro: 1,
  modificheAcquisto: 1, modificheVendita: 2, scostamentoPerModifica: .005,
  scontoReinserimento: 0, commissioneMinima: 100, margineMinimo: .04,
  ribassoStress: .05, massimoPrezzoSuStorico: 1.15, giorniAttiviMinimi: 25,
  massimoRitardoStoricoGiorni: 2, massimaEtaPrezziMs: 900_000,
}
const tasse = { broker: .02, vendita: .05 }
const base = { acquisto: 100_000, vendita: 150_000, quantita: 50, tasse, p, budget: 10_000_000, quantitaMassimaFlusso: 80 }

test('soglie: i prezzi proposti sono validi nel gioco e passano davvero i controlli', () => {
  const s = calcolaSoglie(base)
  assert.ok(s.acquistoMassimo! > base.acquisto)
  assert.ok(prezzoValido(s.acquistoMassimo!))
  assert.equal(controllaGiro(s.acquistoMassimo!, base.vendita, base.quantita, tasse, p), null)
  // un tick sopra non passa più: è davvero il massimo
  assert.notEqual(controllaGiro(s.acquistoMassimo! + 100, base.vendita, base.quantita, tasse, p), null)
  assert.ok(prezzoValido(s.venditaMinima!))
  assert.equal(controllaGiro(base.acquisto, s.venditaMinima!, base.quantita, tasse, p), null)
  assert.notEqual(controllaGiro(base.acquisto, s.venditaMinima! - 100, base.quantita, tasse, p), null)
})

test('soglie: quantità limitata dallo scenario dei volumi o dal budget, minima per le commissioni', () => {
  const s = calcolaSoglie(base)
  assert.equal(s.quantitaMassima, 80)
  assert.equal(s.limiteQuantita, 'flusso')
  const b = calcolaSoglie({ ...base, budget: 1_000_000 })
  assert.equal(b.limiteQuantita, 'budget')
  assert.ok(b.quantitaMassima < 10)
  // prezzi bassi: la commissione minima di 100 ISK pesa sui giri piccoli
  const c = calcolaSoglie({ ...base, acquisto: 10, vendita: 14, quantita: 1000, budget: 1e9, quantitaMassimaFlusso: 100_000 })
  assert.ok(c.quantitaMinima! > 1)
  assert.equal(controllaGiro(10, 14, c.quantitaMinima!, tasse, p), null)
  assert.notEqual(controllaGiro(10, 14, c.quantitaMinima! - 1, tasse, p), null)
})

test('soglie: senza soluzione lo dice, non inventa un prezzo', () => {
  const s = calcolaSoglie({ ...base, vendita: 100, acquisto: 100, quantita: 1 }) // commissioni minime più grandi del ricavo
  assert.equal(s.acquistoMassimo, null)
  assert.ok(s.vincoloAcquisto)
})

test('prezzo di pareggio: copre costo e costi ulteriori dopo la tassa', () => {
  const v = prezzoDiPareggio(1000, 100, 0.05, 50)!
  assert.ok(prezzoValido(v))
  assert.ok(v * 100 * 0.95 >= 1050)
  assert.ok((v - 0.01) * 100 * 0.95 < 1050)
})
