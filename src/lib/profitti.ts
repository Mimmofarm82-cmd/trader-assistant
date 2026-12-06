// Profitto vero, dalle transazioni e dal registro del portafoglio.
// CCP conserva solo gli ultimi ~30 giorni: il programma le salva in questo browser,
// così lo storico cresce a ogni visita.
import { esiGet, esiPost } from './esi'
import { t } from './lingua'
import { segnalaScrittura } from './spazio'

export interface Transazione {
  transaction_id: number
  date: string
  type_id: number
  quantity: number
  unit_price: number
  is_buy: boolean
  location_id?: number
}

export interface VoceRegistro {
  id: number
  date: string
  ref_type: string
  amount?: number
  balance?: number // saldo del portafoglio dopo questa voce
  context_id?: number // a cosa si riferisce (per le tasse: la transazione)
  context_id_type?: string
}

export interface RigaProfitto {
  typeId: number
  nome: string
  compratiPz: number
  vendutiPz: number
  spesa: number
  incasso: number
  costoMedio: number | null // ISK per pezzo, da tutti gli acquisti salvati
  profitto: number | null // incasso − costo medio dei pezzi venduti
}

export interface Riepilogo {
  righe: RigaProfitto[]
  incasso: number
  spesa: number
  profittoLordo: number
  tasse: number // sales tax
  commissioni: number // broker fee
  profittoNetto: number
  daQuando: string | null // data della transazione più vecchia salvata
}

const CHIAVE_T = 'ta.transazioni'
const CHIAVE_R = 'ta.registro'
const MASSIMO = 10_000

function leggi<T>(chiave: string): T[] {
  try {
    const v = JSON.parse(localStorage.getItem(chiave) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

/** Le transazioni salvate in questo browser, senza chiedere niente a CCP. */
export const transazioniSalvate = () => leggi<Transazione>(CHIAVE_T)

function unisci<T>(chiave: string, nuove: T[], id: (x: T) => number, data: (x: T) => string): T[] {
  const tutte = new Map<number, T>()
  leggi<T>(chiave).forEach((x) => tutte.set(id(x), x))
  nuove.forEach((x) => tutte.set(id(x), x))
  const elenco = [...tutte.values()].sort((a, b) => data(b).localeCompare(data(a))).slice(0, MASSIMO)
  try {
    localStorage.setItem(chiave, JSON.stringify(elenco))
  } catch (e) {
    segnalaScrittura(chiave, e) // memoria piena o non disponibile: usiamo comunque i dati di questa visita
  }
  return elenco
}

/** Scarica da CCP le transazioni e il registro, li unisce a quelli salvati e li restituisce. */
export async function aggiornaStorico(characterId: number) {
  const [t, r] = await Promise.all([
    esiGet<Transazione[]>(`/characters/${characterId}/wallet/transactions`, true),
    esiGet<VoceRegistro[]>(`/characters/${characterId}/wallet/journal`, true),
  ])
  return {
    transazioni: unisci(CHIAVE_T, t, (x) => x.transaction_id, (x) => x.date),
    registro: unisci(CHIAVE_R, r, (x) => x.id, (x) => x.date),
  }
}

/** Costo medio d'acquisto per oggetto, da tutti gli acquisti salvati. */
export function costiMedi(transazioni: Transazione[]): Map<number, number> {
  const acquisti = new Map<number, { pz: number; spesa: number }>()
  for (const x of transazioni.filter((x) => x.is_buy)) {
    const a = acquisti.get(x.type_id) ?? { pz: 0, spesa: 0 }
    a.pz += x.quantity
    a.spesa += x.quantity * x.unit_price
    acquisti.set(x.type_id, a)
  }
  const costi = new Map<number, number>()
  acquisti.forEach((a, id) => a.pz > 0 && costi.set(id, a.spesa / a.pz))
  return costi
}

export async function calcolaProfitti(characterId: number, giorni: number | null): Promise<Riepilogo> {
  const { transazioni, registro } = await aggiornaStorico(characterId)

  const limite = giorni === null ? '' : new Date(Date.now() - giorni * 86_400_000).toISOString()

  // Costo medio da TUTTI gli acquisti salvati, così le vendite di oggi trovano il loro costo.
  const costi = costiMedi(transazioni)

  const perOggetto = new Map<number, RigaProfitto>()
  for (const x of transazioni.filter((x) => x.date >= limite)) {
    const r =
      perOggetto.get(x.type_id) ??
      ({ typeId: x.type_id, nome: '', compratiPz: 0, vendutiPz: 0, spesa: 0, incasso: 0, costoMedio: null, profitto: null } as RigaProfitto)
    if (x.is_buy) {
      r.compratiPz += x.quantity
      r.spesa += x.quantity * x.unit_price
    } else {
      r.vendutiPz += x.quantity
      r.incasso += x.quantity * x.unit_price
    }
    perOggetto.set(x.type_id, r)
  }

  for (const r of perOggetto.values()) {
    r.costoMedio = costi.get(r.typeId) ?? null
    r.profitto = r.vendutiPz > 0 && r.costoMedio !== null ? r.incasso - r.vendutiPz * r.costoMedio : null
  }

  const righe = [...perOggetto.values()].sort((a, b) => (b.profitto ?? -Infinity) - (a.profitto ?? -Infinity))
  if (righe.length) {
    const nomi = new Map<number, string>()
    const ids = righe.map((r) => r.typeId)
    for (let i = 0; i < ids.length; i += 900) {
      const n = await esiPost<{ id: number; name: string }[]>('/universe/names', ids.slice(i, i + 900))
      n.forEach((x) => nomi.set(x.id, x.name))
    }
    righe.forEach((r) => (r.nome = nomi.get(r.typeId) ?? t('Oggetto {id}', { id: r.typeId })))
  }

  const nelPeriodo = registro.filter((v) => v.date >= limite)
  const somma = (tipo: string) =>
    -nelPeriodo.filter((v) => v.ref_type === tipo).reduce((s, v) => s + (v.amount ?? 0), 0)
  const tasse = somma('transaction_tax')
  const commissioni = somma('brokers_fee')
  const profittoLordo = righe.reduce((s, r) => s + (r.profitto ?? 0), 0)

  return {
    righe,
    incasso: righe.reduce((s, r) => s + r.incasso, 0),
    spesa: righe.reduce((s, r) => s + r.spesa, 0),
    profittoLordo,
    tasse,
    commissioni,
    profittoNetto: profittoLordo - tasse - commissioni,
    daQuando: transazioni.length ? transazioni[transazioni.length - 1].date : null,
  }
}
