// Chiamate all'API ufficiale di CCP (ESI).
import { tokenValido } from './eveAuth'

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
  if (!r.ok) throw new Error(`ESI ha risposto ${r.status} per ${percorso}`)
}

export async function esiGet<T>(percorso: string, conLogin = false): Promise<T> {
  const r = await fetch(BASE + percorso, { headers: await intestazioni(conLogin) })
  await controlla(r, percorso)
  return r.json()
}

/** Legge tutte le pagine di un elenco (intestazione X-Pages). */
export async function esiGetTutte<T>(percorso: string, conLogin = false): Promise<T[]> {
  const sep = percorso.includes('?') ? '&' : '?'
  const h = await intestazioni(conLogin)
  const prima = await fetch(`${BASE}${percorso}${sep}page=1`, { headers: h })
  await controlla(prima, percorso)
  const risultati: T[] = await prima.json()
  const pagine = Number(prima.headers.get('X-Pages') ?? '1')
  for (let p = 2; p <= pagine; p++) {
    const r = await fetch(`${BASE}${percorso}${sep}page=${p}`, { headers: h })
    await controlla(r, percorso)
    risultati.push(...(await r.json()))
  }
  return risultati
}

export async function esiPost<T>(percorso: string, corpo?: unknown, conLogin = false): Promise<T> {
  const h = await intestazioni(conLogin)
  if (corpo !== undefined) h['Content-Type'] = 'application/json'
  const r = await fetch(BASE + percorso, {
    method: 'POST',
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

const fmtIsk = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const formattaIsk = (n: number) => fmtIsk.format(n) + ' ISK'

const fmtNum = new Intl.NumberFormat('it-IT')
export const formattaNumero = (n: number) => fmtNum.format(n)
