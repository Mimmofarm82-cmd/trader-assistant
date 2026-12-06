// Ordini fermi: ricorda quando ogni ordine si è mosso l'ultima volta (pezzi o prezzo),
// così il programma sa da quanto tempo un ordine non compra o non vende niente.
import { VELOCITA } from '../config'
import { formattaIsk, formattaNumero } from './esi'
import { t } from './lingua'
import type { OrdineAnalizzato } from './mercato'
import { testoTempo } from './velocita'

interface Movimento {
  rimanenti: number
  prezzo: number
  dal: number // millisecondi epoch: ultima volta che è cambiato qualcosa
  avvisato?: boolean
}

const CHIAVE = 'ta.movimenti' // localStorage

function leggi(): Record<number, Movimento> {
  try {
    return JSON.parse(localStorage.getItem(CHIAVE) ?? '{}') as Record<number, Movimento>
  } catch {
    return {}
  }
}

/**
 * Aggiorna la memoria con gli ordini appena letti e dice da quanti millisecondi ognuno è fermo.
 * Restituisce anche gli ordini appena diventati fermi (per l'avviso, una volta sola).
 */
export function aggiornaMovimenti(ordini: OrdineAnalizzato[], adesso = Date.now()) {
  const vecchi = leggi()
  const nuovi: Record<number, Movimento> = {}
  const fermiDa = new Map<number, number>()
  const appenaFermi: OrdineAnalizzato[] = []
  for (const o of ordini) {
    const v = vecchi[o.id]
    const uguale = v && v.rimanenti === o.rimanenti && v.prezzo === o.prezzo
    // Un ordine mai visto: se non ha ancora comprato o venduto niente è fermo da quando l'hai messo
    // o modificato; se qualcosa ha fatto, non so quando, e conto da adesso.
    const inizio = !v && o.rimanenti === o.totali ? Math.min(adesso, o.ultimaModifica) : adesso
    const m: Movimento = uguale ? v : { rimanenti: o.rimanenti, prezzo: o.prezzo, dal: inizio }
    const fermo = adesso - m.dal
    fermiDa.set(o.id, fermo)
    if (fermo >= VELOCITA.oreFermo * 3_600_000 && !m.avvisato) {
      appenaFermi.push(o)
      m.avvisato = true
    }
    nuovi[o.id] = m
  }
  try {
    localStorage.setItem(CHIAVE, JSON.stringify(nuovi))
  } catch {
    /* memoria non disponibile */
  }
  return { fermiDa, appenaFermi }
}

export const eFermo = (ms: number | undefined) => ms !== undefined && ms >= VELOCITA.oreFermo * 3_600_000

/** Da quanto è fermo, in parole: «da 4 ore», «da 2 giorni». */
export function testoFermo(ms: number): string {
  const ore = ms / 3_600_000
  if (ore < 36) return Math.round(ore) === 1 ? t('da 1 ora') : t('da {n} ore', { n: Math.round(ore) })
  return t('da {n} giorni', { n: Math.round(ore / 24) })
}

/** Cosa fare con un ordine fermo, secondo il motivo più probabile. */
export function consiglioFermo(o: OrdineAnalizzato): string {
  if (o.stato === 'superato' && o.prezzoConsigliato !== null)
    return o.acquisto
      ? t('Qualcuno compra a un prezzo più alto: porta il tuo a {prezzo}.', { prezzo: formattaIsk(o.prezzoConsigliato) })
      : t('Qualcuno vende a un prezzo più basso: porta il tuo a {prezzo}.', { prezzo: formattaIsk(o.prezzoConsigliato) })
  if (o.davanti > 0)
    return t('Davanti a te ci sono {n} pezzi allo stesso prezzo, messi prima: cambia il prezzo di poco per passare primo.', {
      n: formattaNumero(o.davanti),
    })
  if (o.acquisto && o.davantiLontani > 0)
    return t('Compratori di altre stazioni con un raggio ampio ({n} pezzi) prendono la merce prima di te, anche se nella stazione sei primo. Alza il prezzo sopra il loro o valuta di comprare subito.', {
      n: formattaNumero(o.davantiLontani),
    })
  if (o.riempimentoGiorni !== null && o.riempimentoGiorni > 3)
    return t('Se ne scambiano pochi rispetto ai tuoi pezzi (ci vorrebbe {tempo}): riduci la quantità o scegli un oggetto più venduto in «Analisi del mercato».', {
      tempo: testoTempo(o.riempimentoGiorni),
    })
  return o.acquisto
    ? t('Sei primo nella stazione, ma la merce non arriva: forse la prendono compratori di stazioni vicine con un raggio ampio. Alza un po’ il prezzo o valuta di comprare subito.')
    : t('Sei il più economico, ma i compratori sono pochi: aspetta le ore in cui si vende di più o abbassa un po’ il prezzo.')
}
