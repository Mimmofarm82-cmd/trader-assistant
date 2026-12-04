// Ricorda le modifiche agli ordini che hai fatto nel gioco.
// Serve perché CCP aggiorna i tuoi ordini solo ogni ~20 minuti: senza questa
// memoria il programma ti riproporrebbe un ordine che hai appena sistemato.
import { ATTESA_MODIFICA_MS } from '../config'

export interface Modifica {
  prezzo: number
  quando: number // millisecondi epoch
}

const CHIAVE = 'ta.modifiche' // localStorage
const UN_GIORNO = 86_400_000

export function leggiModifiche(): Record<number, Modifica> {
  try {
    const tutte = JSON.parse(localStorage.getItem(CHIAVE) ?? '{}') as Record<number, Modifica>
    const limite = Date.now() - UN_GIORNO
    return Object.fromEntries(Object.entries(tutte).filter(([, m]) => m.quando > limite))
  } catch {
    return {}
  }
}

export function registraModifica(orderId: number, prezzo: number): void {
  const tutte = leggiModifiche()
  tutte[orderId] = { prezzo, quando: Date.now() }
  try {
    localStorage.setItem(CHIAVE, JSON.stringify(tutte))
  } catch {
    /* memoria non disponibile */
  }
}

/** Millisecondi che mancano prima di poter modificare di nuovo l'ordine (0 = subito). */
export function attesaRimasta(ultimaModifica: number, adesso = Date.now()): number {
  return Math.min(ATTESA_MODIFICA_MS, Math.max(0, ultimaModifica + ATTESA_MODIFICA_MS - adesso))
}
