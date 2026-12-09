// Archivio completo delle compravendite e del registro del portafoglio, per personaggio, in IndexedDB.
// localStorage tiene solo le ultime FINESTRA voci (lettura veloce, sincrona); qui restano tutte, senza
// limite, aggiunte a ogni lettura da CCP (archiviazione incrementale, deduplicata per ID). Così la
// contabilità non perde gli eventi più vecchi oltre le 10.000 voci. Nessun token: solo questi dati.
import { leggiArchivio, scriviArchivio } from './archivio'
import { unisciPerId } from './letturaStorico'

export const FINESTRA = 10_000 // voci tenute anche in localStorage

export type TipoStorico = 'transazioni' | 'registro'

type Voce = Record<string, unknown>
export const REGOLE_STORICO: Record<TipoStorico, { chiave: string; id: (x: Voce) => number; data: (x: Voce) => string }> = {
  transazioni: { chiave: 'ta.transazioni', id: (x) => Number(x.transaction_id), data: (x) => String(x.date) },
  registro: { chiave: 'ta.registro', id: (x) => Number(x.id), data: (x) => String(x.date) },
}

const chiaveArchivio = (tipo: TipoStorico, characterId: number) => `storico:${tipo}:${characterId}`

/** Le voci archiviate di un personaggio. null se IndexedDB non è disponibile. */
export async function leggiStoricoArchiviato<T>(tipo: TipoStorico, characterId: number): Promise<T[] | null> {
  try {
    const v = await leggiArchivio<T[]>(chiaveArchivio(tipo, characterId))
    return Array.isArray(v) ? v : []
  } catch {
    return null
  }
}

/**
 * Aggiunge le voci all'archivio del personaggio (per ID: niente doppioni) e restituisce l'elenco
 * completo, dal più recente. null se IndexedDB non è disponibile: allora vale solo la finestra.
 */
export async function archivia<T>(tipo: TipoStorico, characterId: number, voci: T[]): Promise<T[] | null> {
  const prima = await leggiStoricoArchiviato<T>(tipo, characterId)
  if (prima === null) return null
  const r = REGOLE_STORICO[tipo] as unknown as { id: (x: T) => number; data: (x: T) => string }
  const tutte = unisciPerId(prima, voci, r.id, r.data)
  if (tutte.length !== prima.length) await scriviArchivio(chiaveArchivio(tipo, characterId), tutte)
  return tutte
}
