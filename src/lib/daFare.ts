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
const avvisaTutti = () => ascoltatori.forEach((f) => f())

/** Sostituisce le cose di una fonte (lista vuota = niente da fare per quella fonte). */
export function pubblica(fonte: Fonte, elenco: Cosa[]): void {
  cose.set(fonte, elenco)
  avvisaTutti()
}

// ---------- «Non ora»: cose che hai deciso di non fare adesso ----------
// Restano nascoste finché non le rimetti tu (o finché spariscono da sole, per esempio quando
// l'ordine si chiude). Salvate nel browser, per personaggio; dopo 30 giorni si dimenticano.
const CHIAVE_NASCOSTE = 'ta.da-fare-nascoste'
const DURATA_NASCOSTE = 30 * 86_400_000

function leggiNascoste(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE_NASCOSTE) ?? '{}') as unknown
    if (!v || typeof v !== 'object') return {}
    const limite = Date.now() - DURATA_NASCOSTE
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, q]) => typeof q === 'number' && q > limite)) as Record<string, number>
  } catch {
    return {}
  }
}

function scriviNascoste(n: Record<string, number>): void {
  try {
    localStorage.setItem(CHIAVE_NASCOSTE, JSON.stringify(n))
  } catch {
    // spazio pieno: la cosa resta visibile, niente di grave
  }
  avvisaTutti()
}

/** «Non ora»: toglie la cosa dalla lista senza dire che l'hai fatta. */
export function nascondi(id: string): void {
  scriviNascoste({ ...leggiNascoste(), [id]: Date.now() })
}

/** Rimette in lista una cosa nascosta. */
export function rimetti(id: string): void {
  const n = leggiNascoste()
  delete n[id]
  scriviNascoste(n)
}

/** Rimette in lista tutte le cose nascoste. */
export function rimettiTutte(): void {
  scriviNascoste({})
}

const ordina = (a: Cosa, b: Cosa) => a.priorita - b.priorita || (b.valore ?? 0) - (a.valore ?? 0)

/** Le cose da fare, senza quelle che hai messo in «Non ora». */
export function tutteLeCose(): Cosa[] {
  const n = leggiNascoste()
  return [...cose.values()].flat().filter((c) => !(c.id in n)).sort(ordina)
}

/** Le cose che ci sarebbero da fare ma hai messo in «Non ora». */
export function coseNascoste(): Cosa[] {
  const n = leggiNascoste()
  return [...cose.values()].flat().filter((c) => c.id in n).sort(ordina)
}

export function useCoseNascoste(): Cosa[] {
  const [elenco, setElenco] = useState(coseNascoste)
  useEffect(() => {
    const f = () => setElenco(coseNascoste())
    ascoltatori.add(f)
    f()
    return () => {
      ascoltatori.delete(f)
    }
  }, [])
  return elenco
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
