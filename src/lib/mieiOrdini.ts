// Gli ultimi ordini letti da «I tuoi ordini», condivisi con il resto del programma
// (per esempio il riassunto nella pagina Inizio), senza chiederli a CCP una seconda volta.
import { useEffect, useState } from 'react'
import type { OrdineAnalizzato } from './mercato'

export interface UltimiOrdini {
  ordini: OrdineAnalizzato[]
  ora: Date // quando sono stati letti da CCP
  inCorso: boolean // un controllo è in corso adesso
}

let ultimi: UltimiOrdini | null = null
let inCorso = false
const ascoltatori = new Set<() => void>()

/** Pubblica gli ordini (anche dopo un «Fatto»: lo stato cambia, l'ora del controllo resta). */
export function pubblicaOrdini(ordini: OrdineAnalizzato[], ora: Date = new Date()): void {
  ultimi = { ordini, ora, inCorso }
  ascoltatori.forEach((f) => f())
}

/** Il controllo degli ordini è partito o è finito. */
export function segnaControllo(attivo: boolean): void {
  inCorso = attivo
  if (ultimi) ultimi = { ...ultimi, inCorso }
  ascoltatori.forEach((f) => f())
}

/** Gli ultimi ordini letti, senza ascoltare i cambiamenti. */
export const ultimiOrdini = () => ultimi

export function useMieiOrdini(): UltimiOrdini | null {
  const [v, setV] = useState(ultimi)
  useEffect(() => {
    const f = () => setV(ultimi)
    ascoltatori.add(f)
    f()
    return () => {
      ascoltatori.delete(f)
    }
  }, [])
  return v
}

/** Quanti ordini, quanti superati e quanti ISK ci sono dentro, per un lato. */
export function riassunto(ordini: OrdineAnalizzato[], acquisto: boolean) {
  const lato = ordini.filter((o) => o.acquisto === acquisto)
  return {
    quanti: lato.length,
    superati: lato.filter((o) => o.stato === 'superato').length,
    isk: lato.reduce((s, o) => s + o.prezzo * o.rimanenti, 0),
    pezziFatti: lato.reduce((s, o) => s + (o.totali - o.rimanenti), 0),
    pezziTotali: lato.reduce((s, o) => s + o.totali, 0),
  }
}
