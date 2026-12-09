// Chiamate all'API ufficiale di CCP (ESI).
import { tokenValido } from './eveAuth'
import { locale, t } from './lingua'

const BASE = 'https://esi.evetech.net'
const COMPATIBILITY_DATE = '2025-08-26'

async function intestazioni(conLogin: boolean): Promise<Record<string, string>> {
  const h: Record<string, string> = { 'X-Compatibility-Date': COMPATIBILITY_DATE }
  if (conLogin) {
    const s = await tokenValido()
    h.Authorization = `Bearer ${s.accessToken}`
  }
  return h
}

async function controlla(r: Response, percorso: string) {
  if (!r.ok) {
    const e = new Error(t('ESI ha risposto {stato} per {percorso}', { stato: r.status, percorso })) as Error & { stato?: number }
    e.stato = r.status
    throw e
  }
}

// Quando CCP ha preparato i dati e quando ne avrà di nuovi (per esempio i tuoi ordini: ogni 20 minuti)
const orari = new Map<string, { dati: Date; prossimi: Date }>()

function registraOrari(percorso: string, risposte: Response[]): void {
  const date = risposte.map((r) => {
    const modificato = Date.parse(r.headers.get('Last-Modified') ?? '')
    if (Number.isFinite(modificato)) return modificato
    const data = Date.parse(r.headers.get('Date') ?? '')
    const eta = Number(r.headers.get('Age') ?? 0)
    return Number.isFinite(data) && Number.isFinite(eta) ? data - eta * 1000 : NaN
  })
  const scadenze = risposte.map((r) => Date.parse(r.headers.get('Expires') ?? ''))
  if (date.every(Number.isFinite)) orari.set(percorso, {
    dati: new Date(Math.min(...date)),
    prossimi: new Date(scadenze.every(Number.isFinite) ? Math.min(...scadenze) : Date.now()),
  })
  else orari.delete(percorso)
}

/** Ora dei dati di CCP per un percorso già letto, e ora dei prossimi. */
export const orariEsi = (percorso: string) => orari.get(percorso) ?? null

const inMemoria = new Map<string, { p: Promise<unknown>; scade: number }>()

/**
 * Una lettura tenuta in memoria finché CCP non ha dati nuovi (intestazione Expires, almeno un
 * minuto): così indici di costo e prezzi di riferimento non restano vecchi in una scheda aperta
 * per ore. Un errore non resta in memoria.
 */
export function esiInMemoria<T>(percorso: string, leggi: () => Promise<T>): Promise<T> {
  const c = inMemoria.get(percorso)
  if (c && Date.now() < c.scade) return c.p as Promise<T>
  const voce = { p: leggi() as Promise<unknown>, scade: Infinity }
  inMemoria.set(percorso, voce)
  voce.p.then(
    () => {
      const prossimi = orari.get(percorso)?.prossimi.getTime() ?? NaN
      voce.scade = Math.max(Date.now() + 60_000, Number.isFinite(prossimi) ? prossimi : 0)
    },
    () => {
      if (inMemoria.get(percorso) === voce) inMemoria.delete(percorso)
    },
  )
  return voce.p as Promise<T>
}

/** Un oggetto nell'elenco dei prezzi di CCP: medio (di tutto l'universo) e «adjusted» (per le tasse dell'industria). */
export interface PrezzoCcp {
  type_id: number
  adjusted_price?: number
  average_price?: number
}

/** L'elenco dei prezzi di CCP, letto una volta e tenuto in memoria finché CCP non lo aggiorna. */
export const prezziCcp = () => esiInMemoria('/markets/prices', () => esiGet<PrezzoCcp[]>('/markets/prices'))

export async function esiGet<T>(percorso: string, conLogin = false, signal?: AbortSignal): Promise<T> {
  const r = await fetch(BASE + percorso, { headers: await intestazioni(conLogin), signal })
  await controlla(r, percorso)
  registraOrari(percorso, [r])
  return r.json()
}

