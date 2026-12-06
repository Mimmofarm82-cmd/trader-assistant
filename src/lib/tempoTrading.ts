// Trading secondo il tempo disponibile («Poco lavoro»). Gli ordini restano sul mercato anche
// quando sei offline: il tempo online non è la durata dell'ordine. Decide solo quante volte puoi
// sistemare i prezzi e quanti oggetti riesci a seguire. Funzioni pure, parametri espliciti.
import type { TEMPO_TRADING } from '../config.ts'

export type ParametriTempo = typeof TEMPO_TRADING
export type Tolleranza = keyof ParametriTempo['tolleranza']

export interface TempoDisponibile {
  minutiOggi: number // quanto tempo hai oggi per il trading
  oreFraAccessi: number // fra quante ore tornerai online
  oggettiGestibili: number // quanti oggetti vuoi seguire al massimo
  tolleranza: Tolleranza // quanti cambi di prezzo accetti per oggetto a ogni accesso
}

export const TEMPO_PREDEFINITO: TempoDisponibile = { minutiOggi: 60, oreFraAccessi: 24, oggettiGestibili: 5, tolleranza: 'media' }

export interface Adattamento {
  servono: number // cambi di prezzo al giorno che l'oggetto chiede
  possibili: number // cambi al giorno che riesci a fare con i tuoi accessi
  fattore: number // parte del profitto atteso che resta: 1 se ce la fai
  adatta: boolean
}

export function adattaAlTempo(interventiGiorno: number, d: TempoDisponibile, p: ParametriTempo): Adattamento {
  const accessi = 24 / Math.max(1, d.oreFraAccessi)
  const possibili = accessi * p.tolleranza[d.tolleranza]
  const servono = Math.max(0, interventiGiorno)
  const adatta = servono <= possibili
  return { servono, possibili, adatta, fattore: adatta ? 1 : Math.max(p.fattoreMinimo, possibili / servono) }
}

/** Quanti oggetti puoi seguire oggi: il minimo fra quelli che vuoi e quelli che il tempo permette. */
export function oggettiOggi(d: TempoDisponibile, p: ParametriTempo): number {
  return Math.max(0, Math.min(Math.floor(d.oggettiGestibili), Math.floor(d.minutiOggi / p.minutiPerOggetto)))
}

/** Controlla un tempo salvato: tiene i valori sensati, rimette il predefinito agli altri. */
export function tempoValido(v: unknown): TempoDisponibile {
  const x = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const num = (k: keyof TempoDisponibile, min: number, max: number) => {
    const n = x[k]
    return typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max ? n : (TEMPO_PREDEFINITO[k] as number)
  }
  return {
    minutiOggi: num('minutiOggi', 0, 24 * 60),
    oreFraAccessi: num('oreFraAccessi', 1, 24 * 14),
    oggettiGestibili: Math.floor(num('oggettiGestibili', 1, 500)),
    tolleranza: x.tolleranza === 'bassa' || x.tolleranza === 'alta' || x.tolleranza === 'media' ? x.tolleranza : 'media',
  }
}
