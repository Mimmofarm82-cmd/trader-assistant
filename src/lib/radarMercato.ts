// Radar dei cambiamenti di mercato nel browser: sceglie gli oggetti che ti riguardano (merce che
// hai, ordini aperti, preferiti), legge storico e book da CCP rispettando la cache, salva le
// fotografie in questo browser e usa radar.ts per i conti. Un errore di CCP resta un errore: non
// diventa un movimento di mercato.
import { RADAR, type Hub } from '../config'
import { esiGet, esiGetTutte } from './esi'
import { costruisciLotti } from './lotti'
import { ultimiOrdini } from './mieiOrdini'
import { leggiOrigini } from './origini'
import { leggiPreferiti } from './preferiti'
import { transazioniSalvate } from './profitti'
import { aggiungiFoto, analizzaBook, analizzaStorico, nuoviAvvisi, type Esito, type FotoBook, type GiornoStorico, type Segnale } from './radar'
import { segnalaScrittura } from './spazio'

const CHIAVE_FOTO = 'ta.radar-foto'
const CHIAVE_AVVISI = 'ta.radar-avvisi'

export type Perche = 'merce' | 'ordine' | 'preferito'

export interface RigaRadar {
  typeId: number
  perche: Perche
  peso: number // ISK in gioco (costo della merce o valore degli ordini); 0 per i preferiti
  storico: Esito | { valutabile: false; motivo: 'errore' }
  book: Esito | { valutabile: false; motivo: 'errore' }
  nuovi: Segnale[] // segnali non ancora avvisati
}

function leggi<T>(k: string, vuoto: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(k) ?? 'null')
    return v && typeof v === 'object' ? (v as T) : vuoto
  } catch {
    return vuoto
  }
}
function scrivi(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch (e) {
    segnalaScrittura(k, e) // le fotografie di questo giro si perdono
  }
}

/** Gli oggetti da tenere d'occhio, dal più importante: merce in magazzino, ordini aperti, preferiti. */
export function oggettiDaControllare(): { typeId: number; perche: Perche; peso: number }[] {
  const m = new Map<number, { typeId: number; perche: Perche; peso: number }>()
  const aggiungi = (typeId: number, perche: Perche, peso: number) => {
    const x = m.get(typeId)
    if (!x) m.set(typeId, { typeId, perche, peso })
    else x.peso += peso
  }
  for (const l of costruisciLotti(transazioniSalvate(), [], leggiOrigini()).lotti)
    if (l.quantitaResidua > 0 && l.costoResiduo) aggiungi(l.typeId, 'merce', l.costoResiduo)
  for (const o of ultimiOrdini()?.ordini ?? []) aggiungi(o.typeId, 'ordine', o.prezzo * o.rimanenti)
  for (const id of leggiPreferiti().ids) aggiungi(id, 'preferito', 0)
  const ordine: Record<Perche, number> = { merce: 0, ordine: 1, preferito: 2 }
  return [...m.values()].sort((a, b) => ordine[a.perche] - ordine[b.perche] || b.peso - a.peso).slice(0, RADAR.oggettiMassimi)
}

interface OrdineRegione {
  type_id: number
  location_id: number
  price: number
  is_buy_order: boolean
}

export async function controllaRadar(hub: Hub, aggiorna?: (fatti: number, totale: number) => void): Promise<RigaRadar[]> {
  const oggetti = oggettiDaControllare()
  const fotoTutte = leggi<Record<string, FotoBook[]>>(CHIAVE_FOTO, {})
  const righe: RigaRadar[] = []
  const ora = Date.now()
  let fatti = 0
  for (const o of oggetti) {
    let storico: RigaRadar['storico']
    try {
      const s = await esiGet<GiornoStorico[]>(`/markets/${hub.regione}/history?type_id=${o.typeId}`)
      storico = analizzaStorico(s, ora, RADAR)
    } catch {
      storico = { valutabile: false, motivo: 'errore' }
    }
    let book: RigaRadar['book']
    const k = `${hub.stazione}:${o.typeId}`
    try {
      const ordini = await esiGetTutte<OrdineRegione>(`/markets/${hub.regione}/orders?type_id=${o.typeId}`)
      const qui = ordini.filter((x) => x.location_id === hub.stazione)
      const vendite = qui.filter((x) => !x.is_buy_order).map((x) => x.price)
      const acquisti = qui.filter((x) => x.is_buy_order).map((x) => x.price)
      fotoTutte[k] = aggiungiFoto(fotoTutte[k] ?? [], {
        quando: ora,
        venditori: vendite.length,
        compratori: acquisti.length,
        migliorVendita: vendite.length ? Math.min(...vendite) : null,
        migliorAcquisto: acquisti.length ? Math.max(...acquisti) : null,
      }, RADAR)
      book = analizzaBook(fotoTutte[k], RADAR)
    } catch {
      book = { valutabile: false, motivo: 'errore' } // nessuna fotografia: un errore non è un cambiamento
    }
    righe.push({ ...o, storico, book, nuovi: [] })
    aggiorna?.(++fatti, oggetti.length)
  }
  scrivi(CHIAVE_FOTO, fotoTutte)
  const segnali = righe.flatMap((r) =>
    [...(r.storico.valutabile ? r.storico.segnali : []), ...(r.book.valutabile ? r.book.segnali : [])].map((s) => ({ typeId: r.typeId, s })),
  )
  const { nuovi, avvisati } = nuoviAvvisi(segnali, leggi<Record<string, number>>(CHIAVE_AVVISI, {}), ora, RADAR)
  scrivi(CHIAVE_AVVISI, avvisati)
  for (const n of nuovi) righe.find((r) => r.typeId === n.typeId)?.nuovi.push(n.s)
  return righe
}
