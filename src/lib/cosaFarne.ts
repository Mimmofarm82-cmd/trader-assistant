// «Cosa farne»: rocce e materiali nel tuo hangar. Conviene venderli grezzi, raffinarli,
// o usarli per costruire qualcosa? Solo consigli: raffinare, costruire e vendere lo fai tu nel gioco.
import { INDUSTRIA, RICERCA, type Hub } from '../config'
import type { MieiBlueprint } from './blueprint'
import { esiGet, esiGetTutte } from './esi'
import { haPermesso } from './eveAuth'
import {
  calcola,
  caricaRicette,
  indiciDiCosto,
  prezziDiRiferimento,
  prezziPerRicette,
  quantitaMateriale,
  type Calcolo,
  type ModoVendita,
} from './industria'
import { nomeLuogo, PERMESSO_ASSET } from './magazzino'
import { inParallelo } from './mercato'
import { caricaMinerale, confronta, resa, type Confronto, type DatiMinerale, type Roccia } from './minerale'
import type { Skill } from './skill'
import type { Tasse } from './tasse'

interface AssetEsi {
  item_id: number
  type_id: number
  location_id: number
  location_type: string
  quantity: number
}

export interface Pila {
  typeId: number
  nome: string
  quantita: number
}

export interface Deposito {
  id: number
  nome: string
  rocce: Pila[]
  materiali: Pila[]
}

/** Rocce e materiali di raffinazione nel tuo hangar, luogo per luogo. null se manca il permesso del magazzino. */
export async function caricaDepositi(characterId: number): Promise<{ depositi: Deposito[]; dati: DatiMinerale } | null> {
  if (!haPermesso(PERMESSO_ASSET)) return null
  const [asset, dati] = await Promise.all([esiGetTutte<AssetEsi>(`/characters/${characterId}/assets`, true), caricaMinerale()])
  const rocce = new Map(dati.rocce.map((r) => [r.id, r]))
  const materiali = new Set(dati.rocce.flatMap((r) => r.materiali.map((m) => m.id)))
  const perId = new Map(asset.map((a) => [a.item_id, a]))
  const radice = (a: AssetEsi) => {
    let x = a
    for (let i = 0; i < 10 && x.location_type === 'item' && perId.has(x.location_id); i++) x = perId.get(x.location_id)!
    return x.location_id
  }

  const perLuogo = new Map<number, Map<number, number>>()
  for (const a of asset) {
    if (!rocce.has(a.type_id) && !materiali.has(a.type_id)) continue
    const l = radice(a)
    const m = perLuogo.get(l) ?? new Map<number, number>()
    m.set(a.type_id, (m.get(a.type_id) ?? 0) + a.quantity)
    perLuogo.set(l, m)
  }
  const luoghi = [...perLuogo.keys()]
  const nomi = await Promise.all(luoghi.map(nomeLuogo))
  const depositi = luoghi.map((id, i) => {
    const pile = [...perLuogo.get(id)!.entries()].map(([typeId, quantita]) => ({
      typeId,
      quantita,
      nome: rocce.get(typeId)?.nome ?? dati.nomi[typeId] ?? String(typeId),
    }))
    return {
      id,
      nome: nomi[i],
      rocce: pile.filter((p) => rocce.has(p.typeId)).sort((a, b) => b.quantita - a.quantita),
      materiali: pile.filter((p) => !rocce.has(p.typeId)).sort((a, b) => b.quantita - a.quantita),
    }
  })
  return { depositi, dati }
}

export interface RigaRoccia {
  pila: Pila
  roccia: Roccia
  confronto: Confronto
  grezzo: number | null // ISK vendendo la roccia
  raffinato: number | null // ISK vendendo i materiali (tassa di raffinazione tolta)
}

export interface Analisi {
  rocce: RigaRoccia[]
  // Materiali: quelli in hangar più quelli che otterresti raffinando tutte le rocce
  materiali: { id: number; nome: string; hangar: number; daRaffinare: number; valore: number | null }[]
  totaleGrezzo: number // rocce vendute grezze + materiali venduti
  totaleMigliore: number // ogni roccia nel modo migliore + materiali venduti
}

