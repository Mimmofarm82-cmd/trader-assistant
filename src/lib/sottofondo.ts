// Calcoli pesanti in un Web Worker, con avanzamento, annullamento e id della richiesta: una risposta
// vecchia non sovrascrive mai una più nuova. Un calcolo alla volta per ogni canale: il nuovo annulla
// il precedente. Se il browser non ha i worker (o i dati non si possono copiare) calcolo qui.
import type { ScenarioTrading } from '../config'
import { dividi, type Divisione } from './divisione'
import type { Esposizione } from './logicaTrading'
import type { Occasione } from './occasioni'
import type { Punteggio } from './punteggio'

export interface RichiestaDivisione {
  occasioni: { o: Occasione; p: Punteggio }[]
  capitale: number
  ordiniLiberi: number | null
  esposizioni: Esposizione[]
  massimoOggetti: number | null
  scenari: { k: ScenarioTrading; occasioni: { o: Occasione; p: Punteggio }[] }[] | null
}

export interface RispostaDivisione {
  d: Divisione
  perScenario: { k: ScenarioTrading; d: Divisione }[] | null
}

export class Annullato extends Error {
  constructor() {
    super('annullato')
    this.name = 'Annullato'
  }
}

let ultimoId = 0
let lavoratore: Worker | null = null
let inCorso: { id: number; rifiuta: (e: Error) => void } | null = null

function nuovoLavoratore(): Worker | null {
  if (typeof Worker === 'undefined') return null
  try {
    return new Worker(new URL('../lavoratore.ts', import.meta.url), { type: 'module' })
  } catch {
    return null
  }
}

/** Calcola in un worker separato come dividere il budget. annulla() ferma davvero il calcolo. */
export function dividiInSottofondo(
  dati: RichiestaDivisione,
  avanza?: (frazione: number) => void,
): { promessa: Promise<RispostaDivisione>; annulla: () => void } {
  // Il calcolo precedente non serve più: lo fermo (un worker occupato non legge altri messaggi)
  if (inCorso) {
    inCorso.rifiuta(new Annullato())
    lavoratore?.terminate()
    lavoratore = null
    inCorso = null
  }
  const id = ++ultimoId
  const qui = (): RispostaDivisione => ({
    d: dividi(dati.occasioni, dati.capitale, dati.ordiniLiberi, dati.esposizioni, dati.massimoOggetti),
    perScenario: dati.scenari
      ? dati.scenari.map(({ k, occasioni }) => ({ k, d: dividi(occasioni, dati.capitale, dati.ordiniLiberi, dati.esposizioni, dati.massimoOggetti) }))
      : null,
  })
  let rifiuta: (e: Error) => void = () => {}
  const promessa = new Promise<RispostaDivisione>((ok, ko) => {
    rifiuta = ko
    lavoratore ??= nuovoLavoratore()
    const w = lavoratore
    if (!w) return ok(qui())
    w.onmessage = (e: MessageEvent<{ id: number; avanzamento?: number; risultato?: RispostaDivisione; errore?: string }>) => {
      if (e.data.id !== id) return // risposta di una richiesta vecchia
      if (e.data.avanzamento !== undefined) return avanza?.(e.data.avanzamento)
      inCorso = null
      if (e.data.risultato) ok(e.data.risultato)
      else ko(new Error(e.data.errore ?? 'errore'))
    }
    w.onerror = () => {
      // Il worker non parte (es. browser vecchio): calcolo qui
      inCorso = null
      lavoratore = null
      try {
        ok(qui())
      } catch (err) {
        ko(err as Error)
      }
    }
    try {
      w.postMessage({ id, tipo: 'dividi', dati })
      inCorso = { id, rifiuta: ko }
    } catch {
      ok(qui()) // dati non copiabili nel worker
    }
  })
  return {
    promessa,
    annulla: () => {
      if (inCorso?.id !== id) return
      rifiuta(new Annullato())
      lavoratore?.terminate()
      lavoratore = null
      inCorso = null
    },
  }
}
