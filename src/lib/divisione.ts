// Come dividere il capitale tra le occasioni: prima quelle che rendono di più per ISK
// investito, mai più di una quota fissa su un oggetto solo, e solo quanti ordini hai liberi.
import type { Occasione } from './occasioni'
import type { Punteggio } from './punteggio'
import { CAPITALE_TRADING, LOGICA_TRADING } from '../config'
import { allocaCapitale, costiGiro, stressGiro, type Esposizione } from './logicaTrading'

export const QUOTA_MASSIMA = CAPITALE_TRADING.quotaOggetto

export interface Parte {
  o: Occasione
  isk: number // da mettere nell'ordine di acquisto, commissione compresa
  pezzi: number
  profitto: number // atteso al giorno, in proporzione ai pezzi
}

export interface Divisione {
  parti: Parte[]
  investito: number
  liberi: number
  profitto: number
  fermatoDagliOrdini: boolean // c'erano altre occasioni ma gli ordini liberi erano finiti
  fermatoDalTempo: boolean // c'erano altre parti ma il tempo di oggi basta per meno oggetti
}

export function dividi(occasioni: { o: Occasione; p: Punteggio }[], capitale: number,
  ordiniLiberi: number | null, esposizioni: Esposizione[] = [], massimoOggetti: number | null = null): Divisione {
  const candidati = occasioni.filter(({ o, p }) => o.valutazioneTrading?.ammissibile && o.tariffeTrading && p.atteso > 0)
  const costo = (o: Occasione, q: number) => costiGiro(o.prezzoAcquisto, o.prezzoVendita, q, o.tariffeTrading!, LOGICA_TRADING)
  const piano = allocaCapitale(candidati.map(({ o, p }) => ({ typeId: o.typeId,
    gruppo: o.categoriaTrading ?? 'unknown', costo: o.investimento / o.pezziAlGiorno,
    quantitaMassima: o.pezziAlGiorno, priorita: p.rendimento,
    costoTotale: (q: number) => costo(o, q).capitaleNecessario,
  })), capitale, esposizioni, ordiniLiberi, CAPITALE_TRADING)
  const tutte: Parte[] = piano.parti.flatMap((x) => {
    const trovato = candidati.find(({ o }) => o.typeId === x.typeId)
    if (!trovato) return []
    const { o, p } = trovato
    const c = costo(o, x.quantita), v = o.valutazioneTrading!
    const giorni = Math.max(LOGICA_TRADING.giorniMinimiPerGiro,
      x.quantita / v.acquistiAlGiornoIpotizzati + x.quantita / v.venditeAlGiornoIpotizzate)
    const stress = stressGiro(c, o.tariffeTrading!, LOGICA_TRADING)
    if (c.netto <= 0 || stress.netto < 0 || c.rendimento < LOGICA_TRADING.margineMinimo) return []
    const scontoRischio = Math.min(1, p.atteso / o.profittoGiornaliero)
    return [{ o, isk: x.capitale, pezzi: x.quantita, profitto: c.netto / giorni * scontoRischio }]
  })
  // Col tempo che hai oggi tengo solo gli oggetti più redditizi: gli ISK degli altri restano liberi,
  // nessun limite di capitale o di ordini viene superato.
  const parti = massimoOggetti === null ? tutte : [...tutte].sort((a, b) => b.profitto - a.profitto).slice(0, massimoOggetti)
  const investito = parti.reduce((s, p) => s + p.isk, 0)
  return {
    parti,
    investito,
    liberi: capitale - investito,
    profitto: parti.reduce((a, x) => a + x.profitto, 0),
    fermatoDalTempo: parti.length < tutte.length,
    fermatoDagliOrdini: ordiniLiberi !== null && candidati.length > Math.floor(ordiniLiberi / CAPITALE_TRADING.slotPerOggetto),
  }
}
