import test from 'node:test'
import assert from 'node:assert/strict'
import { ottimizzaPortafoglio, type CandidatoPortafoglio } from '../src/lib/ottimizza.ts'

const limiti = { riserva: 0.2, quotaOggetto: 0.5, quotaGruppo: 1, quotaTotale: 1, slotPerOggetto: 2 }
// commissione minima di 100: le piccole quantità rendono meno
const cand = (typeId: number, prezzo: number, margine: number, max: number, gruppo = 'A'): CandidatoPortafoglio => ({
  typeId, gruppo, quantitaMassima: max,
  valuta: (q) => (q < 1 || q > max ? null : { capitale: q * prezzo + 100, profitto: q * prezzo * margine - 100 }),
})

function esaustiva(c: CandidatoPortafoglio[], disponibile: number, capOggetto: number) {
  let best = 0
  const rec = (i: number, cap: number, prof: number) => {
    best = Math.max(best, prof)
    if (i >= c.length) return
    rec(i + 1, cap, prof)
    for (let q = 1; q <= c[i].quantitaMassima; q++) {
      const v = c[i].valuta(q)!
      if (v.profitto <= 0 || cap + v.capitale > disponibile || v.capitale > capOggetto) continue
      rec(i + 1, cap + v.capitale, prof + v.profitto)
    }
  }
  rec(0, 0, 0)
  return best
}

test('ottimizzatore: mai peggio del greedy, vicino alla ricerca esaustiva, vincoli rispettati', () => {
  const c = [cand(1, 100, 0.1, 30), cand(2, 50, 0.12, 40), cand(3, 200, 0.08, 10)]
  const r = ottimizzaPortafoglio(c, 10_000, [], 10, limiti)
  assert.ok(r.esatto)
  assert.ok(r.profitto >= r.profittoGreedy - 1e-9)
  assert.ok(r.investito <= 8000 + 1e-9) // riserva del 20%
  for (const s of r.scelte) assert.ok(s.capitale <= 5000 + 1e-9) // quota per oggetto
  const ottimo = esaustiva(c, 8000, 5000)
  assert.ok(r.profitto >= ottimo * 0.97, `${r.profitto} vs ${ottimo}`)
})

test('ottimizzatore: risultato riproducibile, limite di oggetti, slot non verificati = nessun piano', () => {
  const c = [cand(1, 100, 0.1, 30), cand(2, 50, 0.12, 40), cand(3, 200, 0.08, 10)]
  assert.deepEqual(ottimizzaPortafoglio(c, 10_000, [], 10, limiti), ottimizzaPortafoglio(c, 10_000, [], 10, limiti))
  assert.equal(ottimizzaPortafoglio(c, 10_000, [], 10, limiti, 1).scelte.length, 1)
  assert.equal(ottimizzaPortafoglio(c, 10_000, [], 2, limiti).scelte.length, 1) // 2 slot = 1 oggetto
  assert.equal(ottimizzaPortafoglio(c, 10_000, [], null, limiti).scelte.length, 0)
})

test('ottimizzatore: ricerca interrotta dice «miglior piano trovato», categoria limitata', () => {
  const molti = Array.from({ length: 25 }, (_, i) => cand(i + 1, 1000 + 10 * i, 0.05 + i / 1000, 50, i % 2 ? 'A' : 'B'))
  const r = ottimizzaPortafoglio(molti, 1_000_000, [], 100, { ...limiti, quotaGruppo: 0.3 }, null, 20)
  assert.equal(r.esatto, false)
  assert.ok(r.profitto >= r.profittoGreedy - 1e-9)
  const perGruppo = new Map<string, number>()
  for (const s of r.scelte) {
    const g = (s.typeId - 1) % 2 ? 'A' : 'B'
    perGruppo.set(g, (perGruppo.get(g) ?? 0) + s.capitale)
  }
  for (const v of perGruppo.values()) assert.ok(v <= 300_000 + 1e-9)
})
