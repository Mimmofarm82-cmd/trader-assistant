// Imparare dai riempimenti. A ogni controllo degli ordini salvo un'osservazione per ordine
// (identificata dal suo order_id, quindi niente doppioni): quando l'ho visto, quanti pezzi
// mancavano, quante modifiche, e come è finito (completato, annullato, scaduto o «in attesa
// di conferma» finché lo storico di CCP non lo dice). Contano anche gli ordini ancora aperti
// e quelli annullati: imparare solo dai successi renderebbe le stime troppo ottimiste.
// Un ordine sparito è «completato» solo se lo dimostrano lo storico di CCP (0 pezzi rimasti) o
// le transazioni (quantità e numero di ogni transazione, attribuite a un solo ordine). Altrimenti
// resta «probabilmente completato» o «non verificabile»: di quell'ordine conto solo quello che
// ho visto io mentre era aperto, mai i pezzi non dimostrati.
// Acquisti e vendite si calibrano separati: un oggetto può comprarsi in fretta e vendersi piano.
//
// Metodo (documentato e verificabile, valori in APPRENDIMENTO di config.ts):
// quota osservata = pezzi riempiti / (giorni di esposizione × scambi al giorno del tuo lato nella regione)
// quota usata = peso × osservata + (1 − peso) × ipotesi dello scenario, peso = giorni / (giorni + giorniFiducia)
// fattore = quota usata / ipotesi, limitato fra fattoreMinimo e fattoreMassimo.
// Si applica alle stime FUTURE solo con affidabilità media o alta. Le previsioni salvate non si riscrivono.
// Funzioni pure: niente rete né localStorage.
import type { APPRENDIMENTO } from '../config.ts'
import { buchi, type Intervallo } from './letturaStorico.ts'

export type ParametriApprendimento = typeof APPRENDIMENTO

export type StatoOsservazione =
  | 'aperto'
  | 'in-attesa'
  | 'completato' // confermato dallo storico di CCP o dalle transazioni
  | 'completato-ipotesi' // sparito e assente dallo storico: probabile, ma i pezzi non sono dimostrati
  | 'non-verificabile' // sparito da troppo tempo: lo storico di CCP non arriva fin lì
  | 'annullato'
  | 'scaduto'

/** Esiti incerti: dell'ordine uso solo quello che ho visto mentre era aperto. */
export const INCERTI: readonly StatoOsservazione[] = ['completato-ipotesi', 'non-verificabile']

export interface Osservazione {
  id: number
  typeId: number
  luogoId: number
  acquisto: boolean
  totali: number
  rimanenti: number
  prezzo: number
  inizio: number // ms: quando l'ordine è stato messo o modificato l'ultima volta prima di vederlo
  ultimaVista: number
  modifiche: number // cambi di prezzo visti
  scambiGiorno: number | null // scambi al giorno del suo lato nella regione, quando l'ho visto
  stato: StatoOsservazione
  sparito?: number // ms: quando non c'era più
  fine?: number // ms: quando si è chiuso (ultima vendita/acquisto o annullamento)
  conferma?: 'storico' | 'transazioni' // solo per «completato»: da dove viene la prova
  transazioni?: number[] // transazioni attribuite a questo ordine dopo l'ultima volta che l'ho visto
  pezziIgnoti?: true // dati salvati da una versione vecchia: i pezzi rimasti veri sono persi
}

export interface OrdineVisto {
  id: number
  typeId: number
  luogoId: number
  acquisto: boolean
  totali: number
  rimanenti: number
  prezzo: number
  ultimaModifica: number
  venditeGiorno: number | null
  quotaLato: number | null
}

export interface ChiusoEsi {
  order_id: number
  state: 'cancelled' | 'expired'
  volume_remain: number
}

export interface TransazioneVista {
  transaction_id?: number
  quantity?: number
  date: string
  type_id: number
  location_id?: number
  is_buy: boolean
}

const GIORNO = 86_400_000

/**
 * Dati salvati dalle versioni precedenti: un «completato» senza prova era solo dedotto e i pezzi
 * rimasti veri sono stati azzerati. Diventa «probabilmente completato» con i pezzi ignoti
 * (non entra nella calibrazione). Si può ripetere senza cambiare niente.
 */
