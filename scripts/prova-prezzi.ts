// Prova veloce delle regole dei prezzi: node scripts/prova-prezzi.ts
import { prezzoSopra, prezzoSotto } from '../src/lib/prezzi.ts'

const casi: [string, number, number][] = [
  ['sotto', 1234, 1233],
  ['sotto', 1000, 999.9],
  ['sotto', 4.03, 4.02],
  ['sotto', 0.02, 0.01],
  ['sotto', 15_430_000, 15_420_000],
  ['sotto', 100_000_000, 99_990_000],
  ['sopra', 1233, 1234],
  ['sopra', 999.9, 1000],
  ['sopra', 9999, 10_000],
  ['sopra', 4.02, 4.03],
  ['sopra', 15_420_000, 15_430_000],
]

let errori = 0
for (const [verso, ingresso, atteso] of casi) {
  const ottenuto = verso === 'sotto' ? prezzoSotto(ingresso) : prezzoSopra(ingresso)
  const ok = Math.abs(ottenuto - atteso) < 1e-6
  if (!ok) errori++
  console.log(`${ok ? 'OK ' : 'NO '} ${verso} ${ingresso} → ${ottenuto} (atteso ${atteso})`)
}
process.exit(errori ? 1 : 0)
