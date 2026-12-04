// Come dividere il capitale tra le occasioni: prima quelle che rendono di più per ISK
// investito, mai più di una quota fissa su un oggetto solo, e solo quanti ordini hai liberi.
import type { Occasione } from './occasioni'
import type { Punteggio } from './punteggio'

export const QUOTA_MASSIMA = 0.25 // al massimo un quarto del capitale su un oggetto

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
}

export function dividi(occasioni: { o: Occasione; p: Punteggio }[], capitale: number, ordiniLiberi: number | null): Divisione {
  const massimoOggetti = ordiniLiberi === null ? Infinity : Math.floor(ordiniLiberi / 2) // acquisto + vendita
  let restano = capitale
  const parti: Parte[] = []
  let fermatoDagliOrdini = false
  for (const { o, p } of [...occasioni].sort((a, b) => b.p.rendimento - a.p.rendimento)) {
    if (p.atteso <= 0 || o.pezziAlGiorno <= 0) continue
    if (parti.length >= massimoOggetti) {
      fermatoDagliOrdini = true
      break
    }
    const costoPezzo = o.investimento / o.pezziAlGiorno
    const quota = Math.min(o.investimento, capitale * QUOTA_MASSIMA, restano)
    const pezzi = Math.floor(quota / costoPezzo)
    if (pezzi < 1) continue
    const isk = pezzi * costoPezzo
    restano -= isk
    parti.push({ o, isk, pezzi, profitto: (p.atteso * pezzi) / o.pezziAlGiorno })
  }
  return {
    parti,
    investito: capitale - restano,
    liberi: restano,
    profitto: parti.reduce((a, x) => a + x.profitto, 0),
    fermatoDagliOrdini,
  }
}
