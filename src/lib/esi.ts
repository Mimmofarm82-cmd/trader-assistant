// Chiamate all'API ufficiale di CCP (ESI).
import { tokenValido } from './eveAuth'

const BASE = 'https://esi.evetech.net'
const COMPATIBILITY_DATE = '2025-08-26'

export async function esiGet<T>(percorso: string, conLogin = false): Promise<T> {
  const headers: Record<string, string> = { 'X-Compatibility-Date': COMPATIBILITY_DATE }
  if (conLogin) {
    const s = await tokenValido()
    headers.Authorization = `Bearer ${s.accessToken}`
  }
  const r = await fetch(BASE + percorso, { headers })
  if (!r.ok) throw new Error(`ESI ha risposto ${r.status} per ${percorso}`)
  return r.json()
}

export function ritratto(characterId: number, size = 128): string {
  return `https://images.evetech.net/characters/${characterId}/portrait?size=${size}`
}

export const formattaIsk = (n: number) =>
  new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) +
  ' ISK'
