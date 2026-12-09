// Il mio magazzino: cosa hai nelle stazioni, quanto vale e quale merce è ferma
// (non è in nessun tuo ordine di vendita). Solo lettura, permesso esi-assets.
import type { Hub } from '../config'
import { esiGet, esiGetTutte } from './esi'
import { nomiOggetti } from './esporta'
import { haPermesso } from './eveAuth'
import { t } from './lingua'
import type { Scorta } from './opportunita'
import type { Fisico } from './posizioni'

export const PERMESSO_ASSET = 'esi-assets.read_assets.v1'

interface AssetEsi {
  item_id: number
  type_id: number
  location_id: number
  location_type: 'station' | 'solar_system' | 'item' | 'other'
  location_flag: string
  quantity: number
  is_singleton: boolean
  is_blueprint_copy?: boolean
}

interface OrdineEsi {
  type_id: number
  is_buy_order?: boolean
}

export interface Luogo {
  id: number
  nome: string
  pezzi: number // oggetti diversi
  subito: number // valore vendendo agli ordini di acquisto
  ordine: number // valore al prezzo di vendita più basso
  nelHub: boolean
}

export interface MerceFerma {
  typeId: number
  luogoId: number
  nome: string
  quantita: number
  luogo: string
  nelHub: boolean
  subito: number
  ordine: number
}

export interface Magazzino {
  luoghi: Luogo[]
  ferma: MerceFerma[] // le 25 più preziose
  fermaTutta: MerceFerma[] // tutta, dalla più preziosa
  totaleSubito: number
  totaleOrdine: number
  oggetti: number
  senzaPrezzo: number // oggetti diversi senza prezzo nell'hub
  righe: { nome: string; quantita: number; luogo: string; subito: number; ordine: number }[] // per il file CSV
}

// Moduli montati, impianti e simili: fanno parte della nave, non sono merce da vendere
const MONTATO = /Slot|Implant|Skill|Booster|SubSystem|Rig|Wardrobe|Fitting/

const nomiLuoghi = new Map<number, Promise<string>>()

export function nomeLuogo(id: number): Promise<string> {
  let p = nomiLuoghi.get(id)
  if (!p) {
    if (id >= 60_000_000 && id < 64_000_000)
      p = esiGet<{ name: string }>(`/universe/stations/${id}`).then((s) => s.name)
    else if (id >= 30_000_000 && id < 33_000_000)
      p = esiGet<{ name: string }>(`/universe/systems/${id}`).then((s) => t('Nello spazio a {sistema}', { sistema: s.name }))
    else if (id > 1_000_000_000_000)
      p = esiGet<{ name: string }>(`/universe/structures/${id}`, true).then((s) => s.name)
    else p = Promise.resolve(t('Altro (es. asset safety)'))
    p = p.catch(() => t('Struttura dei giocatori'))
    nomiLuoghi.set(id, p)
  }
  return p
}

export type PrezziFuzzwork = Record<string, { buy: { max: string }; sell: { min: string } }>

/** Miglior acquisto e miglior vendita in una stazione, a blocchi di 1000 oggetti. */
export async function prezziFuzzwork(stazione: number, tipi: number[]): Promise<PrezziFuzzwork> {
  const prezzi: PrezziFuzzwork = {}
  for (let i = 0; i < tipi.length; i += 1000) {
    const r = await fetch(`https://market.fuzzwork.co.uk/aggregates/?station=${stazione}&types=${tipi.slice(i, i + 1000).join(',')}`)
    if (!r.ok) throw new Error(t('Il servizio prezzi (Fuzzwork) ha risposto {stato}', { stato: r.status }))
    Object.assign(prezzi, await r.json())
  }
  return prezzi
}

export async function caricaMagazzino(characterId: number, hub: Hub): Promise<Magazzino | null> {
  if (!haPermesso(PERMESSO_ASSET)) return null
  const [asset, ordini] = await Promise.all([
    esiGetTutte<AssetEsi>(`/characters/${characterId}/assets`, true),
    esiGet<OrdineEsi[]>(`/characters/${characterId}/orders`, true),
  ])
  const perId = new Map(asset.map((a) => [a.item_id, a]))
  // Il luogo vero: risale da contenitori e navi fino alla stazione o struttura
  const radice = (a: AssetEsi) => {
    let x = a
    for (let i = 0; i < 10 && x.location_type === 'item' && perId.has(x.location_id); i++) x = perId.get(x.location_id)!
    return x.location_id
  }

  const tipi = [...new Set(asset.map((a) => a.type_id))]
  const prezzi = await prezziFuzzwork(hub.stazione, tipi)
  const prezzo = (a: AssetEsi) => {
    if (a.is_blueprint_copy) return { subito: 0, ordine: 0 }
    const p = prezzi[a.type_id]
    return { subito: Number(p?.buy.max) || 0, ordine: Number(p?.sell.min) || 0 }
  }

  const luoghiId = [...new Set(asset.map(radice))]
  const [nomiL, nomiO] = await Promise.all([
    Promise.all(luoghiId.map(nomeLuogo)).then((n) => new Map(luoghiId.map((id, i) => [id, n[i]]))),
    nomiOggetti(tipi),
  ])

  const inVendita = new Set(ordini.filter((o) => !o.is_buy_order).map((o) => o.type_id))
  const luoghi = new Map<number, Luogo>()
  const ferma = new Map<string, MerceFerma>()
  const righe: Magazzino['righe'] = []
  let senzaPrezzo = 0
  const contati = new Set<number>()
  for (const a of asset) {
    const l = radice(a)
    const p = prezzo(a)
    const subito = p.subito * a.quantity
    const ordine = p.ordine * a.quantity
    if (!p.subito && !p.ordine && !a.is_blueprint_copy && !contati.has(a.type_id)) {
      contati.add(a.type_id)
      senzaPrezzo++
    }
    const luogo = luoghi.get(l) ?? { id: l, nome: nomiL.get(l) ?? String(l), pezzi: 0, subito: 0, ordine: 0, nelHub: l === hub.stazione }
    luogo.pezzi++
    luogo.subito += subito
    luogo.ordine += ordine
    luoghi.set(l, luogo)
    righe.push({ nome: nomiO.get(a.type_id) ?? String(a.type_id), quantita: a.quantity, luogo: luogo.nome, subito, ordine })

    if (a.is_singleton || MONTATO.test(a.location_flag) || inVendita.has(a.type_id) || !(subito || ordine)) continue
    const k = `${a.type_id}:${l}`
    const f = ferma.get(k) ?? { typeId: a.type_id, luogoId: l, nome: nomiO.get(a.type_id) ?? String(a.type_id), quantita: 0, luogo: luogo.nome, nelHub: luogo.nelHub, subito: 0, ordine: 0 }
    f.quantita += a.quantity
    f.subito += subito
    f.ordine += ordine
    ferma.set(k, f)
  }

  const valore = (x: { subito: number; ordine: number }) => Math.max(x.subito, x.ordine)
  return {
    luoghi: [...luoghi.values()].sort((a, b) => valore(b) - valore(a)),
    ferma: [...ferma.values()].sort((a, b) => valore(b) - valore(a)).slice(0, 25),
    fermaTutta: [...ferma.values()].sort((a, b) => valore(b) - valore(a)),
    totaleSubito: [...luoghi.values()].reduce((s, l) => s + l.subito, 0),
    totaleOrdine: [...luoghi.values()].reduce((s, l) => s + l.ordine, 0),
    oggetti: asset.length,
    senzaPrezzo,
    righe: righe.sort((a, b) => a.luogo.localeCompare(b.luogo) || b.subito - a.subito),
  }
}

