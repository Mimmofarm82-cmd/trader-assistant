// Prepara le ricette di produzione T1 e T2 (con l'invenzione) dai dati statici ufficiali di CCP (SDE).
// Va rilanciato dopo una patch del gioco che cambia i blueprint:
//   node scripts/aggiorna-industria.ts
// Scarica blueprints e types (circa 150 MB, solo durante lo script) e scrive
// src/dati/industria.json, che contiene solo quello che serve al programma.
// Decryptor: [id, moltiplicatore di probabilità, run in più, ME in più, TE in più].
import { writeFileSync, mkdirSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'

const BASE = 'https://sde.evetech.net/tranquility'

interface Quantita {
  typeID: number
  quantity: number
}
interface Attivita {
  time: number
  materials?: Quantita[]
  products?: (Quantita & { probability?: number })[]
  skills?: { typeID: number; level: number }[]
}
interface Blueprint {
  blueprintTypeID: number
  activities: { manufacturing?: Attivita; invention?: Attivita }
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

// Invenzione: quale blueprint T1 produce ogni blueprint T2, con datacore e probabilità.
type Invenzione = [number, number, number, number, [number, number][], [number, number][], number]
// blueprint T2 → [blueprint T1, probabilità, run, tempo, datacore, skill, skill di codifica]
const invenzioni = new Map<number, Invenzione>()
for (const b of blueprint) {
  const inv = b.activities.invention
  const prodotto = inv?.products?.[0]
  if (!inv || !prodotto?.probability || !inv.materials?.length) continue
  if (!tipi.get(b.blueprintTypeID)?.marketGroupID) continue // il blueprint T1 deve essere in vendita
  invenzioni.set(prodotto.typeID, [
    b.blueprintTypeID,
    prodotto.probability,
    prodotto.quantity,
    inv.time,
    inv.materials.map((x) => [x.typeID, x.quantity]),
    (inv.skills ?? []).map((s) => [s.typeID, s.level]),
    // La skill di codifica pesa diversamente dalle due di scienza nella probabilità.
    inv.skills?.find((s) => tipi.get(s.typeID)?.name?.en?.endsWith('Encryption Methods'))?.typeID ?? 0,
  ])
}

// T1: blueprint e prodotto pubblicati e in vendita sul mercato (chi non ha il blueprint lo
// può comprare; così restano fuori i blueprint da evento, solo copie).
// T2: il blueprint si ottiene con l'invenzione da un blueprint T1 in vendita.
// Niente varianti fazione, storyline o T3.
type Ricetta = [number, number, number, number, [number, number][], [number, number][], number, Invenzione | 0]
const ricette: Ricetta[] = []
const usati = new Set<number>()
for (const b of blueprint) {
  const m = b.activities.manufacturing
  const p = m?.products?.[0]
  if (!m || !p || !m.materials?.length) continue
  const bp = tipi.get(b.blueprintTypeID)
  const prodotto = tipi.get(p.typeID)
  if (!bp?.published || !prodotto?.published || !prodotto.marketGroupID) continue
  const tech = prodotto.techLevel ?? 1
  const meta = prodotto.metaGroupID ?? 1
  let invenzione: Invenzione | 0 = 0
  if (tech === 1 && meta === 1) {
    if (!bp.marketGroupID) continue
  } else if (tech === 2 && meta === 2) {
    invenzione = invenzioni.get(b.blueprintTypeID) ?? 0
    if (!invenzione) continue
    if (invenzione[4].some(([id]) => !tipi.get(id)?.marketGroupID)) continue
  } else continue
  if (m.materials.some((x) => !tipi.get(x.typeID)?.marketGroupID)) continue // materiali che non si comprano
  ricette.push([
    b.blueprintTypeID,
    p.typeID,
    p.quantity,
    m.time,
    m.materials.map((x) => [x.typeID, x.quantity]),
    (m.skills ?? []).map((s) => [s.typeID, s.level]),
    tech,
    invenzione,
  ])
  usati.add(b.blueprintTypeID).add(p.typeID)
  m.materials.forEach((x) => usati.add(x.typeID))
  m.skills?.forEach((s) => usati.add(s.typeID))
  if (invenzione) {
    usati.add(invenzione[0])
    invenzione[4].forEach(([id]) => usati.add(id))
    invenzione[5].forEach(([id]) => usati.add(id))
  }
}
ricette.sort((a, b) => a[1] - b[1])

// Decryptor per l'invenzione T2: gli 8 generici (gli altri servono solo per il T3).
// Attributi: 1112 moltiplicatore di probabilità, 1113 ME, 1114 TE, 1124 run in più.
const idDecryptor = new Set(
  [...tipi.values()].filter((t) => t.published && t.marketGroupID && t.name?.en?.endsWith(' Decryptor')).map((t) => t.typeID),
)
const decryptor: [number, number, number, number, number][] = []
await righe<{ typeID?: number; _key?: number; dogmaAttributes?: { attributeID: number; value: number }[] }>(
  ultima.tables.typeDogma.jsonl.url,
  (t) => {
    const id = t.typeID ?? t._key ?? 0
    if (!idDecryptor.has(id)) return
    const a = (n: number) => t.dogmaAttributes?.find((x) => x.attributeID === n)?.value ?? 0
    decryptor.push([id, a(1112), a(1124), a(1113), a(1114)])
    usati.add(id)
  },
)
decryptor.sort((a, b) => a[0] - b[0])
console.log('Decryptor:', decryptor.length)

const nomi: Record<number, string> = {}
for (const id of [...usati].sort((a, b) => a - b)) nomi[id] = tipi.get(id)?.name?.en ?? String(id)

mkdirSync('src/dati', { recursive: true })
writeFileSync('src/dati/industria.json', JSON.stringify({ versione: ultima.release, ricette, decryptor, nomi }))
console.log('Ricette scritte:', ricette.length, '(T2:', ricette.filter((r) => r[6] === 2).length + ')', '— oggetti con nome:', Object.keys(nomi).length)
