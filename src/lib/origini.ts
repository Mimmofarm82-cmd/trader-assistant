// Da dove arrivano gli oggetti venduti senza un acquisto salvato: lo dice il giocatore
// (estratto, prodotto, dono). Senza indicazione restano «sconosciuti». Per personaggio.
import type { OrigineDichiarata } from './lotti'

export const CHIAVE_ORIGINI = 'ta.origini'
export const ORIGINI: OrigineDichiarata[] = ['sconosciuto', 'estratto', 'prodotto', 'dono']

export function leggiOrigini(): Record<number, OrigineDichiarata> {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE_ORIGINI) ?? '{}')
    const pulite: Record<number, OrigineDichiarata> = {}
    if (v && typeof v === 'object' && !Array.isArray(v))
      for (const [k, o] of Object.entries(v))
        if (/^\d+$/.test(k) && ORIGINI.includes(o as OrigineDichiarata) && o !== 'sconosciuto')
          pulite[Number(k)] = o as OrigineDichiarata
    return pulite
  } catch {
    return {}
  }
}

export function salvaOrigine(typeId: number, origine: OrigineDichiarata): Record<number, OrigineDichiarata> {
  const tutte = leggiOrigini()
  if (origine === 'sconosciuto') delete tutte[typeId]
  else tutte[typeId] = origine
  try {
    localStorage.setItem(CHIAVE_ORIGINI, JSON.stringify(tutte))
  } catch {
    /* memoria non disponibile: vale finché la pagina è aperta */
  }
  return tutte
}
