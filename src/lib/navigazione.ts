// Menù del programma e indirizzi delle pagine (#/trading/stazione…), con il passaggio dai menù vecchi.
// File puro: lo provano i test in tests/navigazione.test.ts.

export type Gruppo = 'inizio' | 'trading' | 'ordini' | 'patrimonio' | 'mining' | 'industria' | 'risultati' | 'personaggio' | 'impostazioni'

/** Le pagine di ogni menù, nell'ordine in cui compaiono. La prima è quella che si apre di solito. */
export const PAGINE = {
  inizio: [],
  trading: ['stazione', 'mercato', 'trasporto', 'preferiti', 'radar', 'calcolatore', 'strategie'],
  ordini: ['ordini', 'rivendere', 'contratti'],
  patrimonio: ['capitale', 'magazzino', 'liquidazione'],
  mining: ['minerale', 'mining', 'cosafarne'],
  industria: ['classifica', 'piano', 'calcolatore', 'lavori', 'mappa'],
  risultati: ['profitti', 'lotti', 'statistiche', 'previsioni', 'orari', 'traguardi', 'crescita'],
  personaggio: ['profilo', 'piano'],
  impostazioni: [],
} as const satisfies Record<Gruppo, readonly string[]>

export type PaginaDi<G extends Gruppo> = (typeof PAGINE)[G][number]
export type PaginaTrading = PaginaDi<'trading'>
export type PaginaOrdini = PaginaDi<'ordini'>
export type PaginaPatrimonio = PaginaDi<'patrimonio'>
export type PaginaMining = PaginaDi<'mining'>
export type PaginaIndustria = PaginaDi<'industria'>
export type PaginaRisultati = PaginaDi<'risultati'>
export type PaginaPersonaggio = PaginaDi<'personaggio'>

export const GRUPPI_VALIDI = Object.keys(PAGINE) as Gruppo[]
/** I menù principali (barra laterale e barra in basso). Personaggio e Impostazioni stanno in alto. */
export const PRINCIPALI: Gruppo[] = ['inizio', 'trading', 'ordini', 'patrimonio', 'mining', 'industria', 'risultati']
/** Sul telefono la barra in basso ha questi; gli altri sono in «Altro». */
export const IN_BASSO: Gruppo[] = ['inizio', 'trading', 'ordini', 'mining']

/** Il campo delle impostazioni che ricorda la pagina aperta di ogni menù. */
export const CAMPO = {
  trading: 'schedaTrading',
  ordini: 'schedaOrdini',
  patrimonio: 'schedaPatrimonio',
  mining: 'schedaMining',
  industria: 'schedaIndustria',
  risultati: 'schedaRisultati',
  personaggio: 'schedaPersonaggio',
} as const

type ConPagine = keyof typeof CAMPO
const conPagine = (g: Gruppo): g is ConPagine => g in CAMPO

export interface Posizione {
  gruppo: Gruppo
  pagina: string | null // null per i menù di una pagina sola
}

export const valida = (g: Gruppo, p: string) => (PAGINE[g] as readonly string[]).includes(p)

/** Dove sei, dalle impostazioni. */
export function posizioneDa(imp: Record<string, unknown>): Posizione {
  const g = GRUPPI_VALIDI.includes(imp.gruppo as Gruppo) ? (imp.gruppo as Gruppo) : 'inizio'
  if (!conPagine(g)) return { gruppo: g, pagina: null }
  const p = imp[CAMPO[g]]
  return { gruppo: g, pagina: typeof p === 'string' && valida(g, p) ? p : PAGINE[g][0] }
}

/** Le impostazioni da cambiare per andare in una posizione. */
export function versoPosizione(p: Posizione): Record<string, string> {
  const fuori: Record<string, string> = { gruppo: p.gruppo }
  if (conPagine(p.gruppo) && p.pagina && valida(p.gruppo, p.pagina)) fuori[CAMPO[p.gruppo]] = p.pagina
  return fuori
}

export const percorso = (p: Posizione) => (p.pagina ? `#/${p.gruppo}/${p.pagina}` : `#/${p.gruppo}`)

// Indirizzi e stati dei menù di prima del 06/12/2026 → dove sono adesso
const VECCHI: Record<string, Posizione> = {
  mercato: { gruppo: 'trading', pagina: 'mercato' },
  'personaggio/magazzino': { gruppo: 'patrimonio', pagina: 'magazzino' },
  'personaggio/base': { gruppo: 'personaggio', pagina: 'profilo' },
  'ordini/acquisti': { gruppo: 'ordini', pagina: 'rivendere' },
  'risultati/statistiche/previsioni': { gruppo: 'risultati', pagina: 'previsioni' },
  'risultati/statistiche/orari': { gruppo: 'risultati', pagina: 'orari' },
  'commercio/calcolatore': { gruppo: 'trading', pagina: 'calcolatore' },
  affari: { gruppo: 'trading', pagina: 'stazione' },
  'affari/guida': { gruppo: 'inizio', pagina: null },
  'affari/contratti': { gruppo: 'ordini', pagina: 'contratti' },
}

/**
 * Legge un indirizzo come «#/trading/radar». Accetta anche gli indirizzi vecchi.
 * null se non corrisponde a niente: chi chiama apre Inizio e spiega perché.
 */
export function leggiPercorso(hash: string): Posizione | null {
  const parti = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  if (parti.length === 0) return null
  const chiave = parti.join('/')
  if (VECCHI[chiave]) return VECCHI[chiave]
  let [g, p] = parti as [string, string | undefined]
  if (g === 'commercio' || g === 'affari') g = 'trading'
  if (!GRUPPI_VALIDI.includes(g as Gruppo)) return null
  const gruppo = g as Gruppo
  if (!conPagine(gruppo)) return parti.length === 1 ? { gruppo, pagina: null } : null
  if (p === undefined) return { gruppo, pagina: PAGINE[gruppo][0] }
  if (VECCHI[`${gruppo}/${p}`]) return VECCHI[`${gruppo}/${p}`]
  return valida(gruppo, p) && parti.length === 2 ? { gruppo, pagina: p } : null
}

/**
 * Porta le impostazioni salvate con i menù vecchi ai menù nuovi (modifica l'oggetto e lo restituisce).
 * Va chiamata dopo la migrazione del 05/12/2026 (affari → commercio).
 */
export function migraMenu(x: Record<string, unknown>): Record<string, unknown> {
  if (x.schedaCommercio !== undefined) {
    if (x.schedaTrading === undefined) x.schedaTrading = x.schedaCommercio
    delete x.schedaCommercio
  }
  if (x.gruppo === 'commercio') x.gruppo = 'trading'
  if (x.gruppo === 'mercato') Object.assign(x, { gruppo: 'trading', schedaTrading: 'mercato' })
  if (x.schedaOrdini === 'acquisti') x.schedaOrdini = 'rivendere'
  if (x.schedaPersonaggio === 'magazzino') {
    if (x.gruppo === 'personaggio') Object.assign(x, { gruppo: 'patrimonio', schedaPatrimonio: 'magazzino' })
    x.schedaPersonaggio = 'profilo'
  }
  if (x.schedaPersonaggio === 'base') x.schedaPersonaggio = 'profilo'
  if (!GRUPPI_VALIDI.includes(x.gruppo as Gruppo)) delete x.gruppo
  for (const [g, campo] of Object.entries(CAMPO) as [ConPagine, string][])
    if (x[campo] !== undefined && !(typeof x[campo] === 'string' && valida(g, x[campo] as string))) delete x[campo]
  return x
}
