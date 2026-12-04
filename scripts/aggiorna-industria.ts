// Prepara le ricette di produzione T1 dai dati statici ufficiali di CCP (SDE).
// Va rilanciato dopo una patch del gioco che cambia i blueprint:
//   node scripts/aggiorna-industria.ts
// Scarica blueprints e types (circa 150 MB, solo durante lo script) e scrive
// src/dati/industria.json, che contiene solo quello che serve al programma.
import { writeFileSync, mkdirSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'

const BASE = 'https://sde.evetech.net/tranquility'

interface Quantita {
  typeID: number
  quantity: number
}
interface Blueprint {
  blueprintTypeID: number
  activities: {
    manufacturing?: {
      time: number
      materials?: Quantita[]
      products?: Quantita[]
      skills?: { typeID: number; level: number }[]
    }
  }
}
interface Tipo {
  typeID: number
  name?: { en?: string }
  published?: boolean
  marketGroupID?: number
  techLevel?: number
  metaGroupID?: number
}

async function righe<T>(url: string, ogni: (r: T) => void) {
  const r = await fetch(url)
  if (!r.ok || !r.body) throw new Error(`${url}: ${r.status}`)
  const lettore = createInterface({ input: Readable.fromWeb(r.body as never) })
  for await (const riga of lettore) if (riga.trim()) ogni(JSON.parse(riga) as T)
}

const ultima = (await (await fetch(`${BASE}/latest/`)).json()) as {
  release: string
  tables: Record<string, { jsonl: { url: string } }>
}
console.log('Versione dei dati di CCP:', ultima.release)

const blueprint: Blueprint[] = []
await righe<Blueprint>(ultima.tables.blueprints.jsonl.url, (b) => blueprint.push(b))
console.log('Blueprint letti:', blueprint.length)

const tipi = new Map<number, Tipo>()
await righe<Tipo>(ultima.tables.types.jsonl.url, (t) =>
  tipi.set(t.typeID, {
    typeID: t.typeID,
    name: { en: t.name?.en },
    published: t.published,
    marketGroupID: t.marketGroupID,
    techLevel: t.techLevel,
    metaGroupID: t.metaGroupID,
  }),
)
console.log('Oggetti letti:', tipi.size)

// Solo T1 normali: blueprint e prodotto pubblicati e in vendita sul mercato,
// niente varianti fazione, storyline, T2 o T3.
const ricette: [number, number, number, number, [number, number][], [number, number][]][] = []
const usati = new Set<number>()
for (const b of blueprint) {
  const m = b.activities.manufacturing
  const p = m?.products?.[0]
  if (!m || !p || !m.materials?.length) continue
  const bp = tipi.get(b.blueprintTypeID)
  const prodotto = tipi.get(p.typeID)
  // Il blueprint deve essere in vendita sul mercato: chi non ce l'ha lo può comprare.
  // Così restano fuori anche i blueprint da evento (solo copie, non in vendita).
  if (!bp?.published || !bp.marketGroupID || !prodotto?.published || !prodotto.marketGroupID) continue
  if ((prodotto.techLevel ?? 1) !== 1 || (prodotto.metaGroupID ?? 1) !== 1) continue
  if (m.materials.some((x) => !tipi.get(x.typeID)?.marketGroupID)) continue // materiali che non si comprano
  ricette.push([
    b.blueprintTypeID,
    p.typeID,
    p.quantity,
    m.time,
    m.materials.map((x) => [x.typeID, x.quantity]),
    (m.skills ?? []).map((s) => [s.typeID, s.level]),
  ])
  usati.add(b.blueprintTypeID).add(p.typeID)
  m.materials.forEach((x) => usati.add(x.typeID))
  m.skills?.forEach((s) => usati.add(s.typeID))
}
ricette.sort((a, b) => a[1] - b[1])

const nomi: Record<number, string> = {}
for (const id of [...usati].sort((a, b) => a - b)) nomi[id] = tipi.get(id)?.name?.en ?? String(id)

mkdirSync('src/dati', { recursive: true })
writeFileSync('src/dati/industria.json', JSON.stringify({ versione: ultima.release, ricette, nomi }))
console.log('Ricette T1 scritte:', ricette.length, '— oggetti con nome:', Object.keys(nomi).length)