export function migraOsservazione(o: Osservazione): Osservazione {
  if (o.stato === 'completato' && !o.conferma) return { ...o, stato: 'completato-ipotesi', pezziIgnoti: true }
  return o
}

const iso = (ms: number) => new Date(ms).toISOString()
const stessoMercato = (x: Osservazione, y: { typeId: number; acquisto: boolean; luogoId: number }) =>
  x.typeId === y.typeId && x.acquisto === y.acquisto && x.luogoId === y.luogoId

/**
 * Transazioni che spiegano i pezzi mancanti di un ordine sparito: stesso oggetto, lato e stazione,
 * dopo l'ultima volta che l'ho visto e prima che sparisse, con quantità e numero. Ognuna va a un
 * solo ordine: se un altro ordine osservato poteva riceverla, o il periodo non è stato letto per
 * intero, o i pezzi superano quelli mancanti, non attribuisco niente.
 */
function riconcilia(
  x: Osservazione,
  tutte: Osservazione[],
  transazioni: TransazioneVista[],
  usate: Set<number>,
  coperturaTransazioni: Intervallo[] | undefined,
  adesso: number,
): { pezzi: number; ids: number[]; ultima: number } | null {
  const da = x.ultimaVista
  const a = x.sparito ?? adesso
  if (!coperturaTransazioni || buchi(coperturaTransazioni, iso(da), iso(a)).length > 0) return null
  const scelte = transazioni.filter((t) => {
    const d = Date.parse(t.date)
    return (
      Number.isSafeInteger(t.transaction_id) && Number.isSafeInteger(t.quantity) && (t.quantity as number) > 0 &&
      t.type_id === x.typeId && t.is_buy === x.acquisto && t.location_id === x.luogoId &&
      d > da && d <= a && !usate.has(t.transaction_id as number)
    )
  })
  if (scelte.length === 0) return null
  for (const t of scelte) {
    const d = Date.parse(t.date)
    const altro = tutte.some(
      (y) => y.id !== x.id && stessoMercato(y, x) && y.inizio <= d && (y.stato === 'aperto' || (y.sparito ?? y.ultimaVista) >= d),
    )
    if (altro) return null // poteva essere di un altro ordine: resta l'incertezza
  }
  const pezzi = scelte.reduce((s, t) => s + (t.quantity as number), 0)
  if (pezzi > x.rimanenti) return null // più pezzi di quelli mancanti: c'era un altro ordine che non ho visto
  return { pezzi, ids: scelte.map((t) => t.transaction_id as number), ultima: Math.max(...scelte.map((t) => Date.parse(t.date))) }
}

/**
 * Aggiorna le osservazioni con gli ordini appena letti, lo storico degli ordini chiusi e le
 * transazioni salvate. `coperturaTransazioni` = periodi in cui le transazioni sono state lette per
 * intero: senza, le transazioni non possono dimostrare un riempimento.
 */
