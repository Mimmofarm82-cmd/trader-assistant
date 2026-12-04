// Lingue del programma. I testi restano scritti in italiano nel codice e passano da t():
// per le altre lingue t() cerca la traduzione nel dizionario (src/lingue/*.ts), usando la
// frase italiana come chiave. Se manca, mostra l'italiano.
// Controllo dei testi mancanti: node scripts/controlla-traduzioni.ts
import { Fragment, createElement, type ReactNode } from 'react'
import { INGLESE } from '../lingue/en'

export type Lingua = 'it' | 'en'

export const LINGUE: { id: Lingua; nome: string; bandiera: string; locale: string }[] = [
  { id: 'it', nome: 'Italiano', bandiera: '🇮🇹', locale: 'it-IT' },
  { id: 'en', nome: 'English', bandiera: '🇬🇧', locale: 'en-GB' },
]

const DIZIONARI: Record<Lingua, Record<string, string> | null> = { it: null, en: INGLESE }

const CHIAVE = 'ta.impostazioni' // la lingua sta nelle impostazioni (src/lib/impostazioni.ts)

function leggiLingua(): Lingua {
  try {
    const l = JSON.parse(localStorage.getItem(CHIAVE) ?? '{}').lingua
    if (LINGUE.some((x) => x.id === l)) return l
  } catch {
    /* memoria non disponibile */
  }
  // Prima visita: la lingua del browser, se la conosciamo; altrimenti inglese.
  const b = (navigator.language || 'en').slice(0, 2).toLowerCase()
  return LINGUE.some((x) => x.id === b) ? (b as Lingua) : 'en'
}

/** Lingua di questa pagina. Cambiarla ricarica la pagina, così tutto si aggiorna. */
export const lingua: Lingua = leggiLingua()
export const locale = LINGUE.find((x) => x.id === lingua)!.locale

export function cambiaLingua(l: Lingua) {
  try {
    const imp = JSON.parse(localStorage.getItem(CHIAVE) ?? '{}')
    localStorage.setItem(CHIAVE, JSON.stringify({ ...imp, lingua: l }))
  } catch {
    /* memoria non disponibile */
  }
  window.location.reload()
}

const mancanti = new Set<string>()

function traduci(testo: string): string {
  const d = DIZIONARI[lingua]
  if (!d) return testo
  const tr = d[testo]
  if (tr === undefined && import.meta.env.DEV && !mancanti.has(testo)) {
    mancanti.add(testo)
    console.warn(`[lingua] manca la traduzione (${lingua}):`, testo)
  }
  return tr ?? testo
}

/** Traduce una frase; {nome} viene sostituito con valori.nome. */
export function t(testo: string, valori?: Record<string, string | number>): string {
  const s = traduci(testo)
  return valori ? s.replace(/\{(\w+)\}/g, (m, k) => (k in valori ? String(valori[k]) : m)) : s
}

/** Come t(), ma i valori possono essere elementi (es. <b>…</b>). */
export function tx(testo: string, valori: Record<string, ReactNode>): ReactNode {
  const parti = traduci(testo).split(/\{(\w+)\}/g)
  return createElement(
    Fragment,
    null,
    ...parti.map((p, i) => (i % 2 ? createElement(Fragment, { key: i }, valori[p] ?? `{${p}}`) : p)),
  )
}
