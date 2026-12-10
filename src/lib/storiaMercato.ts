// Storico dei prezzi di CCP per regione e oggetto, condiviso da occasioni ed errori di prezzo. CCP lo aggiorna
// una volta al giorno (verso le 11:05 ora del server): si legge una volta e si tiene in memoria fino ad allora.
// Si tengono solo gli ultimi 33 giorni (al programma ne servono 30): mille oggetti restano leggeri.
import { esiGet, orariEsi } from './esi'

export interface GiornoEsi {
  date: string // AAAA-MM-GG
  average: number
  highest: number
  lowest: number
  volume: number
  order_count: number // compravendite nel giorno
}

const GIORNO = 86_400_000
const GIORNI_TENUTI = 33
const cache = new Map<string, { p: Promise<GiornoEsi[]>; scade: number }>()

function prossimoAggiornamento(adesso: number): number {
  const d = new Date(adesso)
  const oggi = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 11, 5)
  return oggi > adesso ? oggi : oggi + GIORNO
}

/** Gli ultimi 33 giorni di storico; [] per un oggetto che CCP non conosce più. Un errore di rete non resta in memoria. */
export function storiaMercato(regione: number, typeId: number): Promise<GiornoEsi[]> {
  const chiave = `${regione}:${typeId}`
  const c = cache.get(chiave)
  if (c && Date.now() < c.scade) return c.p
  const percorso = `/markets/${regione}/history?type_id=${typeId}`
  const da = new Date(Date.now() - GIORNI_TENUTI * GIORNO).toISOString().slice(0, 10)
  const voce = {
    p: esiGet<GiornoEsi[]>(percorso)
      .catch((e: Error & { stato?: number }) => {
        if (e.stato === 404) return [] as GiornoEsi[]
        throw e
      })
      .then((g) => (Array.isArray(g) ? g.filter((x) => x.date >= da) : [])),
    scade: Infinity,
  }
  cache.set(chiave, voce)
  voce.p.then(
    () => {
      const prossimi = orariEsi(percorso)?.prossimi.getTime() ?? NaN
      voce.scade = Number.isFinite(prossimi) && prossimi > Date.now() ? prossimi : prossimoAggiornamento(Date.now())
    },
    () => {
      if (cache.get(chiave) === voce) cache.delete(chiave)
    },
  )
  return voce.p
}

/** Quando scade in memoria lo storico di un oggetto già letto (ms), o null. */
export function scadenzaStoria(regione: number, typeId: number): number | null {
  const s = cache.get(`${regione}:${typeId}`)?.scade
  return s !== undefined && Number.isFinite(s) ? s : null
}