export function registraOsservazioni(
  prima: Record<string, Osservazione>,
  ordini: OrdineVisto[],
  chiusi: ChiusoEsi[] | null, // null = storico non letto adesso
  transazioni: TransazioneVista[],
  adesso: number,
  a: ParametriApprendimento,
  coperturaTransazioni?: Intervallo[],
): Record<string, Osservazione> {
  const dopo: Record<string, Osservazione> = {}
  const visti = new Set<number>()
  for (const o of ordini) {
    visti.add(o.id)
    const v = prima[o.id]
    const scambi = o.venditeGiorno !== null && o.quotaLato !== null ? o.venditeGiorno * o.quotaLato : null
    dopo[o.id] = v
      ? {
          ...v,
          rimanenti: o.rimanenti,
          prezzo: o.prezzo,
          modifiche: v.modifiche + (o.prezzo !== v.prezzo ? 1 : 0),
          ultimaVista: adesso,
          scambiGiorno: scambi ?? v.scambiGiorno,
          stato: 'aperto',
          sparito: undefined,
          fine: undefined,
        }
      : {
          id: o.id,
          typeId: o.typeId,
          luogoId: o.luogoId,
          acquisto: o.acquisto,
          totali: o.totali,
          rimanenti: o.rimanenti,
          prezzo: o.prezzo,
          inizio: Math.min(adesso, o.ultimaModifica || adesso),
          ultimaVista: adesso,
          modifiche: 0,
          scambiGiorno: scambi,
          stato: 'aperto',
        }
  }
  const storico = new Map((chiusi ?? []).map((c) => [c.order_id, c]))
  const tutte = [...Object.values(dopo), ...Object.values(prima).filter((v) => !visti.has(v.id))]
  const usate = new Set(tutte.flatMap((o) => o.transazioni ?? []))
  for (const [k, v] of Object.entries(prima)) {
    if (visti.has(v.id)) continue
    const x = migraOsservazione({ ...v })
    if (x.stato === 'aperto') {
      x.stato = 'in-attesa'
      x.sparito = adesso
    }
    const c = x.stato === 'in-attesa' ? storico.get(x.id) : undefined
    if (c) {
      // Lo storico di CCP dice i pezzi rimasti: 0 = riempito tutto, altrimenti annullato o scaduto
      x.rimanenti = c.volume_remain
      x.fine = Math.min(x.sparito ?? adesso, adesso)
      if (c.volume_remain === 0) {
        x.stato = 'completato'
        x.conferma = 'storico'
      } else x.stato = c.state === 'cancelled' ? 'annullato' : 'scaduto'
    } else if (x.stato === 'in-attesa' || (INCERTI.includes(x.stato) && !x.pezziIgnoti)) {
      // Le transazioni possono dimostrare i pezzi riempiti dopo l'ultima volta che l'ho visto
      const r = riconcilia(x, tutte, transazioni, usate, coperturaTransazioni, adesso)
      if (r) {
        r.ids.forEach((id) => usate.add(id))
        x.transazioni = [...(x.transazioni ?? []), ...r.ids]
        x.rimanenti -= r.pezzi
        x.ultimaVista = Math.max(x.ultimaVista, r.ultima) // fin qui so com'è andata
        if (x.rimanenti === 0) {
          x.stato = 'completato'
          x.conferma = 'transazioni'
          x.fine = r.ultima
        }
      }
      if (x.stato === 'in-attesa' && chiusi !== null && adesso - (x.sparito ?? adesso) >= a.attesaStoricoMs) {
        // Assente dallo storico dopo l'attesa: probabilmente riempito, ma senza prova dei pezzi.
        // Se l'ordine è più vecchio di quanto lo storico di CCP conserva, l'assenza non dice niente.
        x.stato = adesso - x.inizio < a.giorniStoricoOrdini * GIORNO ? 'completato-ipotesi' : 'non-verificabile'
        x.fine = x.sparito ?? adesso
      }
    }
    dopo[k] = x
  }
  // Le più vecchie escono quando sono troppe
  const elenco = Object.values(dopo).sort((a, b) => b.ultimaVista - a.ultimaVista).slice(0, a.massimoOsservazioni)
  return Object.fromEntries(elenco.map((o) => [String(o.id), o]))
}

export type Affidabilita = 'bassa' | 'media' | 'alta'

export interface Calibrazione {
  typeId: number
  luogoId: number
  acquisto: boolean // lato: acquisti e vendite hanno calibrazioni separate
  ordini: number // ordini con esito noto (aperti e chiusi; niente «in attesa» né esiti incerti)
  chiusi: number
  annullati: number // annullati o scaduti
  incerti: number // spariti senza prova: conto solo il tratto che ho visto
  giorni: number // giorni di esposizione
  pezzi: number // pezzi riempiti
  ritmo: number // pezzi riempiti al giorno di esposizione
  quotaOsservata: number | null
  quotaIpotesi: number
  quotaUsata: number
  fattore: number // da applicare alla quota personale dello scenario
  affidabilita: Affidabilita
  ultima: number // ms: osservazione più recente
}

export function affidabilita(ordini: number, giorni: number, a: ParametriApprendimento): Affidabilita {
  if (ordini >= a.alta.ordini && giorni >= a.alta.giorni) return 'alta'
  if (ordini >= a.media.ordini && giorni >= a.media.giorni) return 'media'
  return 'bassa'
}

