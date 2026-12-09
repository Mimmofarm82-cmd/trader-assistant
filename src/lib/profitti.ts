// Profitto vero, dalle transazioni e dal registro del portafoglio.
// CCP conserva solo gli ultimi ~30 giorni: il programma le salva in questo browser,
// così lo storico cresce a ogni visita. localStorage tiene le ultime 10.000 voci (lettura veloce);
// tutte, senza limite, restano nell'archivio IndexedDB del personaggio (storicoEsteso.ts).
import { STORICO } from '../config'
import { marginiVendite } from './contabilita'
import { leggiSessione } from './eveAuth'
import { esiGet, esiPagina, esiPost } from './esi'
import {
  COPERTURA_VUOTA,
  coperturaValida,
  perIdDecrescente,
  registraLettura,
  tutteLePagine,
  buchi,
  unisciPerId,
  type CoperturaStorico,
  type Intervallo,
} from './letturaStorico'
import { t } from './lingua'
import { costruisciLotti, type OrigineDichiarata } from './lotti'
import { leggiOrigini } from './origini'
import { segnaLettura } from './revisione'
import { profittoPeriodo } from './riassuntoProfitto'
import { segnalaScrittura } from './spazio'
import { archivia, FINESTRA } from './storicoEsteso'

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
  costoMedio: number | null // ISK per pezzo: costo FIFO medio dei pezzi venduti con un acquisto documentato
  profitto: number | null // incasso − costo FIFO dei pezzi venduti con costo (prima delle tasse)
  senzaCostoPz: number // pezzi venduti senza un acquisto documentato prima della vendita: non contati
}

export interface Riepilogo {
  righe: RigaProfitto[]
  incasso: number
  spesa: number
  profittoLordo: number
  tasse: number // sales tax
  commissioni: number // broker fee
  profittoNetto: number
  pezziSenzaCosto: number // pezzi venduti senza costo documentato: il loro incasso non è profitto di trading
  ricavoSenzaCosto: Record<OrigineDichiarata, number> // incasso − tasse di quei pezzi, per origine dichiarata
  tassaDaVerificare: number // vendite la cui tassa non è stata trovata nel registro
  daQuando: string | null // data della transazione più vecchia salvata
  // Il periodo non è stato letto tutto da CCP (registro o transazioni): tasse o vendite possono mancare
  incompleto: { ultimaLettura: boolean; buchiRegistro: Intervallo[]; buchiTransazioni: Intervallo[] }
}

const CHIAVE_T = 'ta.transazioni'
const CHIAVE_R = 'ta.registro'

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

/** Unisce le voci nuove a quelle salvate: in localStorage resta la finestra, il risultato è tutto. */
function unisci<T>(chiave: string, nuove: T[], id: (x: T) => number, data: (x: T) => string): T[] {
  const elenco = unisciPerId(leggi<T>(chiave), nuove, id, data)
  try {
    localStorage.setItem(chiave, JSON.stringify(elenco.slice(0, FINESTRA)))
  } catch (e) {
    segnalaScrittura(chiave, e) // memoria piena o non disponibile: usiamo comunque i dati di questa visita
  }
  return elenco
}

// L'ultimo storico completo letto in questa visita (archivio compreso), per i conti sincroni
let inMemoria: { id: number; transazioni: Transazione[]; registro: VoceRegistro[] } | null = null

/**
 * Lo storico completo già letto in questa visita per il personaggio, oppure quello salvato in
 * localStorage (le ultime 10.000 voci) se non è ancora stato letto. Così Inizio, Profitti e Piano di
 * crescita fanno i conti sugli stessi dati.
 */
