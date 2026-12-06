// Piano per liberare gli ISK fermi in una merce: mantenere il prezzo, abbassarlo, vendere tutto
// subito o solo una parte. Ogni alternativa mostra pezzi, incasso netto, costi ULTERIORI (le
// commissioni già pagate restano nel risultato storico, non si riaddebitano), utile sul costo dei
// lotti, ISK disponibili subito e tempo stimato come intervallo fra scenari. Funzioni pure.
import type { Liquidazione } from './capitale.ts'
import { costoReinserimento } from './logicaTrading.ts'

export type IdAlternativa = 'mantieni' | 'metti' | 'abbassa' | 'subito' | 'parte'

export interface Alternativa {
  id: IdAlternativa
  prezzo: number | null // prezzo dell'ordine (per «subito» e «parte»: prezzo medio)
  pezzi: number // pezzi che si vendono con questa scelta
  incassoNetto: number // dopo la tassa di vendita
  costiUlteriori: number // commissioni nuove o di modifica (la tassa è già tolta dall'incasso)
  tassa: number
  utile: number // incasso netto − costo dei pezzi venduti − costi ulteriori
  iskSubito: number // ISK che tornano liberi adesso (solo vendendo ai compratori)
  giorni: { min: number; max: number } | null // null = subito; max Infinity = può non vendersi
  restano: { pezzi: number; costo: number } // merce che resta, al costo dei lotti
  incrocia: boolean // il prezzo scelto vende subito ai compratori: non resta un ordine in attesa
  superato: boolean // il tuo ordine attuale non è il più economico
}

export interface DatiLiberare {
  pezzi: number
  costo: number // costo dei pezzi (lotti FIFO)
  ordine: { prezzo: number; rimanenti: number } | null // il tuo ordine di vendita, se c'è
  migliorVendita: number | null // il venditore più economico, escluso te
  migliorAcquisto: number | null // il compratore migliore raggiungibile
  prezzoNuovo: number
  tutto: Liquidazione // curva per tutti i pezzi
  parte: Liquidazione // curva per i pezzi scelti
  broker: number
  tassaVendita: number
  scontoReinserimento: number
  commissioneMinima: number
  scambiGiorno: number | null // vendite al giorno nella regione che vanno ai venditori
  quote: { bassa: number; alta: number } // parte di quegli scambi che prendi tu (scenari prudente e ottimistico)
}

const cent = (n: number) => Math.round(n * 100) / 100

function tempo(pezzi: number, d: DatiLiberare, superato: boolean): { min: number; max: number } | null {
  if (pezzi <= 0) return { min: 0, max: 0 }
  if (d.scambiGiorno === null || d.scambiGiorno <= 0) return { min: Infinity, max: Infinity }
  const min = pezzi / (d.scambiGiorno * d.quote.alta)
  return { min, max: superato ? Infinity : pezzi / (d.scambiGiorno * d.quote.bassa) }
}

export function alternativeLiberare(d: DatiLiberare): Alternativa[] {
  const costoUnit = d.pezzi > 0 ? d.costo / d.pezzi : 0
  const resta = (venduti: number) => ({ pezzi: d.pezzi - venduti, costo: cent(costoUnit * (d.pezzi - venduti)) })
  const fuori: Alternativa[] = []
  const passiva = (id: IdAlternativa, prezzo: number, costiUlteriori: number, superato: boolean): Alternativa => {
    const lordo = prezzo * d.pezzi
    const tassa = cent(lordo * d.tassaVendita)
    const incassoNetto = cent(lordo - tassa)
    return {
      id,
      prezzo,
      pezzi: d.pezzi,
      incassoNetto,
      costiUlteriori: cent(costiUlteriori),
      tassa,
      utile: cent(incassoNetto - d.costo - costiUlteriori),
      iskSubito: 0, // si incassa solo quando qualcuno compra: non è disponibile adesso
      giorni: tempo(d.pezzi, d, superato),
      restano: resta(0),
      incrocia: d.migliorAcquisto !== null && prezzo <= d.migliorAcquisto,
      superato,
    }
  }

  if (d.ordine) {
    fuori.push(passiva('mantieni', d.ordine.prezzo, 0, d.migliorVendita !== null && d.migliorVendita < d.ordine.prezzo))
  } else if (d.migliorVendita !== null) {
    const fee = Math.max(d.commissioneMinima, d.broker * d.migliorVendita * d.pezzi)
    fuori.push(passiva('metti', d.migliorVendita, fee, false))
  }

  if (d.prezzoNuovo > 0 && (!d.ordine || d.prezzoNuovo !== d.ordine.prezzo)) {
    const costo = d.ordine
      ? costoReinserimento(d.ordine.prezzo, d.prezzoNuovo, d.pezzi, d.broker, d.scontoReinserimento, d.commissioneMinima)
      : Math.max(d.commissioneMinima, d.broker * d.prezzoNuovo * d.pezzi)
    fuori.push(passiva('abbassa', d.prezzoNuovo, costo, d.migliorVendita !== null && d.migliorVendita < d.prezzoNuovo))
  }

  const immediata = (id: IdAlternativa, l: Liquidazione): Alternativa => ({
    id,
    prezzo: l.prezzoMedio,
    pezzi: l.vendibili,
    incassoNetto: l.netto,
    costiUlteriori: 0,
    tassa: l.tassa,
    utile: cent(l.netto - costoUnit * l.vendibili),
    iskSubito: l.netto,
    giorni: null,
    restano: resta(l.vendibili),
    incrocia: true,
    superato: false,
  })
  fuori.push(immediata('subito', d.tutto))
  if (d.parte.pezzi > 0 && d.parte.pezzi < d.pezzi) fuori.push(immediata('parte', d.parte))
  return fuori
}
