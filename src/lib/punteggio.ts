// Algoritmo di scelta della migliore occasione.
//
// Parte dal profitto giornaliero stimato (margine netto × pezzi che puoi fare al giorno)
// e lo moltiplica per un fattore di sconto per ogni rischio. Il risultato, il «profitto
// atteso», è ancora in ISK al giorno: si legge come «quanto ti aspetti davvero di guadagnare
// tenendo conto di tutto». Le occasioni sono ordinate per profitto atteso.
import { PUNTEGGIO as P, TRAPPOLE } from '../config'

export interface Misure {
  profittoStimato: number
  pezziAlGiorno: number
  prezzoAcquisto: number
  prezzoVendita: number
  massimo30: number // prezzo più alto scambiato in 30 giorni
  minimo30: number
  altoTipico: number // mediana dei massimi giornalieri
  variazione7: number
  instabilita: number
  giorniDiMerce: number
  cambiUltimaOra: number
}

export interface Fattore {
  nome: string
  valore: number // tra 0 e 1
  spiegazione: string
}

export interface Punteggio {
  atteso: number
  fattori: Fattore[] // solo quelli che tolgono qualcosa, dal più pesante
}

const limita = (x: number, min: number) => Math.max(min, Math.min(1, x))
const pct = (n: number) => `${Math.round(Math.abs(n) * 100)}%`

export function calcolaPunteggio(m: Misure): Punteggio {
  const fattori: Fattore[] = []
  const aggiungi = (nome: string, valore: number, spiegazione: string) => {
    if (valore < 0.995) fattori.push({ nome, valore, spiegazione })
  }

  // Concorrenza attiva: chi cambia prezzo spesso ti supera e si prende parte delle vendite.
  aggiungi(
    'Concorrenza',
    1 / (1 + m.cambiUltimaOra / P.concorrentiPerDimezzare),
    `${m.cambiUltimaOra} ordini cambiati nell'ultima ora`,
  )

  // Merce già in vendita: più ce n'è, più a lungo aspetti il tuo turno.
  const quotaMerce =
    (m.giorniDiMerce - P.merceSenzaPenalita) / (P.merceGiorniPerMinimo - P.merceSenzaPenalita)
  aggiungi(
    'Merce in vendita',
    limita(1 - quotaMerce * (1 - P.merceFattoreMinimo), P.merceFattoreMinimo),
    `${Math.round(m.giorniDiMerce)} giorni di vendite già in vendita`,
  )

  // Andamento della settimana
  if (m.variazione7 < 0)
    aggiungi(
      'Prezzo in calo',
      limita(1 + P.calo * m.variazione7, P.caloFattoreMinimo),
      `−${pct(m.variazione7)} in 7 giorni`,
    )
  else if (m.variazione7 > P.bollaOltre)
    aggiungi('Possibile bolla', P.bollaFattore, `+${pct(m.variazione7)} in 7 giorni`)

  // Prezzo instabile
  aggiungi(
    'Instabilità',
    limita(
      1 - P.instabilitaPeso * Math.max(0, m.instabilita - P.instabilitaTollerata),
      P.instabilitaFattoreMinimo,
    ),
    `oscilla di circa il ${pct(m.instabilita)} al giorno`,
  )

  // Prezzi fuori dall'abituale
  if (m.prezzoVendita > m.massimo30)
    aggiungi('Vendita troppo cara', P.venditaSopraMassimo, 'sopra il massimo pagato in 30 giorni')
  else if (m.prezzoVendita > m.altoTipico * (1 + TRAPPOLE.sopraMassimiTipici))
    aggiungi('Vendita cara', P.venditaSopraTipico, 'sopra i massimi di un giorno tipico')
  if (m.prezzoAcquisto < m.minimo30)
    aggiungi('Acquisto lento', P.acquistoSottoMinimo, 'sotto il minimo scambiato in 30 giorni')

  // Pochi pezzi al giorno: la stima è meno affidabile
  aggiungi(
    'Stima incerta',
    limita(P.fiduciaMinima + ((1 - P.fiduciaMinima) * m.pezziAlGiorno) / P.pezziPerFiducia, P.fiduciaMinima),
    `solo ${m.pezziAlGiorno} pezzi al giorno`,
  )

  const totale = fattori.reduce((s, f) => s * f.valore, 1)
  return {
    atteso: m.profittoStimato * totale,
    fattori: fattori.sort((a, b) => a.valore - b.valore),
  }
}
