// Memoria delle osservazioni degli ordini (per personaggio, solo in questo browser) e
// calibrazioni per oggetto e stazione. I calcoli sono in apprendimento.ts.
import { APPRENDIMENTO, SCENARI_TRADING, SCENARIO_RIFERIMENTO } from '../config'
import { calibra, registraOsservazioni, type Calibrazione, type ChiusoEsi, type Osservazione } from './apprendimento'
import { esiGetTutte } from './esi'
import type { OrdineAnalizzato } from './mercato'
import { transazioniSalvate } from './profitti'
import { segnalaScrittura } from './spazio'

export const CHIAVE_OSSERVAZIONI = 'ta.osservazioni'

export function leggiOsservazioni(): Record<string, Osservazione> {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE_OSSERVAZIONI) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

/** Dopo ogni controllo degli ordini: aggiorna le osservazioni (legge lo storico solo se serve). */
export async function aggiornaOsservazioni(characterId: number, ordini: OrdineAnalizzato[]): Promise<void> {
  const prima = leggiOsservazioni()
  const presenti = new Set(ordini.map((o) => o.id))
  const serveStorico = Object.values(prima).some(
    (o) => (o.stato === 'aperto' && !presenti.has(o.id)) || o.stato === 'in-attesa',
  )
  let chiusi: ChiusoEsi[] | null = null
  if (serveStorico)
    chiusi = await esiGetTutte<ChiusoEsi>(`/characters/${characterId}/orders/history`, true).catch(() => null)
  const dopo = registraOsservazioni(
    prima,
    ordini.map((o) => ({
      id: o.id,
      typeId: o.typeId,
      luogoId: o.luogoId,
      acquisto: o.acquisto,
      totali: o.totali,
      rimanenti: o.rimanenti,
      prezzo: o.prezzo,
      ultimaModifica: o.ultimaModifica,
      venditeGiorno: o.venditeGiorno,
      quotaLato: o.quotaLato,
    })),
    chiusi,
    transazioniSalvate(),
    Date.now(),
    APPRENDIMENTO,
  )
  try {
    localStorage.setItem(CHIAVE_OSSERVAZIONI, JSON.stringify(dopo))
  } catch (e) {
    segnalaScrittura(CHIAVE_OSSERVAZIONI, e) // le osservazioni di oggi si perdono, le stime restano quelle di prima
  }
}

/** La parte degli scambi del lato che lo scenario di riferimento assegna a te. */
export const quotaIpotesi = () =>
  SCENARI_TRADING[SCENARIO_RIFERIMENTO].quotaStazione * SCENARI_TRADING[SCENARIO_RIFERIMENTO].quotaPersonale

/** Calibrazioni per «oggetto:stazione». */
export function leggiCalibrazioni(): Map<string, Calibrazione> {
  const c = calibra(Object.values(leggiOsservazioni()), quotaIpotesi(), Date.now(), APPRENDIMENTO)
  return new Map(c.map((x) => [`${x.typeId}:${x.luogoId}`, x]))
}
