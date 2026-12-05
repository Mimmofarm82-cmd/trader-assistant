// Minerale: conviene venderlo così com'è o raffinarlo e vendere i materiali?
// Le rocce e i materiali vengono dai dati statici di CCP (scripts/aggiorna-minerale.ts),
// la resa dalle tue skill, i prezzi da Fuzzwork Market.
import { MINING, RAFFINAZIONE, type Hub } from '../config'
import { t } from './lingua'
import { livello, type Skill } from './skill'

export interface Roccia {
  id: number
  nome: string
  gruppo: string
  porzione: number // pezzi che si raffinano insieme
  volume: number // m³ per pezzo
  skill: number // skill di raffinazione di questa roccia
  materiali: { id: number; q: number }[] // per porzione, al 100% di resa
  compressa: boolean
}

export interface DatiMinerale {
  versione: string
  rocce: Roccia[]
  nomi: Record<number, string>
}

let dati: Promise<DatiMinerale> | null = null

export function caricaMinerale(): Promise<DatiMinerale> {
  if (!dati) {
    dati = import('../dati/minerale.json').then((m) => {
      const d = m.default as unknown as {
        versione: string
        rocce: [number, string, string, number, number, number, [number, number][]][]
        nomi: Record<string, string>
      }
      return {
        versione: d.versione,
        rocce: d.rocce.map(([id, nome, gruppo, porzione, volume, skill, mat]) => ({
          id,
          nome,
          gruppo,
          porzione,
          volume,
          skill,
          materiali: mat.map(([id, q]) => ({ id, q })),
          compressa: nome.startsWith('Compressed'),
        })),
        nomi: d.nomi as unknown as Record<number, string>,
      }
    })
    dati.catch(() => (dati = null))
  }
  return dati
}

/** Resa di raffinazione per una roccia, con le tue skill (senza impianti). */
export function resa(skill: Skill | null, roccia: Roccia, base = RAFFINAZIONE.resaBaseStazione): number {
  const lv = (id: number) => (skill ? livello(skill, id) : 0)
  return (
    base *
    (1 + RAFFINAZIONE.bonusReprocessing * lv(RAFFINAZIONE.reprocessing)) *
    (1 + RAFFINAZIONE.bonusEfficiency * lv(RAFFINAZIONE.reprocessingEfficiency)) *
    (1 + RAFFINAZIONE.bonusSkillRoccia * lv(roccia.skill))
  )
}

export type Lato = 'subito' | 'ordine'

interface Lato5 {
  max: string
  min: string
  orderCount: string
}
const ORDINI_MINIMI = 3

/** Oltre il triplo (o sotto un terzo) uno dei due prezzi è quasi sicuramente sbagliato. */
export const affidabile = (differenza: number) => differenza < 2 && differenza > -2 / 3

/** Prezzi in stazione: «subito» = il miglior ordine di acquisto, «ordine» = il miglior ordine di vendita. */
export async function prezziMinerale(hub: Hub, ids: number[], lato: Lato): Promise<Map<number, number>> {
  const prezzi = new Map<number, number>()
  for (let i = 0; i < ids.length; i += 1000) {
    const r = await fetch(`https://market.fuzzwork.co.uk/aggregates/?station=${hub.stazione}&types=${ids.slice(i, i + 1000).join(',')}`)
    if (!r.ok) throw new Error(t('Il servizio prezzi (Fuzzwork) ha risposto {stato}', { stato: r.status }))
    const j = (await r.json()) as Record<string, { buy: Lato5; sell: Lato5 }>
    for (const [id, p] of Object.entries(j)) {
      // Con pochi ordini il prezzo è spesso uno scherzo (0,01 ISK o mille volte il valore): lo scarto
      const v = lato === 'subito' ? p.buy : p.sell
      const prezzo = Number(lato === 'subito' ? v.max : v.min)
      if (prezzo > 0 && Number(v.orderCount) >= ORDINI_MINIMI) prezzi.set(Number(id), prezzo)
    }
  }
  return prezzi
}

export interface Confronto {
  roccia: Roccia
  resa: number
  grezzoM3: number | null // ISK per m³ vendendo la roccia
  raffinatoM3: number | null // ISK per m³ vendendo i materiali (tassa di raffinazione tolta)
  differenza: number | null // raffinato / grezzo − 1
}

export function confronta(rocce: Roccia[], skill: Skill | null, prezzi: Map<number, number>, tassa: number, base?: number): Confronto[] {
  return rocce.map((r) => {
    const q = resa(skill, r, base)
    const pGrezzo = prezzi.get(r.id)
    const grezzoM3 = pGrezzo && r.volume > 0 ? pGrezzo / r.volume : null
    let valore = 0
    let completo = true
    for (const m of r.materiali) {
      const p = prezzi.get(m.id)
      if (!p) completo = false
      else valore += m.q * q * p
    }
    // Valore dei materiali di una porzione, diviso per i pezzi e per il loro volume
    const raffinatoM3 = completo && r.volume > 0 ? (valore * (1 - tassa)) / r.porzione / r.volume : null
    const differenza = grezzoM3 && raffinatoM3 !== null ? raffinatoM3 / grezzoM3 - 1 : null
    return { roccia: r, resa: q, grezzoM3, raffinatoM3, differenza }
  })
}

export type Zona = 'alta' | 'bassa' | 'nulla' | 'pochven' | 'lune' | 'ghiaccio' | 'altro'

/** Dove si trova di solito la roccia (indicativo, vedi MINING in config.ts). */
export function zonaDi(r: Roccia): Zona {
  if (r.gruppo.includes('Moon')) return 'lune'
  if (r.gruppo === 'Ice') return 'ghiaccio'
  for (const [zona, gruppi] of Object.entries(MINING.zone)) if (gruppi.includes(r.gruppo)) return zona as Zona
  return 'altro'
}

export function nomeZona(z: Zona): string {
  switch (z) {
    case 'alta':
      return t('Alta sicurezza (1,0–0,5)')
    case 'bassa':
      return t('Bassa sicurezza (0,4–0,1)')
    case 'nulla':
      return t('Spazio nullo')
    case 'pochven':
      return t('Pochven')
    case 'lune':
      return t('Lune (estrazione delle corporazioni)')
    case 'ghiaccio':
      return t('Ghiaccio')
    default:
      return t('Altre zone')
  }
}

/** Il meglio tra vendere grezzo e raffinato, in ISK per m³; null se i prezzi mancano o sono poco affidabili. */
export function miglioreM3(c: Confronto): number | null {
  if (c.differenza !== null && !affidabile(c.differenza)) return null
  const v = [c.grezzoM3, c.raffinatoM3].filter((x): x is number => x !== null)
  return v.length ? Math.max(...v) : null
}