export function storicoPerConti(characterId: number): { transazioni: Transazione[]; registro: VoceRegistro[] } {
  if (inMemoria?.id === characterId) return inMemoria
  return { transazioni: transazioniSalvate(), registro: registroSalvato() }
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
  // Se nel frattempo è cambiato il personaggio, niente finisce nello storico dell'altro
  const proteggi = () => {
    signal?.throwIfAborted()
    if (leggiSessione()?.characterId !== characterId) throw new DOMException('Personaggio cambiato', 'AbortError')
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
  const finestraT = unisci(CHIAVE_T, t.voci, (x) => x.transaction_id, (x) => x.date)
  const finestraR = unisci(CHIAVE_R, r.voci, (x) => x.id, (x) => x.date)
  // Archivio completo del personaggio: aggiunge le voci nuove e restituisce anche quelle oltre la finestra
  const [tutteT, tutteR] = await Promise.all([
    archivia('transazioni', characterId, finestraT).catch(() => null),
    archivia('registro', characterId, finestraR).catch(() => null),
  ])
  proteggi()
  const letto = {
    transazioni: tutteT ?? finestraT,
    registro: tutteR ?? finestraR,
    copertura,
    completo,
  }
  inMemoria = { id: characterId, transazioni: letto.transazioni, registro: letto.registro }
  // Dopo il salvataggio: chi combina i dati (il capitale) si ricalcola con lo storico nuovo
  segnaLettura('storico', Date.now(), t.completa && r.completa)
  return letto
}

export async function calcolaProfitti(characterId: number, giorni: number | null): Promise<Riepilogo> {
  const { transazioni, registro, copertura, completo } = await aggiornaStorico(characterId)

  const limite = giorni === null ? '' : new Date(Date.now() - giorni * 86_400_000).toISOString()

  // Registro cronologico FIFO su TUTTO lo storico salvato: ogni vendita consuma i pezzi comprati prima
  // di lei, quindi un acquisto di oggi non cambia il profitto di una vendita di ieri. Stesso conto di Inizio.
  const contabilita = costruisciLotti(transazioni, registro, leggiOrigini(), copertura.registro)
  const periodo = profittoPeriodo(transazioni, registro, limite, contabilita)
  const margini = marginiVendite(contabilita)

  const perOggetto = new Map<number, RigaProfitto & { coperti: number; costo: number; incassoCoperto: number }>()
  const riga = (typeId: number) => {
    let r = perOggetto.get(typeId)
    if (!r) {
      r = { typeId, nome: '', compratiPz: 0, vendutiPz: 0, spesa: 0, incasso: 0, costoMedio: null, profitto: null, senzaCostoPz: 0, coperti: 0, costo: 0, incassoCoperto: 0 }
      perOggetto.set(typeId, r)
    }
    return r
  }
  for (const x of transazioni.filter((x) => x.is_buy && x.date >= limite)) {
    const r = riga(x.type_id)
    r.compratiPz += x.quantity
    r.spesa += x.quantity * x.unit_price
  }
  for (const m of margini.values()) {
    if (m.data < limite) continue
    const r = riga(m.typeId)
    r.vendutiPz += m.quantita
    r.incasso += m.incassoCoperto + m.incassoSenzaCosto
    r.coperti += m.coperti
    r.costo += m.costo
    r.incassoCoperto += m.incassoCoperto
    r.senzaCostoPz += m.quantita - m.coperti
  }
  for (const r of perOggetto.values()) {
    r.costoMedio = r.coperti > 0 ? r.costo / r.coperti : null
    r.profitto = r.coperti > 0 ? r.incassoCoperto - r.costo : null
  }

  const righe: RigaProfitto[] = [...perOggetto.values()]
    .map(({ coperti: _c, costo: _k, incassoCoperto: _i, ...r }) => r)
    .sort((a, b) => (b.profitto ?? -Infinity) - (a.profitto ?? -Infinity))
  if (righe.length) {
    const nomi = new Map<number, string>()
    const ids = righe.map((r) => r.typeId)
    for (let i = 0; i < ids.length; i += 900) {
      const n = await esiPost<{ id: number; name: string }[]>('/universe/names', ids.slice(i, i + 900))
      n.forEach((x) => nomi.set(x.id, x.name))
    }
    righe.forEach((r) => (r.nome = nomi.get(r.typeId) ?? t('Oggetto {id}', { id: r.typeId })))
  }

  return {
    righe,
    incasso: righe.reduce((s, r) => s + r.incasso, 0),
    spesa: righe.reduce((s, r) => s + r.spesa, 0),
    profittoLordo: periodo.lordo,
    tasse: periodo.tasse,
    commissioni: periodo.commissioni,
    profittoNetto: periodo.netto,
    pezziSenzaCosto: periodo.pezziSenzaCosto,
    ricavoSenzaCosto: periodo.ricavoSenzaCosto,
    tassaDaVerificare: periodo.tassaDaVerificare,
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
