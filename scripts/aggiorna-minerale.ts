// Prepara le rocce da mining (minerale, ghiaccio, minerale lunare) con i materiali che danno
// quando le raffini, dai dati statici ufficiali di CCP (SDE). Va rilanciato dopo una patch
// che cambia la raffinazione:
//   node scripts/aggiorna-minerale.ts
// Scrive src/dati/minerale.json: [id, nome, gruppo, porzione, volume, skill di raffinazione,
// [[materiale, quantità], …]] e i nomi dei materiali.
import { writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'

const BASE = 'https://sde.evetech.net/tranquility'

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

const gruppi = new Map<number, string>()
await righe<{ groupID: number; categoryID: number; name?: { en?: string }; published?: boolean }>(
  ultima.tables.groups.jsonl.url,
  (g) => {
    if (g.categoryID === 25 && g.published) gruppi.set(g.groupID, g.name?.en ?? '')
  },
)

interface Tipo {
  typeID: number
  groupID: number
  name?: { en?: string }
  published?: boolean
  marketGroupID?: number
  portionSize?: number
  volume?: number
}
const tipi = new Map<number, Tipo>()
const nomi = new Map<number, string>()
await righe<Tipo>(ultima.tables.types.jsonl.url, (t) => {
  nomi.set(t.typeID, t.name?.en ?? '')
  if (gruppi.has(t.groupID) && t.published && t.marketGroupID) tipi.set(t.typeID, t)
})

const materiali = new Map<number, [number, number][]>()
await righe<{ typeID: number; materials: { materialTypeID: number; quantity: number }[] }>(
  ultima.tables.typeMaterials.jsonl.url,
  (m) => {
    if (tipi.has(m.typeID)) materiali.set(m.typeID, m.materials.map((x) => [x.materialTypeID, x.quantity]))
  },
)

const skill = new Map<number, number>()
await righe<{ typeID: number; dogmaAttributes?: { attributeID: number; value: number }[] }>(
  ultima.tables.typeDogma.jsonl.url,
  (d) => {
    if (!tipi.has(d.typeID)) return
    const s = d.dogmaAttributes?.find((a) => a.attributeID === 790)?.value
    if (s) skill.set(d.typeID, s)
  },
)

const rocce = [...tipi.values()]
  // I vecchi «Batch Compressed» sono rimasti nei dati ma non si usano più
  .filter((t) => materiali.has(t.typeID) && !t.name?.en?.startsWith('Batch Compressed'))
  .sort((a, b) => (gruppi.get(a.groupID)! + a.name?.en).localeCompare(gruppi.get(b.groupID)! + b.name?.en))
  .map((t) => [
    t.typeID,
    t.name?.en ?? '',
    gruppi.get(t.groupID) ?? '',
    t.portionSize ?? 1,
    t.volume ?? 0,
    skill.get(t.typeID) ?? 0,
    materiali.get(t.typeID)!,
  ])
const usati = new Set<number>()
rocce.forEach((r) => {
  ;(r[6] as [number, number][]).forEach(([m]) => usati.add(m))
  if (r[5]) usati.add(r[5] as number)
})
const nomiUsati = Object.fromEntries([...usati].map((id) => [id, nomi.get(id) ?? String(id)]))

writeFileSync(
  'src/dati/minerale.json',
  JSON.stringify({ versione: ultima.release, rocce, nomi: nomiUsati }),
)
console.log('Rocce:', rocce.length, '· materiali e skill:', usati.size)
