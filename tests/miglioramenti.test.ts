import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contoViaggio } from '../src/lib/viaggio.ts'
import { parametriPer } from '../src/lib/profiliRaffinazione.ts'
import { costoOpportunita } from '../src/lib/opportunita.ts'

const base = { salti: 10, minutiPerSalto: 1, minutiCaricoScarico: 10, ritornoAVuoto: false, speseExtra: 0, contratto: null }

test('viaggio: profitto per ora con il ritorno a vuoto e le spese', () => {
  const andata = contoViaggio(10_000_000, 100_000_000, base)
  assert.equal(andata.minuti, 20)
  assert.equal(andata.profittoOra, 30_000_000)
  const conRitorno = contoViaggio(10_000_000, 100_000_000, { ...base, ritornoAVuoto: true, speseExtra: 1_000_000 })
  assert.equal(conRitorno.minuti, 30)
  assert.equal(conRitorno.profittoViaggio, 9_000_000)
  assert.equal(conRitorno.profittoOra, 18_000_000)
})

test('viaggio: perdita del carico simulata senza probabilità, coperta dal collaterale del corriere', () => {
  const r = contoViaggio(10_000_000, 100_000_000, base)
  assert.equal(r.perdita.perdi, 100_000_000)
  assert.equal(r.perdita.viaggiPerRecuperare, 10)
  const corriere = contoViaggio(10_000_000, 100_000_000, { ...base, contratto: { ricompensa: 4_000_000, collaterale: 100_000_000 } })
  assert.equal(corriere.profittoViaggio, 6_000_000)
  assert.equal(corriere.minuti, 10) // il volo lo fa il corriere
  assert.equal(corriere.perdita.perdi, 0)
  assert.equal(contoViaggio(-1, 100, base).perdita.viaggiPerRecuperare, null)
  assert.throws(() => contoViaggio(1, 1, { ...base, minutiPerSalto: -1 }))
})

test('raffinazione: ogni stazione con i suoi valori, altrimenti quelli generali dichiarati', () => {
  const profili = { '60003760': { resa: 0.5, tassa: 0.05, confermato: true }, '1': { resa: 7, tassa: 0, confermato: true } }
  const gen = { resa: 0.5, tassa: 0.1 }
  assert.deepEqual(parametriPer(60003760, profili, gen), { resa: 0.5, tassa: 0.05, origine: 'luogo', confermato: true })
  assert.deepEqual(parametriPer(60008494, profili, gen), { resa: 0.5, tassa: 0.1, origine: 'generale', confermato: false })
  assert.equal(parametriPer(1, profili, gen).origine, 'generale') // profilo rotto: non si usa
  assert.equal(parametriPer(null, profili, gen).origine, 'generale')
})

test('industria: costo opportunità dei materiali posseduti, con valori distinti', () => {
  const o = costoOpportunita(
    [{ id: 34, quantita: 1000, prezzo: 5 }, { id: 35, quantita: 100, prezzo: 10 }],
    new Map([[34, 600]]),
    new Map([[34, 4], [35, 9]]),
    new Map([[34, 3]]),
    0.05,
    1000,
  )
  assert.deepEqual(o.materiali[0], { id: 34, servono: 1000, hai: 600, usati: 600, seLiVendi: 2280, costoStorico: 1800, riacquisto: 3000 })
  assert.equal(o.materiali[1].usati, 0)
  assert.equal(o.seLiVendi, 2280)
  assert.equal(o.riacquisto, 3000)
  assert.equal(o.costoStorico, 1800)
  assert.equal(o.profittoControVendita, 1000 + 3000 - 2280)
  // Senza compratori per un materiale che hai: niente confronto, non uno zero inventato
  const senza = costoOpportunita([{ id: 34, quantita: 10, prezzo: 5 }], new Map([[34, 10]]), new Map(), new Map(), 0.05, 100)
  assert.equal(senza.seLiVendi, 0)
  assert.equal(senza.completo, false)
  assert.equal(senza.profittoControVendita, null)
  assert.equal(senza.costoStorico, null)
})
