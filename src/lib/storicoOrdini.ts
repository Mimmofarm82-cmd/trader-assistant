// Storico degli ordini chiusi (ESI) letto per intero, condiviso da notifiche, acquisti da rivendere e
// apprendimento: nello stesso controllo tutti vedono la stessa risposta di CCP. E registro degli eventi
// già elaborati, così un riempimento produce un solo effetto anche dopo una ricarica o una rilettura.
import { esiGetTutte } from './esi'
import { chiusiValidi, STORICO_NON_LETTO, type StoricoOrdini } from './riconciliaOrdini'

let ultimo: { id: number; quando: number; promessa: Promise<StoricoOrdini> } | null = null

/**
 * Tutte le pagine dello storico degli ordini chiusi. Se una pagina manca o cambia durante la lettura,
 * o CCP non risponde, il risultato è «non letto»: nessuno lo scambia per «l'ordine non c'è».
 * Una lettura riuscita si riusa per un minuto; un errore no.
 */
export function leggiStoricoOrdini(characterId: number): Promise<StoricoOrdini> {
  const adesso = Date.now()
  if (ultimo && ultimo.id === characterId && adesso - ultimo.quando < 60_000) return ultimo.promessa
  const promessa: Promise<StoricoOrdini> = esiGetTutte<unknown>(`/characters/${characterId}/orders/history`, true).then(
    (v) => {
      const chiusi = chiusiValidi(v)
      return chiusi ? { letto: true, chiusi } : STORICO_NON_LETTO
    },
    () => STORICO_NON_LETTO,
  )
  const questa = { id: characterId, quando: adesso, promessa }
  ultimo = questa
  promessa.then((s) => {
    if (!s.letto && ultimo === questa) ultimo = null
  })
  return promessa
}

// ---------- eventi già elaborati ----------

const CHIAVE_EVENTI = 'ta.eventi-ordini'
const GIORNI_EVENTI = 120 // più dello storico di CCP (90 giorni): un evento vecchio non può tornare
const MASSIMO_EVENTI = 5000

function leggiEventi(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE_EVENTI) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, number>) : {}
  } catch {
    return {}
  }
}

/**
 * Tiene solo gli eventi mai elaborati e li segna come elaborati: chi li riceve (popup, notifica,
 * acquisti da rivendere) è l'unico effetto. Lo stesso evento letto di nuovo non passa più.
 */
export function soloNuovi<T>(eventi: T[], id: (e: T) => string, adesso = Date.now()): T[] {
  if (!eventi.length) return eventi
  const visti = leggiEventi()
  const nuovi = eventi.filter((e, i) => !(id(e) in visti) && eventi.findIndex((x) => id(x) === id(e)) === i)
  if (!nuovi.length) return nuovi
  nuovi.forEach((e) => (visti[id(e)] = adesso))
  const tenuti = Object.entries(visti)
    .filter(([, q]) => Number.isFinite(q) && adesso - q < GIORNI_EVENTI * 86_400_000)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MASSIMO_EVENTI)
  try {
    localStorage.setItem(CHIAVE_EVENTI, JSON.stringify(Object.fromEntries(tenuti)))
  } catch {
    /* memoria non disponibile: al peggio un avviso si ripete */
  }
  return nuovi
}
