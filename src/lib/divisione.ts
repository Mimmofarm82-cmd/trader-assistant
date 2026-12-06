// Come dividere il capitale tra le occasioni: l'ottimizzatore (ottimizza.ts) sceglie le quantità
// col profitto al giorno più alto, mai più di una quota fissa su un oggetto o una categoria, e solo
// quanti ordini hai liberi. Il metodo semplice di prima resta come riferimento.
import type { Occasione } from './occasioni'
import type { Punteggio } from './punteggio'
import { CAPITALE_TRADING, LOGICA_TRADING } from '../config'
import { costiGiro, stressGiro, type Esposizione } from './logicaTrading'
import { ottimizzaPortafoglio, type Limite } from './ottimizza'
import { pianoMotore } from './portafoglioMotore'
import { valutazioneCompatibile } from './motoreOccasioni'

export const QUOTA_MASSIMA = CAPITALE_TRADING.quotaOggetto

export interface Parte {
  o: Occasione
  isk: number // da mettere nell'ordine di acquisto, commissione compresa
  pezzi: number
  profitto: number // atteso al giorno, in proporzione ai pezzi
  giorni: number // durata stimata del giro (acquisto + vendita)
  limitatoDa: Limite // cosa ha fermato la quantità
}

export interface Divisione {
  parti: Parte[]
  investito: number
  liberi: number
  profitto: number
  fermatoDagliOrdini: boolean // c'erano altre occasioni ma gli ordini liberi erano finiti
  profittoGreedy: number // il metodo semplice di prima, per confronto
  profittoRiferimento?: number
  profittoFavorevole?: number
  obiettivoMotore?: string
  esatto: boolean // false = «miglior piano trovato» (ricerca interrotta)
  fermatoDalTempo: boolean // c'erano altre parti ma il tempo di oggi basta per meno oggetti
}

export function dividi(occasioni: { o: Occasione; p: Punteggio }[], capitale: number,
  ordiniLiberi: number | null, esposizioni: Esposizione[] = [], massimoOggetti: number | null = null,
  avanza?: (passi: number, massimo: number) => void): Divisione {
  if (occasioni.length && occasioni.every(x=>x.o.motore)) {
    const piano=pianoMotore(occasioni.map(({o})=>({typeId:o.typeId,gruppo:o.categoriaTrading??'unknown',motore:o.motore!})),
      capitale,esposizioni,ordiniLiberi,massimoOggetti,undefined,avanza)
    const parti:Parte[]=piano.parti.map(x=>{
      const trovato=occasioni.find(y=>y.o.typeId===x.typeId)!.o
      const motore={...trovato.motore!,lotto:x.lotto}
      const o={...trovato,motore,valutazioneTrading:valutazioneCompatibile(motore),pezziAlGiorno:x.lotto.quantita,
        investimento:x.lotto.costi.capitaleNecessario,profittoGiornaliero:x.lotto.alGiorno.riferimento,
        profittoAtteso:x.lotto.alGiorno.prudente,margine:x.lotto.costi.rendimento,guadagnoUnitario:x.lotto.costi.netto/x.lotto.quantita}
      return {o,isk:x.lotto.costi.capitaleNecessario,pezzi:x.lotto.quantita,profitto:x.lotto.alGiorno.prudente,
        giorni:x.lotto.giorni.lento,limitatoDa:x.lotto.quantita>=motore.massimo?'volumi':'capitale'}
    })
    return {parti,investito:piano.investito,liberi:capitale-piano.investito,profitto:piano.profitto,
      profittoGreedy:piano.profittoGreedy,esatto:piano.esatto,obiettivoMotore:piano.obiettivo,
      profittoRiferimento:parti.reduce((s,x)=>s+x.o.motore!.lotto!.alGiorno.riferimento,0),
      profittoFavorevole:parti.reduce((s,x)=>s+x.o.motore!.lotto!.alGiorno.favorevole,0),
      fermatoDagliOrdini:ordiniLiberi!==null&&parti.length>=Math.floor(ordiniLiberi/2),
      fermatoDalTempo:massimoOggetti!==null&&parti.length>=massimoOggetti}
  }
  const candidati = occasioni.filter(({ o, p }) => o.valutazioneTrading?.ammissibile && o.tariffeTrading && p.atteso > 0)
  const costo = (o: Occasione, q: number) => costiGiro(o.prezzoAcquisto, o.prezzoVendita, q, o.tariffeTrading!, LOGICA_TRADING)
  // Capitale e profitto al giorno per una quantità, con gli stessi controlli del motore
  const valuta = (o: Occasione, p: Punteggio, q: number) => {
    try {
      const c = costo(o, q), v = o.valutazioneTrading!
      const giorni = Math.max(LOGICA_TRADING.giorniMinimiPerGiro,
        q / v.acquistiAlGiornoIpotizzati + q / v.venditeAlGiornoIpotizzate)
      const stress = stressGiro(c, o.tariffeTrading!, LOGICA_TRADING)
      if (c.netto <= 0 || stress.netto < 0 || c.rendimento < LOGICA_TRADING.margineMinimo) return null
      const scontoRischio = Math.min(1, p.atteso / o.profittoGiornaliero)
      return { capitale: c.capitaleNecessario, profitto: c.netto / giorni * scontoRischio * (p.tempo?.fattore ?? 1), giorni }
    } catch {
      return null
    }
  }
  const piano = ottimizzaPortafoglio(candidati.map(({ o, p }) => ({ typeId: o.typeId,
    gruppo: o.categoriaTrading ?? 'unknown', quantitaMassima: o.pezziAlGiorno,
    valuta: (q: number) => valuta(o, p, q),
    costo: (q: number) => {
      try {
        return costo(o, q).capitaleNecessario
      } catch {
        return null
      }
    },
  })), capitale, esposizioni, ordiniLiberi, CAPITALE_TRADING, massimoOggetti, undefined, avanza)
  const parti: Parte[] = piano.scelte.flatMap((x) => {
    const trovato = candidati.find(({ o }) => o.typeId === x.typeId)
    if (!trovato) return []
    const v = valuta(trovato.o, trovato.p, x.quantita)
    return v ? [{ o: trovato.o, isk: x.capitale, pezzi: x.quantita, profitto: x.profitto, giorni: v.giorni, limitatoDa: x.limitatoDa }] : []
  })
  const investito = parti.reduce((s, p) => s + p.isk, 0)
  const oggettiPossibili = Math.floor((ordiniLiberi ?? 0) / CAPITALE_TRADING.slotPerOggetto)
  return {
    parti,
    investito,
    liberi: capitale - investito,
    profitto: parti.reduce((a, x) => a + x.profitto, 0),
    profittoGreedy: piano.profittoGreedy,
    esatto: piano.esatto,
    fermatoDalTempo: massimoOggetti !== null && parti.length >= massimoOggetti && candidati.length > massimoOggetti,
    fermatoDagliOrdini: ordiniLiberi !== null && candidati.length > oggettiPossibili && parti.length >= oggettiPossibili,
  }
}
