// Ricerca delle occasioni, la scelta dei candidati (puro, senza rete): quali oggetti meritano lo storico e gli
// ordini veri di CCP. Prima i più attivi in stazione (più ordini su entrambi i lati: misurato su Jita il
// 10/12/2026, prevede gli scambi al giorno meglio di margine e prezzo); poi, fra quelli che lo storico conferma
// scambiati spesso, i più scambiati. (Prima di sera del 10/12/2026 si sceglievano quelli che fanno girare più
// ISK: restavano fuori oggetti da 600 scambi al giorno ma economici.)
import { prezzoSopra, prezzoSotto } from './prezzi.ts'

interface LatoRiassunto {
  max?: string
  min?: string
  orderCount?: string
  volume?: string
}
export type RiassuntoStazione = Record<string, { buy?: LatoRiassunto; sell?: LatoRiassunto }>

export interface Preliminare {
  typeId: number
  acquisto: number // un tick sopra il miglior compratore (Fuzzwork: può avere mezz'ora)
  vendita: number // un tick sotto il miglior venditore
  margine: number // netto, dopo tasse e commissioni
  liquidita: number // pezzi in vendita in stazione
  isk: number // ISK che il book può far girare
  ordini: number // ordini in stazione, acquisto + vendita
}

export interface OpzioniPreliminari {
  impegnati: ReadonlySet<number> // oggetti con tuoi ordini già aperti
  perNome: boolean // ricerca per nome: niente prefiltro sui prezzi
  margineMassimo: number
}

/** Dal riassunto della stazione: chi ha prezzi da station trading (comprare sotto, rivendere sopra con margine). */
export function preliminari(
  prezzi: RiassuntoStazione,
  tasse: { vendita: number; broker: number },
  budget: number,
  o: OpzioniPreliminari,
  scarta: (motivo: string) => void,
): Preliminare[] {
  return Object.entries(prezzi).flatMap(([id, p]) => {
    const typeId = Number(id),
      buy = Number(p.buy?.max),
      sell = Number(p.sell?.min)
    if (o.impegnati.has(typeId)) {
      scarta('esposizione')
      return []
    }
    if (!(buy > 0 && sell > buy) || !Number.isFinite(buy + sell)) {
      scarta('quotazioni')
      return []
    }
    const acquisto = prezzoSopra(buy),
      vendita = prezzoSotto(sell)
    const margine = (vendita * (1 - tasse.vendita - tasse.broker) - acquisto * (1 + tasse.broker)) / (acquisto * (1 + tasse.broker))
    // Prefiltro largo: soltanto prezzi incrociati e un margine già negativo. Il book decide dopo.
    if (!o.perNome && (vendita <= acquisto || margine <= 0 || acquisto > budget)) {
      scarta('prefiltro')
      return []
    }
    const liquidita = Math.max(0, Number(p.sell?.volume) || 0)
    const isk = Math.min(margine, o.margineMassimo) * acquisto * Math.min(liquidita, Math.max(0, Number(p.buy?.volume) || 0))
    const ordini = (Number(p.buy?.orderCount) || 0) + (Number(p.sell?.orderCount) || 0)
    return [{ typeId, acquisto, vendita, margine, liquidita, isk, ordini }]
  })
}

/**
 * Scambi al giorno minimi per questa ricerca: la soglia normale se almeno `oggetti` oggetti la raggiungono (gli
 * hub grandi), altrimenti quanto basta a far entrare i `oggetti` più scambiati, mai sotto la minima.
 */
export function sogliaScambi(scambi: readonly number[], normale: number, minima: number, oggetti: number): number {
  const ordinati = scambi.filter(Number.isFinite).sort((a, b) => b - a)
  return Math.max(minima, Math.min(normale, Math.floor(ordinati[oggetti-1] ?? 0)))
}

export interface Frequente {
  p: Preliminare
  scambi: number // compravendite al giorno nella regione (storico di CCP)
  valore: number // ISK al giorno possibili (potenziale)
}

/** I più scambiati per primi; a parità chi può far girare più ISK al giorno. */
export function perScambi(f: readonly Frequente[]): Frequente[] {
  return [...f].sort((a, b) => b.scambi - a.scambi || b.valore - a.valore || a.p.typeId - b.p.typeId)
}

/** I più attivi in stazione per primi: a loro si legge lo storico. */
export function perAttivita(p: readonly Preliminare[]): Preliminare[] {
  return [...p].sort((a, b) => b.ordini - a.ordini || b.isk - a.isk || a.typeId - b.typeId)
}

/**
 * ISK che un oggetto scambiato spesso può far girare in un giorno: margine × prezzo × i pezzi che prendi
 * (una quota dei pezzi scambiati nella regione), senza superare il capitale per oggetto. Solo per l'ordine dei
 * controlli: il profitto vero lo calcola il motore con gli ordini veri.
 */
export function potenziale(p: Preliminare, pezziAlGiorno: number, quota: number, budget: number, margineMassimo: number): number {
  const pezzi = Math.min(pezziAlGiorno * quota, budget / p.acquisto)
  return Math.min(p.margine, margineMassimo) * p.acquisto * Math.max(0, pezzi)
}
