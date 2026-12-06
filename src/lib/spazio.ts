// Spazio del browser: impronte per verificare le copie, pulizia dei dati di accesso prima di copiarli
// e segnale «memoria piena». Niente IndexedDB qui: le funzioni pure si provano con node --test.

/** Impronta breve di un testo (FNV-1a a 32 bit più la lunghezza): basta per dire «la copia è uguale». */
export function impronta(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return `${s.length}:${h.toString(16).padStart(8, '0')}`
}

export const SESSIONE = 'ta.sessione'
export const PREFISSO_PARCHEGGIO = 'ta.pg.'

/** Le chiavi del programma, senza la sessione (il token non va mai copiato altrove). */
export const daCopiare = (chiavi: string[]) => chiavi.filter((k) => k.startsWith('ta.') && k !== SESSIONE).sort()

/**
 * Un personaggio parcheggiato senza la sua sessione: nell'archivio vanno solo i dati. Per riprenderlo
 * si rifà il login. Un valore illeggibile resta com'è (null = non toccare).
 */
export function senzaSessione(valore: string): string | null {
  try {
    const p = JSON.parse(valore) as { nome?: unknown; sessione?: unknown; dati?: unknown }
    if (!p || typeof p !== 'object' || typeof p.dati !== 'object' || p.dati === null) return null
    return JSON.stringify({ ...p, sessione: null })
  } catch {
    return null
  }
}

/** Byte occupati in localStorage (i testi sono salvati a 2 byte per carattere). */
export const byteDi = (k: string, v: string) => (k.length + v.length) * 2

/** Errore di spazio esaurito, con i nomi diversi dei vari browser. */
export function eSpazioPieno(e: unknown): boolean {
  const n = (e as { name?: string })?.name ?? ''
  const c = (e as { code?: number })?.code
  return n === 'QuotaExceededError' || n === 'NS_ERROR_DOM_QUOTA_REACHED' || c === 22 || c === 1014
}

// ---------- segnale «non riesco a salvare» ----------

export interface ProblemaScrittura {
  quando: number
  pieno: boolean // true = spazio esaurito; false = altro errore di scrittura
  chiave: string
}

let ultimo: ProblemaScrittura | null = null
const ascoltatori = new Set<(p: ProblemaScrittura | null) => void>()

/** Da chiamare nei catch delle scritture: avvisa la pagina che i dati non sono stati salvati. */
export function segnalaScrittura(chiave: string, e: unknown): void {
  ultimo = { quando: Date.now(), pieno: eSpazioPieno(e), chiave }
  ascoltatori.forEach((f) => f(ultimo))
}

export function chiudiSegnale(): void {
  ultimo = null
  ascoltatori.forEach((f) => f(null))
}

export const problemaScrittura = () => ultimo

export function ascoltaScrittura(f: (p: ProblemaScrittura | null) => void): () => void {
  ascoltatori.add(f)
  return () => ascoltatori.delete(f)
}
