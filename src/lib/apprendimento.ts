// Imparare dai riempimenti. A ogni controllo degli ordini salvo un'osservazione per ordine
// (identificata dal suo order_id, quindi niente doppioni): quando l'ho visto, quanti pezzi
// mancavano, quante modifiche, e come è finito (completato, annullato, scaduto o «in attesa
// di conferma» finché lo storico di CCP non lo dice). Contano anche gli ordini ancora aperti
// e quelli annullati: imparare solo dai successi renderebbe le stime troppo ottimiste.
//
// Metodo (documentato e verificabile, valori in APPRENDIMENTO di config.ts):
// quota osservata = pezzi riempiti / (giorni di esposizione × scambi al giorno del tuo lato nella regione)
// quota usata = peso × osservata + (1 − peso) × ipotesi dello scenario, peso = giorni / (giorni + giorniFiducia)
// fattore = quota usata / ipotesi, limitato fra fattoreMinimo e fattoreMassimo.
// Si applica alle stime FUTURE solo con affidabilità media o alta. Le previsioni salvate non si riscrivono.
// Funzioni pure: niente rete né localStorage.
import type { APPRENDIMENTO } from '../config.ts'

export type ParametriApprendimento = typeof APPRENDIMENTO

export type StatoOsservazione = 'aperto' | 'in-attesa' | 'completato' | 'annullato' | 'scaduto'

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
  date: string
  type_id: number
  location_id?: number
  is_buy: boolean
}

const GIORNO = 86_400_000

/** Aggiorna le osservazioni con gli ordini appena letti e lo storico degli ordini chiusi. */
export function registraOsservazioni(
  prima: Record<string, Osservazione>,
  ordini: OrdineVisto[],
  chiusi: ChiusoEsi[] | null, // null = storico non letto adesso
  transazioni: TransazioneVista[],
  adesso: number,
  a: ParametriApprendimento,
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
  for (const [k, v] of Object.entries(prima)) {
    if (visti.has(v.id)) continue
    const x = { ...v }
    if (x.stato === 'aperto') {
      x.stato = 'in-attesa'
      x.sparito = adesso
    }
    if (x.stato === 'in-attesa') {
      const c = storico.get(x.id)
      if (c) {
        // Annullato o scaduto: i pezzi rimasti sono quelli dello storico, non inventati
        x.stato = c.state === 'cancelled' ? 'annullato' : 'scaduto'
        x.rimanenti = c.volume_remain
        x.fine = Math.min(x.sparito ?? adesso, adesso)
      } else if (chiusi !== null && adesso - (x.sparito ?? adesso) >= a.attesaStoricoMs) {
        // Non è nello storico dopo l'attesa: si è riempito tutto. Fine = ultima compravendita compatibile.
        x.stato = 'completato'
        x.rimanenti = 0
        const ultima = transazioni
          .filter((t) => t.type_id === x.typeId && t.is_buy === x.acquisto && (t.location_id === undefined || t.location_id === x.luogoId))
          .map((t) => Date.parse(t.date))
          .filter((d) => d >= x.inizio && d <= (x.sparito ?? adesso))
        x.fine = ultima.length ? Math.max(...ultima) : (x.sparito ?? adesso)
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
  ordini: number // osservazioni usate (aperte e chiuse, niente «in attesa»)
  chiusi: number
  annullati: number // annullati o scaduti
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

/**
 * Una calibrazione per oggetto e stazione, unendo acquisti e vendite. `quotaIpotesi` è la parte
 * degli scambi del lato che lo scenario di riferimento assegna a te (quotaStazione × quotaPersonale).
 */
export function calibra(osservazioni: Osservazione[], quotaIpotesi: number, adesso: number, a: ParametriApprendimento): Calibrazione[] {
  const gruppi = new Map<string, Osservazione[]>()
  for (const o of osservazioni) {
    if (o.stato === 'in-attesa') continue // non so ancora com'è finito: non lo uso
    const k = `${o.typeId}:${o.luogoId}`
    gruppi.set(k, [...(gruppi.get(k) ?? []), o])
  }
  return [...gruppi.values()].map((lista) => {
    let giorni = 0
    let pezzi = 0
    let atteso = 0 // giorni × scambi al giorno del lato: il «mercato» che hai avuto davanti
    for (const o of lista) {
      const fine = o.fine ?? (o.stato === 'aperto' ? adesso : o.ultimaVista)
      const g = Math.min(a.giorniMassimiPerOrdine, Math.max(0, fine - o.inizio) / GIORNO)
      giorni += g
      pezzi += Math.max(0, o.totali - o.rimanenti)
      if (o.scambiGiorno !== null && o.scambiGiorno > 0) atteso += g * o.scambiGiorno
    }
    const quotaOsservata = atteso > 0 ? pezzi / atteso : null
    const peso = quotaOsservata === null ? 0 : giorni / (giorni + a.giorniFiducia)
    const quotaUsata = peso * (quotaOsservata ?? 0) + (1 - peso) * quotaIpotesi
    const fattore = Math.min(a.fattoreMassimo, Math.max(a.fattoreMinimo, quotaIpotesi > 0 ? quotaUsata / quotaIpotesi : 1))
    const ordini = lista.length
    return {
      typeId: lista[0].typeId,
      luogoId: lista[0].luogoId,
      ordini,
      chiusi: lista.filter((o) => o.stato !== 'aperto').length,
      annullati: lista.filter((o) => o.stato === 'annullato' || o.stato === 'scaduto').length,
      giorni,
      pezzi,
      ritmo: giorni > 0 ? pezzi / giorni : 0,
      quotaOsservata,
      quotaIpotesi,
      quotaUsata,
      fattore,
      affidabilita: affidabilita(ordini, giorni, a),
      ultima: Math.max(...lista.map((o) => o.ultimaVista)),
    }
  })
}

/** Il fattore da usare per un oggetto in una stazione: 1 (ipotesi) se i dati non sono ancora abbastanza. */
export function fattoreCalibrato(c: Calibrazione | undefined): number {
  return c && c.affidabilita !== 'bassa' ? c.fattore : 1
}