/**
 * Dove sta fisicamente la merce: pezzi negli hangar per oggetto e stazione (risalendo da contenitori
 * e navi) e pezzi nei tuoi ordini di vendita aperti. Esclusi i moduli montati e gli oggetti
 * assemblati (navi, contenitori). null senza il permesso degli asset.
 */
export async function leggiFisico(characterId: number): Promise<{ fisico: Fisico; ora: Date } | null> {
  if (!haPermesso(PERMESSO_ASSET)) return null
  const [asset, ordini] = await Promise.all([
    esiGetTutte<AssetEsi>(`/characters/${characterId}/assets`, true),
    esiGet<{ type_id: number; location_id: number; volume_remain: number; is_buy_order?: boolean }[]>(`/characters/${characterId}/orders`, true),
  ])
  const perId = new Map(asset.map((a) => [a.item_id, a]))
  const radice = (a: AssetEsi) => {
    let x = a
    for (let i = 0; i < 10 && x.location_type === 'item' && perId.has(x.location_id); i++) x = perId.get(x.location_id)!
    return x.location_id
  }
  return {
    fisico: {
      asset: asset
        .filter((a) => !a.is_singleton && !MONTATO.test(a.location_flag))
        .map((a) => ({ typeId: a.type_id, luogo: radice(a), pezzi: a.quantity })),
      inVendita: ordini.filter((o) => !o.is_buy_order).map((o) => ({ typeId: o.type_id, luogo: o.location_id, pezzi: o.volume_remain })),
    },
    ora: new Date(),
  }
}

const scorteLette = new Map<number, Promise<{ scorte: Scorta[]; ora: number; radici: Map<number, number> }>>()

/**
 * Le tue scorte con il luogo: pezzi per oggetto e per stazione o struttura (risalendo da contenitori
 * e navi), moduli montati esclusi. Una lettura per personaggio e per pagina aperta: CCP aggiorna gli
 * asset al massimo ogni ora. null senza il permesso.
 */
export function scorteConLuogo(characterId: number): Promise<{ scorte: Scorta[]; ora: number; radici: Map<number, number> }> | null {
  if (!haPermesso(PERMESSO_ASSET)) return null
  let p = scorteLette.get(characterId)
  if (!p) {
    p = esiGetTutte<AssetEsi>(`/characters/${characterId}/assets`, true).then((asset) => {
      const perId = new Map(asset.map((a) => [a.item_id, a]))
      const radice = (a: AssetEsi) => {
        let x = a
        for (let i = 0; i < 10 && x.location_type === 'item' && perId.has(x.location_id); i++) x = perId.get(x.location_id)!
        return x.location_id
      }
      const m = new Map<string, Scorta>()
      const radici = new Map<number, number>() // ogni oggetto (anche un blueprint) → la stazione o struttura dove sta
      for (const a of asset) {
        radici.set(a.item_id, radice(a))
        if (MONTATO.test(a.location_flag)) continue
        const luogo = radice(a)
        const k = `${a.type_id}:${luogo}`
        const s = m.get(k) ?? { typeId: a.type_id, luogo, pezzi: 0 }
        s.pezzi += a.quantity
        m.set(k, s)
      }
      return { scorte: [...m.values()], ora: Date.now(), radici }
    })
    scorteLette.set(characterId, p)
    p.catch(() => scorteLette.delete(characterId))
  }
  return p
}

/** Pezzi che hai per ogni oggetto, in tutti i luoghi insieme. null senza il permesso. */
export function quantitaPossedute(characterId: number): Promise<Map<number, number>> | null {
  return (
    scorteConLuogo(characterId)?.then(({ scorte }) => {
      const m = new Map<number, number>()
      for (const s of scorte) m.set(s.typeId, (m.get(s.typeId) ?? 0) + s.pezzi)
      return m
    }) ?? null
  )
}
