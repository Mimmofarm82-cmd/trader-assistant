// «Cosa fare adesso»: ogni parte del programma (ordini, acquisti da rivendere, lavori, contratti,
// magazzino, portafoglio, occasioni) pubblica qui le cose che aspettano un tuo clic nel gioco.
// Il programma prepara tutto; comprare, vendere e consegnare lo fai sempre tu.
import { useEffect, useState } from 'react'
import type { Impostazioni } from './impostazioni'
import type { Occasione } from './occasioni'
import type { Punteggio } from './punteggio'

export type Fonte = 'ordini' | 'rivendere' | 'lavori' | 'contratti' | 'magazzino' | 'isk' | 'occasioni' | 'fermi' | 'errori'

export interface Riga {
  typeId: number
  nome: string
  testo: string
  prezzo: number // da copiare
  quantita: number
}

export interface Cosa {
  id: string
  fonte: Fonte
  priorita: 1 | 2 | 3 // 1 = adesso, 2 = oggi, 3 = quando puoi
  icona: string
  titolo: string
  dettaglio?: string
  valore?: number // ISK in gioco: a parità di priorità prima le cose che valgono di più
  apri?: { typeId: number; prezzo: number; quantita?: number } // apri il mercato e copia il prezzo
  righe?: Riga[] // più oggetti, ognuno con il suo «apri e copia»
  vai?: { etichetta: string; dove: Partial<Impostazioni> }
  fatto?: () => void // «L'ho fatto»: toglie la cosa dalla lista
}

const cose = new Map<Fonte, Cosa[]>()
const ascoltatori = new Set<() => void>()

/** Sostituisce le cose di una fonte (lista vuota = niente da fare per quella fonte). */
export function pubblica(fonte: Fonte, elenco: Cosa[]): void {
  cose.set(fonte, elenco)
  ascoltatori.forEach((f) => f())
}

export function tutteLeCose(): Cosa[] {
  return [...cose.values()].flat().sort((a, b) => a.priorita - b.priorita || (b.valore ?? 0) - (a.valore ?? 0))
}

export function useCoseDaFare(): Cosa[] {
  const [elenco, setElenco] = useState(tutteLeCose)
  useEffect(() => {
    const f = () => setElenco(tutteLeCose())
    ascoltatori.add(f)
    f()
    return () => {
      ascoltatori.delete(f)
    }
  }, [])
  return elenco
}

// ---------- le ultime occasioni trovate, per «Reinvesti gli ISK liberi» ----------


export interface Valutata {
  o: Occasione
  p: Punteggio
}

let ultime: { quando: number; elenco: Valutata[] } | null = null
const ascoltatoriOccasioni = new Set<() => void>()

export function pubblicaOccasioni(elenco: Valutata[]): void {
  ultime = { quando: Date.now(), elenco }
  ascoltatoriOccasioni.forEach((f) => f())
}

export function useUltimeOccasioni() {
  const [v, setV] = useState(ultime)
  useEffect(() => {
    const f = () => setV(ultime)
    ascoltatoriOccasioni.add(f)
    f()
    return () => {
      ascoltatoriOccasioni.delete(f)
    }
  }, [])
  return v
}
