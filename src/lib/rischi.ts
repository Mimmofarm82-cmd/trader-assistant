// Allarme trappole: segnali che un'occasione bella sulla carta potrebbe non esserlo.
import { TRAPPOLE } from '../config'

export interface GiornoStorico {
  data: string
  media: number // prezzo medio degli scambi del giorno
  alto: number // prezzo più alto scambiato nel giorno
  basso: number // prezzo più basso scambiato nel giorno
  volume: number
}

function mediana(v: number[]): number {
  const s = [...v].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export type Gravita = 'attenzione' | 'pericolo'

export interface Segnale {
  gravita: Gravita
  testo: string
}

export type Rischio = 'basso' | 'medio' | 'alto'

export interface Analisi {
  media30: number
  variazione7: number // es. 0.12 = +12% rispetto ai giorni prima
  instabilita: number // coefficiente di variazione dei prezzi medi giornalieri
  massimo30: number
  minimo30: number
  altoTipico: number
  giorniDiMerce: number
  segnali: Segnale[]
}

const pct = (n: number) => `${Math.round(Math.abs(n) * 100)}%`
const breve = (n: number) =>
  new Intl.NumberFormat('it-IT', { notation: 'compact', maximumFractionDigits: 2 }).format(n)

export function analizza(
  storia: GiornoStorico[],
  prezzoAcquisto: number,
  prezzoVendita: number,
  volumeGiornaliero: number,
  merceInVendita: number, // pezzi in vendita in stazione (tutti i venditori)
  concorrentiVendita: number,
): Analisi {
  const medie = storia.map((g) => g.media)
  const media30 = medie.reduce((s, x) => s + x, 0) / Math.max(1, medie.length)
  const ultimi7 = medie.slice(-7)
  const prima = medie.slice(0, -7)
  const m7 = ultimi7.reduce((s, x) => s + x, 0) / Math.max(1, ultimi7.length)
  const mPrima = prima.length ? prima.reduce((s, x) => s + x, 0) / prima.length : m7
  const variazione7 = mPrima > 0 ? m7 / mPrima - 1 : 0
  const scarto = Math.sqrt(medie.reduce((s, x) => s + (x - media30) ** 2, 0) / Math.max(1, medie.length))
  const instabilita = media30 > 0 ? scarto / media30 : 0

  const segnali: Segnale[] = []

  const massimo = Math.max(...storia.map((g) => g.alto))
  const minimo = Math.min(...storia.map((g) => g.basso))
  const altoTipico = mediana(storia.map((g) => g.alto))
  if (prezzoVendita > massimo)
    segnali.push({
      gravita: 'pericolo',
      testo: `Nessuno ha mai pagato così tanto negli ultimi 30 giorni (massimo ${breve(massimo)} ISK): rischi di non vendere.`,
    })
  else if (prezzoVendita > altoTipico * (1 + TRAPPOLE.sopraMassimiTipici))
    segnali.push({
      gravita: 'attenzione',
      testo: `Prezzo di vendita ${pct(prezzoVendita / altoTipico - 1)} sopra i prezzi più alti di un giorno tipico: venderai solo ogni tanto.`,
    })
  if (prezzoAcquisto < minimo)
    segnali.push({
      gravita: 'attenzione',
      testo: `Nessuno ha venduto così in basso negli ultimi 30 giorni (minimo ${breve(minimo)} ISK): il tuo ordine di acquisto potrebbe riempirsi poco.`,
    })

  if (variazione7 <= -TRAPPOLE.variazioneSettimana)
    segnali.push({ gravita: 'pericolo', testo: `Prezzo in calo: −${pct(variazione7)} nell'ultima settimana.` })
  else if (variazione7 >= TRAPPOLE.variazioneSettimana)
    segnali.push({
      gravita: 'attenzione',
      testo: `Prezzo salito del ${pct(variazione7)} in una settimana: può essere una bolla.`,
    })

  if (instabilita > TRAPPOLE.instabilita)
    segnali.push({ gravita: 'attenzione', testo: `Prezzo instabile: oscilla di circa il ${pct(instabilita)} da un giorno all'altro.` })

  const giorniDiMerce = volumeGiornaliero > 0 ? merceInVendita / volumeGiornaliero : Infinity
  if (giorniDiMerce >= TRAPPOLE.giorniDiMercePericolo)
    segnali.push({
      gravita: 'pericolo',
      testo: `Muro di merce: in vendita ci sono ${Math.round(giorniDiMerce)} giorni di vendite. Vendere sarà lentissimo.`,
    })
  else if (giorniDiMerce >= TRAPPOLE.giorniDiMerceAttenzione)
    segnali.push({
      gravita: 'attenzione',
      testo: `In vendita ci sono già ${Math.round(giorniDiMerce)} giorni di merce: vendere sarà lento.`,
    })

  if (concorrentiVendita >= TRAPPOLE.concorrentiMolti)
    segnali.push({ gravita: 'attenzione', testo: `Molta concorrenza: ${concorrentiVendita} venditori in stazione.` })

  return {
    media30,
    variazione7,
    instabilita,
    massimo30: massimo,
    minimo30: minimo,
    altoTipico,
    giorniDiMerce,
    segnali,
  }
}

export function segnaleGuerraPrezzi(cambiUltimaOra: number): Segnale | null {
  if (cambiUltimaOra >= TRAPPOLE.cambiUltimaOraPericolo)
    return {
      gravita: 'pericolo',
      testo: `Guerra dei prezzi: ${cambiUltimaOra} ordini cambiati nell'ultima ora. Verrai superato di continuo.`,
    }
  if (cambiUltimaOra >= TRAPPOLE.cambiUltimaOraAttenzione)
    return {
      gravita: 'attenzione',
      testo: `Concorrenti attivi: ${cambiUltimaOra} ordini cambiati nell'ultima ora.`,
    }
  return null
}

export function livelloRischio(segnali: Segnale[]): Rischio {
  const pericoli = segnali.filter((s) => s.gravita === 'pericolo').length
  const attenzioni = segnali.length - pericoli
  if (pericoli > 0 || attenzioni >= 3) return 'alto'
  if (attenzioni > 0) return 'medio'
  return 'basso'
}
