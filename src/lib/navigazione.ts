// Menù del programma e indirizzi delle pagine (#/trading/stazione…), con il passaggio dai menù vecchi.
// File puro: lo provano i test in tests/navigazione.test.ts.

export type Gruppo = 'inizio' | 'oggi' | 'trading' | 'ordini' | 'patrimonio' | 'mining' | 'industria' | 'risultati' | 'personaggio' | 'impostazioni'

/** Le pagine di ogni menù, nell'ordine in cui compaiono. La prima è quella che si apre di solito. */
export const PAGINE = {
  inizio: [],
  oggi: [], // la prima pagina della modalità Industria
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

// ---------- modalità: due modi di ordinare nel menù le stesse pagine ----------

/**
 * Trading: un menù per attività (come prima). Industria: il flusso risorse → piano → lavori →
 * vendite → risultati. Le pagine e i loro indirizzi sono gli stessi nelle due modalità.
 */
export type Modalita = 'trading' | 'industria'
export const MODALITA: readonly Modalita[] = ['trading', 'industria']
export const modalitaDa = (imp: Record<string, unknown>): Modalita => (imp.modalita === 'industria' ? 'industria' : 'trading')

export type IdVoce = Gruppo | 'pianifica' | 'scorte' | 'produzione' | 'vendite'

/** Una voce del menù principale e le pagine che raccoglie (pagine che esistono già, con il loro indirizzo). */
export interface Voce {
  id: IdVoce
  pagine: Posizione[]
}

const pagineDi = (g: Gruppo): Posizione[] =>
  PAGINE[g].length ? PAGINE[g].map((pagina): Posizione => ({ gruppo: g, pagina })) : [{ gruppo: g, pagina: null }]
const pg = (gruppo: Gruppo, pagina: string): Posizione => ({ gruppo, pagina })
/** Un menù intero come voce (per Personaggio e Impostazioni, che stanno in alto). */
export const voceDelMenu = (g: Gruppo): Voce => ({ id: g, pagine: pagineDi(g) })

/**
 * I menù della modalità Industria. Ogni pagina sta in una voce sola. Le pagine che restano fuori
 * (Inizio e gli strumenti del trading) si aprono dal loro indirizzo o tornando alla modalità Trading.
 */
const VOCI_INDUSTRIA: Voce[] = [
  { id: 'oggi', pagine: pagineDi('oggi') },
  { id: 'pianifica', pagine: [pg('industria', 'classifica'), pg('industria', 'calcolatore'), pg('industria', 'piano'), pg('industria', 'mappa')] },
  { id: 'scorte', pagine: [pg('patrimonio', 'magazzino'), pg('patrimonio', 'capitale'), pg('ordini', 'contratti')] },
  { id: 'produzione', pagine: [pg('industria', 'lavori')] },
  { id: 'vendite', pagine: [pg('ordini', 'ordini'), pg('ordini', 'rivendere'), pg('patrimonio', 'liquidazione'), pg('trading', 'mercato')] },
  { id: 'mining', pagine: pagineDi('mining') },
  { id: 'risultati', pagine: pagineDi('risultati') },
]
const VOCI_TRADING: Voce[] = PRINCIPALI.map((g) => ({ id: g, pagine: pagineDi(g) }))

export const vociDi = (m: Modalita): Voce[] => (m === 'industria' ? VOCI_INDUSTRIA : VOCI_TRADING)
/** Sul telefono, le voci della barra in basso; le altre stanno in «Altro». */
export const inBassoDi = (m: Modalita): IdVoce[] => (m === 'industria' ? ['oggi', 'pianifica', 'produzione', 'vendite'] : IN_BASSO)
/** La pagina da cui parte la modalità: Inizio o Oggi. */
export const casaDi = (m: Modalita): Posizione => ({ gruppo: m === 'industria' ? 'oggi' : 'inizio', pagina: null })

const stessa = (a: Posizione, b: Posizione) => a.gruppo === b.gruppo && a.pagina === b.pagina

/** La voce del menù che contiene la pagina; null se in questa modalità la pagina non ne ha una (Personaggio, Impostazioni…). */
export const voceDi = (m: Modalita, p: Posizione): Voce | null => vociDi(m).find((v) => v.pagine.some((x) => stessa(x, p))) ?? null

/** Le pagine da mostrare sotto il titolo: quelle della voce, o quelle del menù della pagina se non ha una voce. */
export function pagineVicine(m: Modalita, p: Posizione): Posizione[] {
  const v = voceDi(m, p)
  if (v) return v.pagine.length > 1 ? v.pagine : []
  return PAGINE[p.gruppo].length > 1 ? pagineDi(p.gruppo) : []
}

/** Che pagina apre una voce: quella aperta l'ultima volta se la voce viene da un menù solo, se no la prima. */
export function aperturaVoce(v: Voce, imp: Record<string, unknown>): Posizione {
  const gruppi = [...new Set(v.pagine.map((x) => x.gruppo))]
  if (gruppi.length === 1) {
    const r = posizioneDa({ ...imp, gruppo: gruppi[0] })
    if (v.pagine.some((x) => stessa(x, r))) return r
  }
  return v.pagine[0]
}

/**
 * Le impostazioni da cambiare per passare a un'altra modalità. Se la pagina aperta non ha posto
 * nei menù nuovi si va alla prima pagina della modalità; Personaggio e Impostazioni restano dove sono.
 */
export function versoModalita(m: Modalita, qui: Posizione): Record<string, string> {
  const vecchia: Modalita = m === 'industria' ? 'trading' : 'industria'
  const sposta = voceDi(vecchia, qui) !== null && voceDi(m, qui) === null
  return { modalita: m, ...(sposta ? versoPosizione(casaDi(m)) : {}) }
}

/** Il numero sul pallino di una voce: quello del menù se la voce è un menù intero, se no la somma delle sue pagine. */
export function contaVoce(v: Voce, c: Partial<Record<string, number>>): number {
  if (v.pagine.every((x) => x.gruppo === v.id)) return c[v.id] ?? 0
  return v.pagine.reduce((s, x) => s + ((x.pagina ? c[`${x.gruppo}/${x.pagina}`] : c[x.gruppo]) ?? 0), 0)
}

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
  // Le voci della modalità Industria che non sono un menù: #/vendite, #/pianifica/piano
  const voce = VOCI_INDUSTRIA.find((v) => v.id === g && !GRUPPI_VALIDI.includes(v.id as Gruppo))
  if (voce) {
    if (p === undefined) return voce.pagine[0]
    const trovate = voce.pagine.filter((x) => x.pagina === p)
    return trovate.length === 1 && parti.length === 2 ? trovate[0] : null
  }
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
  if (x.modalita !== undefined && !MODALITA.includes(x.modalita as Modalita)) delete x.modalita
  for (const [g, campo] of Object.entries(CAMPO) as [ConPagine, string][])
    if (x[campo] !== undefined && !(typeof x[campo] === 'string' && valida(g, x[campo] as string))) delete x[campo]
  return x
}
