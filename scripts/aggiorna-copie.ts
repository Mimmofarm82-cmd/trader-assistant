// Tempi di copia dei blueprint, dai dati statici ufficiali di CCP (SDE, ultima versione: CCP tiene
// online solo quella): servono a programmare le copie T1 che l'invenzione consuma.
// Va rilanciato dopo scripts/aggiorna-industria.ts:
//   node scripts/aggiorna-copie.ts
// Scarica solo la tabella dei blueprint e scrive src/dati/copie.json:
// [blueprint, secondi per run di copia, run massimi di una copia].
import { readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'

const BASE = 'https://sde.evetech.net/tranquility'
const industria = JSON.parse(readFileSync('src/dati/industria.json', 'utf8')) as {
  versione: string
  ricette: [number, number, number, number, unknown, unknown, number, [number, ...unknown[]] | 0][]
}
// I blueprint delle ricette e quelli T1 da cui si inventa il T2
const servono = new Set<number>()
for (const r of industria.ricette) {
  servono.add(r[0])
  if (r[7]) servono.add(r[7][0])
}

const ultima = (await (await fetch(`${BASE}/latest/`)).json()) as { release: string; tables: Record<string, { jsonl: { url: string } }> }
const url = ultima.tables.blueprints.jsonl.url
const r = await fetch(url)
if (!r.ok || !r.body) throw new Error(`${url}: ${r.status}`)
const copie: [number, number, number][] = []
const lettore = createInterface({ input: Readable.fromWeb(r.body as never) })
for await (const riga of lettore) {
  if (!riga.trim()) continue
  const b = JSON.parse(riga) as { blueprintTypeID?: number; _key?: number; maxProductionLimit?: number; activities?: { copying?: { time: number } } }
  const id = b.blueprintTypeID ?? b._key ?? 0
  const tempo = b.activities?.copying?.time
  if (servono.has(id) && tempo && tempo > 0) copie.push([id, tempo, b.maxProductionLimit ?? 0])
}
copie.sort((a, b) => a[0] - b[0])
writeFileSync('src/dati/copie.json', JSON.stringify({ versione: ultima.release, copie }))
console.log('Versione:', ultima.release, '(ricette:', industria.versione + ') — blueprint con tempo di copia:', copie.length, 'su', servono.size)