/** Grezzo o raffinato per ogni roccia, e i materiali che avresti in tutto. */
export function analizza(dep: Deposito, dati: DatiMinerale, skill: Skill | null, prezzi: Map<number, number>, base: number, tassa: number): Analisi {
  const perId = new Map(dati.rocce.map((r) => [r.id, r]))
  const daRaffinare = new Map<number, number>()
  const rocce: RigaRoccia[] = dep.rocce.map((p) => {
    const r = perId.get(p.typeId)!
    const c = confronta([r], skill, prezzi, tassa, base)[0]
    // Si raffina a porzioni intere: gli avanzi restano rocce
    const porzioni = Math.floor(p.quantita / r.porzione)
    const q = resa(skill, r, base)
    for (const m of r.materiali) daRaffinare.set(m.id, (daRaffinare.get(m.id) ?? 0) + Math.floor(porzioni * m.q * q * (1 - tassa)))
    const m3 = p.quantita * r.volume
    return {
      pila: p,
      roccia: r,
      confronto: c,
      grezzo: c.grezzoM3 !== null ? c.grezzoM3 * m3 : null,
      raffinato: c.raffinatoM3 !== null ? c.raffinatoM3 * m3 : null,
    }
  })
  const ids = [...new Set([...dep.materiali.map((m) => m.typeId), ...daRaffinare.keys()])]
  const materiali = ids
    .map((id) => {
      const hangar = dep.materiali.find((m) => m.typeId === id)?.quantita ?? 0
      const dr = daRaffinare.get(id) ?? 0
      const p = prezzi.get(id)
      return { id, nome: dati.nomi[id] ?? String(id), hangar, daRaffinare: dr, valore: p ? p * (hangar + dr) : null }
    })
    .filter((m) => m.hangar + m.daRaffinare > 0)
    .sort((a, b) => (b.valore ?? 0) - (a.valore ?? 0))
  const valoreHangar = dep.materiali.reduce((s, m) => s + (prezzi.get(m.typeId) ?? 0) * m.quantita, 0)
  return {
    rocce,
    materiali,
    totaleGrezzo: valoreHangar + rocce.reduce((s, r) => s + (r.grezzo ?? 0), 0),
    totaleMigliore: valoreHangar + rocce.reduce((s, r) => s + Math.max(r.grezzo ?? 0, r.raffinato ?? 0), 0),
  }
}

// ---------- in cosa usarli ----------

export interface UsoMateriale {
  id: number
  ricette: number // quante ricette lo usano
  esempi: string[] // prodotti T1 di cui è l'ingrediente principale
}

/** Per ogni materiale: in quante ricette di CCP entra, e i prodotti T1 di cui è la parte più grande. */
export async function usiDeiMateriali(ids: number[]): Promise<Map<number, UsoMateriale>> {
  const d = await caricaRicette()
  const usi = new Map<number, UsoMateriale>()
  for (const id of ids) {
    const conQ = d.ricette
      .map((r) => {
        const q = r.materiali.find((m) => m.id === id)?.q ?? 0
        return { r, q, quota: q / r.materiali.reduce((s, m) => s + m.q, 0) }
      })
      .filter((x) => x.q > 0)
    const esempi = conQ
      .filter((x) => x.r.tech === 1)
      .sort((a, b) => b.quota - a.quota || b.q - a.q)
      .slice(0, 3)
      .map((x) => d.nomi[x.r.prodotto] ?? String(x.r.prodotto))
    usi.set(id, { id, ricette: conQ.length, esempi })
  }
  return usi
}

export interface Costruzione {
  calcolo: Calcolo
  run: number
  usati: { id: number; quantita: number }[] // dei tuoi materiali
  daComprare: { id: number; quantita: number }[]
  quota: number // parte del costo dei materiali coperta da quello che hai
  vendutiAlGiorno: number
}

export interface ParametriCostruzione {
  hub: Hub
  sistema: number // dove costruisci
  me: number
  te: number
  alpha: boolean
  modoVendita: ModoVendita
  tasse: Tasse
  skill: Skill | null
  miei: MieiBlueprint | null
}

const QUOTA_MINIMA = 0.5 // almeno metà del costo dei materiali deve venire da quello che hai
const RUN_MASSIMI = 100
const DA_VERIFICARE = 30
const GIORNI_DI_VENDITA = 14 // non propongo più pezzi di quanti ne vendi in due settimane

/**
 * Oggetti T1 che si costruiscono soprattutto con i tuoi materiali e rendono più che venderli.
 * Il costo conta i tuoi materiali al prezzo di mercato: il guadagno è quanto ottieni in più rispetto a venderli.
 */