/** Una pagina di un elenco, con il numero di pagine e la «fotografia» (Last-Modified) da cui viene. */
export async function esiPagina<T>(percorso: string, pagina: number, conLogin = false, signal?: AbortSignal): Promise<{ dati: T[]; pagine: number; versione: string | null }> {
  const sep = percorso.includes('?') ? '&' : '?'
  const r = await fetch(`${BASE}${percorso}${sep}page=${pagina}`, { headers: await intestazioni(conLogin), signal })
  await controlla(r, percorso)
  const dati = await r.json()
  if (!Array.isArray(dati)) throw new Error(t('Elenco ESI incompleto o non valido. Riprova tra qualche minuto.'))
  if (pagina === 1) registraOrari(percorso, [r])
  return { dati, pagine: Number(r.headers.get('X-Pages') ?? '1'), versione: r.headers.get('Last-Modified') }
}

/** Legge tutte le pagine di un elenco (intestazione X-Pages). */
export async function esiGetTutte<T>(percorso: string, conLogin = false, signal?: AbortSignal): Promise<T[]> {
  const sep = percorso.includes('?') ? '&' : '?'
  const h = await intestazioni(conLogin)
  const prima = await fetch(`${BASE}${percorso}${sep}page=1`, { headers: h, signal })
  await controlla(prima, percorso)
  const risultati: T[] = await prima.json()
  const pagine = Number(prima.headers.get('X-Pages') ?? '1')
  if (!Array.isArray(risultati) || !Number.isSafeInteger(pagine) || pagine < 1 || pagine > 10000)
    throw new Error(t('Elenco ESI incompleto o non valido. Riprova tra qualche minuto.'))
  const risposte = [prima]
  for (let p = 2; p <= pagine; p++) {
    const r = await fetch(`${BASE}${percorso}${sep}page=${p}`, { headers: h, signal })
    await controlla(r, percorso)
    const dati = await r.json()
    const cambiato = r.headers.get('Last-Modified') && prima.headers.get('Last-Modified') &&
      r.headers.get('Last-Modified') !== prima.headers.get('Last-Modified')
    if (!Array.isArray(dati) || cambiato || Number(r.headers.get('X-Pages') ?? pagine) !== pagine)
      throw new Error(t('Elenco ESI incompleto o non valido. Riprova tra qualche minuto.'))
    risultati.push(...dati)
    risposte.push(r)
  }
  registraOrari(percorso, risposte)
  return risultati
}

export async function esiPost<T>(percorso: string, corpo?: unknown, conLogin = false, signal?: AbortSignal): Promise<T> {
  const h = await intestazioni(conLogin)
  if (corpo !== undefined) h['Content-Type'] = 'application/json'
  const r = await fetch(BASE + percorso, {
    method: 'POST',
    signal,
    headers: h,
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  })
  await controlla(r, percorso)
  const testo = await r.text()
  return (testo ? JSON.parse(testo) : undefined) as T
}

export function ritratto(characterId: number, size = 128): string {
  return `https://images.evetech.net/characters/${characterId}/portrait?size=${size}`
}

export function iconaOggetto(typeId: number, size = 64): string {
  return `https://images.evetech.net/types/${typeId}/icon?size=${size}`
}

const fmtIsk = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const formattaIsk = (n: number) => fmtIsk.format(n) + ' ISK'

const fmtNum = new Intl.NumberFormat(locale)

/** Numero breve: 1,2 Mln (italiano) o 1.2M (inglese). */
const fmtBreve = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 2 })
export const formattaBreve = (n: number) => fmtBreve.format(n)

/** Data in formato locale, da una data ISO completa o da AAAA-MM-GG. */
export const formattaData = (iso: string) =>
  new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso).toLocaleDateString(locale)
export const formattaNumero = (n: number) => fmtNum.format(n)
