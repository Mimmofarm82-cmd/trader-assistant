// Profitto vero, dalle transazioni e dal registro del portafoglio.
// CCP conserva solo gli ultimi ~30 giorni: il programma le salva in questo browser,
// così lo storico cresce a ogni visita.
import { STORICO } from '../config'
import { leggiSessione } from './eveAuth'
import { esiGet, esiPagina, esiPost } from './esi'
import {
  COPERTURA_VUOTA,
  coperturaValida,
  perIdDecrescente,
  registraLettura,
  tutteLePagine,
  buchi,
  type CoperturaStorico,
  type Intervallo,
} from './letturaStorico'
import { t } from './lingua'
import { segnaLettura } from './revisione'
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
  // Il periodo non è stato letto tutto da CCP (registro o transazioni): tasse o vendite possono mancare
  incompleto: { ultimaLettura: boolean; buchiRegistro: Intervallo[]; buchiTransazioni: Intervallo[] }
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
/** Il registro del portafoglio salvato (tasse, commissioni…), senza chiedere niente a CCP. */
export const registroSalvato = () => leggi<VoceRegistro>(CHIAVE_R)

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

const CHIAVE_C = 'ta.copertura'

/** I periodi in cui transazioni e registro sono stati letti per intero (salvati in questo browser). */
export function coperturaSalvata(): CoperturaStorico {
  try {
    return coperturaValida(JSON.parse(localStorage.getItem(CHIAVE_C) ?? 'null')) ?? COPERTURA_VUOTA
  } catch {
    return COPERTURA_VUOTA
  }
}

export interface StoricoLetto {
  transazioni: Transazione[]
  registro: VoceRegistro[]
  copertura: CoperturaStorico
  completo: { transazioni: boolean; registro: boolean } // quest'ultima lettura è arrivata tutta?
}

// Più pagine chiedono lo storico insieme: una lettura sola, riusata per un minuto
let inCorso: { id: number; quando: number; promessa: Promise<StoricoLetto> } | null = null

/** Scarica da CCP tutte le transazioni e tutto il registro, li unisce a quelli salvati e li restituisce. */
export function aggiornaStorico(characterId: number, forza = false, signal?: AbortSignal): Promise<StoricoLetto> {
  if(signal)return leggiStorico(characterId,signal)
  // «forza»: chi chiede esplicitamente di rileggere non riceve la lettura di un minuto fa
  if (!forza && inCorso && inCorso.id === characterId && Date.now() - inCorso.quando < 60_000) return inCorso.promessa
  const promessa = leggiStorico(characterId)
  inCorso = { id: characterId, quando: Date.now(), promessa }
  promessa.catch(() => {
    if (inCorso?.promessa === promessa) inCorso = null
  })
  return promessa
}

async function leggiStorico(characterId: number, signal?: AbortSignal): Promise<StoricoLetto> {
  const proteggi=()=>{
    signal?.throwIfAborted()
    if(signal&&leggiSessione()?.characterId!==characterId)throw new DOMException('Personaggio cambiato','AbortError')
  }
  proteggi()
  const base = `/characters/${characterId}/wallet`
  const [t, r] = await Promise.all([
    perIdDecrescente<Transazione>(
      (fromId) => esiGet<Transazione[]>(`${base}/transactions${fromId === undefined ? '' : `?from_id=${fromId}`}`, true, signal),
      (x) => x.transaction_id,
    ),
    tutteLePagine<VoceRegistro>((p) => esiPagina<VoceRegistro>(`${base}/journal`, p, true, signal), (x) => x.id),
  ])
  proteggi()
  const completo = { transazioni: t.completa, registro: r.completa }
  const copertura = registraLettura(coperturaSalvata(), new Date(), STORICO.giorniConservatiDaCcp, completo)
  try {
    localStorage.setItem(CHIAVE_C, JSON.stringify(copertura))
  } catch (e) {
    segnalaScrittura(CHIAVE_C, e)
  }
  const letto = {
    transazioni: unisci(CHIAVE_T, t.voci, (x) => x.transaction_id, (x) => x.date),
    registro: unisci(CHIAVE_R, r.voci, (x) => x.id, (x) => x.date),
    copertura,
    completo,
  }
  // Dopo il salvataggio: chi combina i dati (il capitale) si ricalcola con lo storico nuovo
  segnaLettura('storico', Date.now(), t.completa && r.completa)
  return letto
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
  const { transazioni, registro, copertura, completo } = await aggiornaStorico(characterId)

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
    0 - nelPeriodo.filter((v) => v.ref_type === tipo).reduce((s, v) => s + (v.amount ?? 0), 0) // 0 − 0 = 0, non «−0»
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
    incompleto: (() => {
      // Dal primo giorno del periodo (o dalla transazione più vecchia salvata) all'ultima lettura
      const a = copertura.ultimaLettura?.quando ?? new Date().toISOString()
      const da = limite || (transazioni.length ? transazioni[transazioni.length - 1].date : a)
      return {
        ultimaLettura: !completo.transazioni || !completo.registro,
        buchiRegistro: buchi(copertura.registro, da, a),
        buchiTransazioni: buchi(copertura.transazioni, da, a),
      }
    })(),
  }
}