export async function cosaCostruire(
  scorta: Map<number, number>,
  par: ParametriCostruzione,
  avanza: (testo: string) => void,
): Promise<{ proposte: Costruzione[]; nomi: Record<number, string> }> {
  const d = await caricaRicette()
  const [adjusted, indici] = await Promise.all([prezziDiRiferimento(), indiciDiCosto(par.sistema)])
  const ricette = d.ricette.filter((r) => r.tech === 1 && !r.invenzione && r.materiali.some((m) => (scorta.get(m.id) ?? 0) > 0))
  avanza('prezzi')
  const prezzi = await prezziPerRicette(par.hub, ricette)
  const prezzo = (id: number) => Number(prezzi[id]?.sell.percentile) || Number(prezzi[id]?.sell.min) || 0

  const calcolaRun = (r: (typeof ricette)[number], run: number) =>
    calcola(
      r,
      { run, me: par.me, te: par.te, decryptor: 'auto', alpha: par.alpha, indici, modoVendita: par.modoVendita, tasse: par.tasse, skill: par.skill, miei: par.miei },
      prezzi,
      adjusted,
    )
  const conScorta = (c: Calcolo) => ({
    usati: c.materiali.filter((m) => (scorta.get(m.id) ?? 0) > 0).map((m) => ({ id: m.id, quantita: Math.min(m.quantita, scorta.get(m.id)!) })),
    daComprare: c.materiali
      .map((m) => ({ id: m.id, quantita: m.quantita - Math.min(m.quantita, scorta.get(m.id) ?? 0) }))
      .filter((m) => m.quantita > 0),
  })

  const candidati: Costruzione[] = []
  for (const r of ricette) {
    const me = par.miei?.get(r.blueprint)?.me ?? par.me
    const costoRun = r.materiali.reduce((s, m) => s + quantitaMateriale(m.q, 1, me) * prezzo(m.id), 0)
    const coperto = r.materiali.reduce((s, m) => s + ((scorta.get(m.id) ?? 0) > 0 ? quantitaMateriale(m.q, 1, me) * prezzo(m.id) : 0), 0)
    if (!(costoRun > 0) || coperto / costoRun < QUOTA_MINIMA) continue
    // Run che puoi fare con i tuoi materiali (quelli che non hai li compri)
    const possibili = Math.min(
      ...r.materiali.filter((m) => (scorta.get(m.id) ?? 0) > 0).map((m) => Math.floor((scorta.get(m.id) ?? 0) / quantitaMateriale(m.q, 1, me))),
    )
    const run = Math.max(1, Math.min(RUN_MASSIMI, possibili))
    const c = calcolaRun(r, run)
    // Dati di CCP mancanti o vendita subito senza compratori per tutti: il profitto sarebbe sbagliato
    if (c.prezziMancanti || !c.datiCompleti || !c.eseguibile || c.profitto <= 0 || c.margine < INDUSTRIA.margineMinimo / 2) continue
    if (Number(prezzi[r.prodotto]?.sell.orderCount ?? 0) < RICERCA.ordiniMinimiPerLato) continue
    candidati.push({ calcolo: c, run, ...conScorta(c), quota: coperto / costoRun, vendutiAlGiorno: 0 })
  }
  candidati.sort((a, b) => b.calcolo.profitto - a.calcolo.profitto)

  // Solo prodotti che si vendono davvero: storico della regione
  avanza('vendite')
  const proposte: Costruzione[] = []
  await inParallelo(candidati.slice(0, DA_VERIFICARE), 6, async (k) => {
    try {
      const storia = await esiGet<{ date: string; volume: number }[]>(`/markets/${par.hub.regione}/history?type_id=${k.calcolo.ricetta.prodotto}`)
      const da = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)
      const venduti = storia.filter((g) => g.date >= da).reduce((s, g) => s + g.volume, 0) / 30
      if (venduti < INDUSTRIA.vendutiMinimi) return
      // Quanti run il mercato assorbe davvero: se sono meno, rifaccio il conto
      const r = k.calcolo.ricetta
      const runVendibili = Math.floor((venduti * INDUSTRIA.quotaMercato * GIORNI_DI_VENDITA) / r.quantita)
      if (runVendibili < 1) return
      if (runVendibili >= k.run) return void proposte.push({ ...k, vendutiAlGiorno: venduti })
      const c = calcolaRun(r, runVendibili)
      if (c.profitto > 0) proposte.push({ ...k, calcolo: c, run: runVendibili, ...conScorta(c), vendutiAlGiorno: venduti })
    } catch {
      /* senza storico non lo propongo */
    }
  })
  proposte.sort((a, b) => b.calcolo.profitto - a.calcolo.profitto)
  return { proposte: proposte.slice(0, 8), nomi: d.nomi }
}