export type Lato = 'acquisto' | 'vendita'
export const lato = (acquisto: boolean): Lato => (acquisto ? 'acquisto' : 'vendita')
/** Chiave di una calibrazione: oggetto, stazione e lato. */
export const chiaveCalibrazione = (typeId: number, luogoId: number, acquisto: boolean) =>
  `${typeId}:${luogoId}:${lato(acquisto)}`

/**
 * Una calibrazione per oggetto, stazione e lato (acquisti e vendite separati). `quotaIpotesi` è la
 * parte degli scambi del lato che lo scenario di riferimento assegna a te (quotaStazione × quotaPersonale).
 * Gli esiti incerti contano solo per il tratto visto davvero e non aumentano il numero di ordini
 * né i giorni che decidono l'affidabilità.
 */
export function calibra(osservazioni: Osservazione[], quotaIpotesi: number, adesso: number, a: ParametriApprendimento): Calibrazione[] {
  const gruppi = new Map<string, Osservazione[]>()
  for (const o of osservazioni.map(migraOsservazione)) {
    if (o.stato === 'in-attesa' || o.pezziIgnoti) continue // non so com'è finito né quanto ha riempito: non lo uso
    const k = chiaveCalibrazione(o.typeId, o.luogoId, o.acquisto)
    gruppi.set(k, [...(gruppi.get(k) ?? []), o])
  }
  return [...gruppi.values()].map((lista) => {
    let giorni = 0
    let giorniCerti = 0
    let pezzi = 0
    let atteso = 0 // giorni × scambi al giorno del lato: il «mercato» che hai avuto davanti
    for (const o of lista) {
      const incerto = INCERTI.includes(o.stato)
      const fine = incerto ? o.ultimaVista : (o.fine ?? (o.stato === 'aperto' ? adesso : o.ultimaVista))
      const g = Math.min(a.giorniMassimiPerOrdine, Math.max(0, fine - o.inizio) / GIORNO)
      giorni += g
      if (!incerto) giorniCerti += g
      pezzi += Math.max(0, o.totali - o.rimanenti)
      if (o.scambiGiorno !== null && o.scambiGiorno > 0) atteso += g * o.scambiGiorno
    }
    const quotaOsservata = atteso > 0 ? pezzi / atteso : null
    const peso = quotaOsservata === null ? 0 : giorni / (giorni + a.giorniFiducia)
    const quotaUsata = peso * (quotaOsservata ?? 0) + (1 - peso) * quotaIpotesi
    const fattore = Math.min(a.fattoreMassimo, Math.max(a.fattoreMinimo, quotaIpotesi > 0 ? quotaUsata / quotaIpotesi : 1))
    const incerti = lista.filter((o) => INCERTI.includes(o.stato)).length
    const ordini = lista.length - incerti
    return {
      typeId: lista[0].typeId,
      luogoId: lista[0].luogoId,
      acquisto: lista[0].acquisto,
      ordini,
      chiusi: lista.filter((o) => o.stato !== 'aperto' && !INCERTI.includes(o.stato)).length,
      annullati: lista.filter((o) => o.stato === 'annullato' || o.stato === 'scaduto').length,
      incerti,
      giorni,
      pezzi,
      ritmo: giorni > 0 ? pezzi / giorni : 0,
      quotaOsservata,
      quotaIpotesi,
      quotaUsata,
      fattore,
      affidabilita: affidabilita(ordini, giorniCerti, a),
      ultima: Math.max(...lista.map((o) => o.ultimaVista)),
    }
  })
}

/** Il fattore da usare per un lato di un oggetto in una stazione: 1 (ipotesi) se i dati non sono ancora abbastanza. */
export function fattoreCalibrato(c: Calibrazione | undefined): number {
  return c && c.affidabilita !== 'bassa' ? c.fattore : 1
}

/** I fattori dei due lati, ognuno con i suoi dati: niente prestiti da un lato all'altro. */
export function fattoriCalibrati(calibrazioni: Map<string, Calibrazione>, typeId: number, luogoId: number) {
  return {
    acquisto: fattoreCalibrato(calibrazioni.get(chiaveCalibrazione(typeId, luogoId, true))),
    vendita: fattoreCalibrato(calibrazioni.get(chiaveCalibrazione(typeId, luogoId, false))),
  }
}
