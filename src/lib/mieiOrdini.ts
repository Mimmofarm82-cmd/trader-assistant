// Gli ultimi ordini letti da «I tuoi ordini», condivisi con il resto del programma
// (per esempio il riassunto nella pagina Inizio), senza chiederli a CCP una seconda volta.
import { useEffect, useState } from 'react'
import type { OrdineAnalizzato } from './mercato'

export interface UltimiOrdini {
  ordini: OrdineAnalizzato[]
  ora: Date
}

let ultimi: UltimiOrdini | null = null
const ascoltatori = new Set<() => void>()

export function pubblicaOrdini(ordini: OrdineAnalizzato[]): void {
  ultimi = { ordini, ora: new Date() }
  ascoltatori.forEach((f) => f())
}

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
