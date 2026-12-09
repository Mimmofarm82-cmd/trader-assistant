// Controllo finale del piano sugli ordini veri: per ogni materiale da comprare, gli ordini di vendita che
// ci sono adesso nella stazione dell'hub (ESI, pubblici), il prezzo limite da accettare, quanti pezzi ci
// sono davvero e quanti mancano, e quanto costa davvero rispetto alla stima del piano.
// E il confronto del preventivo del lavoro con il «Total job cost» che il giocatore legge nel gioco.
// Comprare lo fa sempre il giocatore nel gioco: qui si legge soltanto.
import type { Hub } from '../config'
import { esiGetTutte } from './esi'
import { inParallelo } from './mercato'

export interface OrdineVendita {
  order_id: number
  type_id: number
  location_id: number
  price: number
  volume_remain: number
  is_buy_order: boolean
}

export interface RigaVerifica {
  id: number
  quantita: number // pezzi da comprare secondo il piano
  stimato: number | null // costo stimato dal piano (null se il piano non ha un prezzo)
  disponibili: number // pezzi in vendita adesso nella stazione
  coperti: number // pezzi che si possono comprare (al massimo quelli che servono)
  mancano: number // pezzi che nessuno vende lì adesso
  costoVero: number | null // comprando dai venditori più economici (null se nessuno vende)
  prezzoLimite: number | null // il prezzo più alto da accettare per avere i pezzi coperti
  ordini: number // ordini di vendita usati
}

/** Un materiale contro gli ordini di vendita della stazione: dal più economico, fino ai pezzi che servono. Pura. */
export function verificaRiga(id: number, quantita: number, stimato: number | null, ordini: OrdineVendita[], stazione: number): RigaVerifica {
  const qui = ordini
    .filter((o) => o.type_id === id && o.location_id === stazione && !o.is_buy_order && o.volume_remain > 0)
    .sort((a, b) => a.price - b.price || a.order_id - b.order_id)
  let resto = quantita
  let costo = 0
  let limite: number | null = null
  let usati = 0
  for (const o of qui) {
    if (resto <= 0) break
    const q = Math.min(resto, o.volume_remain)
    costo += q * o.price
    limite = o.price
    resto -= q
    usati++
  }
  const coperti = quantita - resto
  return {
    id,
    quantita,
    stimato,
    disponibili: qui.reduce((s, o) => s + o.volume_remain, 0),
    coperti,
    mancano: resto,
    costoVero: coperti > 0 ? costo : null,
    prezzoLimite: limite,
    ordini: usati,
  }
}

export interface VerificaAcquisti {
  righe: RigaVerifica[]
  ora: number
  totaleVero: number // costo vero dei pezzi coperti
  totaleStimato: number // stima del piano per gli stessi oggetti
  incompleti: number // oggetti con pezzi che nessuno vende
  cassaVera: number // cassa impegnata dal piano rifatta con il costo vero degli acquisti
  basta: boolean // la cassa disponibile copre la cassa vera (e tutti i pezzi si trovano)
}

/** I totali della verifica: la cassa del piano rifatta con i costi veri. Pura. */
export function riassumiVerifica(righe: RigaVerifica[], cassaImpegnata: number, cassa: number, ora: number): VerificaAcquisti {
  const totaleVero = righe.reduce((s, r) => s + (r.costoVero ?? 0), 0)
  const totaleStimato = righe.reduce((s, r) => s + (r.stimato ?? 0), 0)
  const incompleti = righe.filter((r) => r.mancano > 0).length
  const cassaVera = cassaImpegnata - totaleStimato + totaleVero
  return { righe, ora, totaleVero, totaleStimato, incompleti, cassaVera, basta: incompleti === 0 && cassaVera <= cassa }
}

/** Legge gli ordini di vendita dell'hub per ogni oggetto da comprare e fa la verifica. */
export async function verificaAcquisti(
  hub: Hub,
  acquisti: { id: number; quantita: number; stimato: number | null }[],
  cassaImpegnata: number,
  cassa: number,
): Promise<VerificaAcquisti> {
  const righe: RigaVerifica[] = []
  await inParallelo(acquisti, 6, async (a) => {
    const ordini = await esiGetTutte<OrdineVendita>(`/markets/${hub.regione}/orders?type_id=${a.id}&order_type=sell`)
    righe.push(verificaRiga(a.id, a.quantita, a.stimato, ordini, hub.stazione))
  })
  const ordine = new Map(acquisti.map((a, i) => [a.id, i]))
  righe.sort((a, b) => (ordine.get(a.id) ?? 0) - (ordine.get(b.id) ?? 0))
  return riassumiVerifica(righe, cassaImpegnata, cassa, Date.now())
}

// ---------- preventivo del lavoro contro il gioco ----------

/**
 * Un importo in ISK scritto come lo mostra il gioco, in italiano o in inglese («1.234.567,89», «1,234,567.89»,
 * «1 234 567 ISK»). Con un solo separatore seguito da esattamente 3 cifre è quello delle migliaia. null se non è
 * un numero. Pura.
 */
export function leggiIsk(testo: string): number | null {
  const s = testo.replace(/isk/gi, '').replace(/[\s\u00a0\u202f']/g, '')
  if (!/^\d[\d.,]*$/.test(s)) return null
  const punti = (s.match(/\./g) ?? []).length
  const virgole = (s.match(/,/g) ?? []).length
  let n: string
  if (punti && virgole) {
    const decimale = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ','
    n = s.split(decimale === '.' ? ',' : '.').join('').replace(',', '.')
  } else if (punti + virgole === 0) n = s
  else {
    const sep = punti ? '.' : ','
    const parti = s.split(sep)
    const migliaia = parti.length > 2 || parti[1].length === 3
    n = migliaia ? parti.join('') : parti.join('.')
  }
  const x = Number(n)
  return Number.isFinite(x) ? x : null
}

export interface ConfrontoPreventivo {
  esito: 'corrisponde' | 'diverso'
  differenza: number // gioco − calcolato
  relativa: number // differenza / gioco
}

/**
 * Il costo del lavoro calcolato contro il «Total job cost» letto nel gioco. Corrisponde se la differenza
 * sta nell'arrotondamento: 1 ISK per lavoro. Pura.
 */
export function confrontaPreventivo(calcolato: number, gioco: number, lavori = 1): ConfrontoPreventivo {
  const differenza = gioco - calcolato
  return {
    esito: Math.abs(differenza) <= Math.max(1, lavori) ? 'corrisponde' : 'diverso',
    differenza,
    relativa: gioco !== 0 ? differenza / gioco : 0,
  }
}
