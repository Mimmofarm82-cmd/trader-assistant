// Revisione dei dati condivisa: quando sono stati letti saldo, ordini e storico delle compravendite.
// Chi legge uno di questi dati lo segnala qui; chi li combina (il capitale disponibile, il piano del
// budget) si ricalcola dopo ogni lettura e mostra gli orari delle fonti. Così un saldo fresco non
// viene messo insieme a ordini o lotti vecchi senza dirlo.
import { useSyncExternalStore } from 'react'

export type Fonte = 'saldo' | 'ordini' | 'storico'

export interface Revisione {
  versione: number
  saldo: number | null // ms dell'ultima lettura riuscita
  ordini: number | null
  storico: number | null
  storicoCompleto: boolean | null // l'ultima lettura dello storico è arrivata tutta?
}

const INIZIALE: Revisione = { versione: 0, saldo: null, ordini: null, storico: null, storicoCompleto: null }
let stato: Revisione = { ...INIZIALE }
const ascolta = new Set<() => void>()

/** Una fonte è stata appena letta da CCP. */
export function segnaLettura(fonte: Fonte, quando = Date.now(), completo?: boolean): void {
  stato = {
    ...stato,
    versione: stato.versione + 1,
    [fonte]: quando,
    ...(fonte === 'storico' ? { storicoCompleto: completo ?? true } : {}),
  }
  ascolta.forEach((f) => f())
}

export const leggiRevisione = () => stato

export function useRevisione(): Revisione {
  return useSyncExternalStore(
    (f) => {
      ascolta.add(f)
      return () => ascolta.delete(f)
    },
    () => stato,
    () => INIZIALE,
  )
}

/**
 * Fonti lette molto prima della più recente: combinate insieme possono dare un piano incoerente
 * (per esempio un saldo di adesso con ordini di un'ora fa). `soglia` in ms.
 */
export function fontiIndietro(orari: Partial<Record<Fonte, number | null>>, soglia: number): Fonte[] {
  const noti = (Object.entries(orari) as [Fonte, number | null | undefined][]).filter(
    (x): x is [Fonte, number] => typeof x[1] === 'number' && Number.isFinite(x[1]),
  )
  if (noti.length < 2) return []
  const ultima = Math.max(...noti.map(([, v]) => v))
  return noti.filter(([, v]) => ultima - v > soglia).map(([f]) => f)
}
