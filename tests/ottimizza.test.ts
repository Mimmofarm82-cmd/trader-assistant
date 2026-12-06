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

// Commissione minima: sotto una certa quantità il giro non conviene (valuta = null), sopra sì
const soglia = (typeId: number, prezzo: number, perPezzo: number, max: number, minimo: number, gruppo = 'A'): CandidatoPortafoglio => ({
  typeId, gruppo, quantitaMassima: max,
  valuta: (q) => (q < minimo || q > max ? null : { capitale: q * prezzo, profitto: q * perPezzo }),
  costo: (q) => q * prezzo,
})

test('ottimizzatore: «non conviene» non vuol dire «costa troppo» (1–7 no, 8–10 sì → 10 pezzi)', () => {
  const larghi = { riserva: 0, quotaOggetto: 1, quotaGruppo: 1, quotaTotale: 1, slotPerOggetto: 2 }
  const r = ottimizzaPortafoglio([soglia(1, 10, 2, 10, 8)], 1000, [], 10, larghi)
  assert.equal(r.scelte.length, 1)
  assert.equal(r.scelte[0].quantita, 10)
  assert.equal(r.profitto, 20)
})

test('ottimizzatore: lotto minimo trovato anche con molte unità; vincoli sempre rispettati', () => {
  const r = ottimizzaPortafoglio([soglia(1, 10, 2, 5000, 3777)], 100_000, [], 10, limiti)
  assert.equal(r.scelte.length, 1)
  assert.ok(r.scelte[0].quantita >= 3777)
  assert.ok(r.investito <= 80_000 + 1e-9) // riserva
  assert.ok(r.scelte[0].capitale <= 50_000 + 1e-9) // quota per oggetto (50% di 100.000)
  // Se il lotto minimo non entra nella quota, nessuna proposta
  const no = ottimizzaPortafoglio([soglia(1, 10, 2, 9000, 6000)], 100_000, [], 10, limiti)
  assert.equal(no.scelte.length, 0)
})

test('ottimizzatore: sui casi piccoli uguale alla ricerca esaustiva su tutte le quantità intere', () => {
  let seme = 7
  const caso = () => ((seme = (seme * 48271) % 2147483647) / 2147483647)
  for (let prova = 0; prova < 40; prova++) {
    const n = 2 + Math.floor(caso() * 2)
    const c = Array.from({ length: n }, (_, i) => {
      const max = 1 + Math.floor(caso() * 12)
      const minimo = 1 + Math.floor(caso() * max)
      return soglia(i + 1, 50 + Math.floor(caso() * 200), 1 + Math.floor(caso() * 20), max, minimo, caso() < 0.5 ? 'A' : 'B')
    })
    const cash = 500 + Math.floor(caso() * 4000)
    const lim = { riserva: 0.2, quotaOggetto: 0.6, quotaGruppo: 0.8, quotaTotale: 1, slotPerOggetto: 2 }
    const r = ottimizzaPortafoglio(c, cash, [], 10, lim)
    // esaustiva con gli stessi vincoli
    const disponibile = cash * 0.8
    let best = 0
    const rec = (i: number, cap: number, prof: number, gruppi: Record<string, number>) => {
      best = Math.max(best, prof)
      if (i >= c.length) return
      rec(i + 1, cap, prof, gruppi)
      for (let q = 1; q <= c[i].quantitaMassima; q++) {
        const v = c[i].valuta(q)
        if (!v || v.profitto <= 0) continue
        const g = (gruppi[c[i].gruppo] ?? 0) + v.capitale
        if (cap + v.capitale > disponibile || v.capitale > cash * 0.6 || g > cash * 0.8) continue
        rec(i + 1, cap + v.capitale, prof + v.profitto, { ...gruppi, [c[i].gruppo]: g })
      }
    }
    rec(0, 0, 0, {})
    assert.ok(r.esatto)
    assert.ok(Math.abs(r.profitto - best) < 1e-6, `prova ${prova}: ${r.profitto} contro ${best}`)
  }
})
