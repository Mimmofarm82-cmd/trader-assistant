// Algoritmo di scelta della migliore occasione.
//
// Parte dal profitto giornaliero stimato (margine netto × pezzi che puoi fare al giorno)
// e lo moltiplica per un fattore di sconto per ogni rischio. Il risultato, il «profitto
// atteso», è ancora in ISK al giorno: si legge come «quanto ti aspetti davvero di guadagnare
// tenendo conto di tutto». Lo stile di trading (profilo) decide quanto pesa ogni rischio;
// l'obiettivo decide come ordinare: per profitto, per rendimento sul capitale o per poco lavoro.
import {
  INTERVENTI,
  PROFILI,
  PUNTEGGIO as P,
  TRAPPOLE,
  type ChiaveFattore,
  type NomeProfilo,
  type Obiettivo,
} from '../config'

export interface Misure {
  profittoStimato: number
  pezziAlGiorno: number
  investimento: number // ISK necessari per un giro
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
  chiave: ChiaveFattore
  nome: string
  valore: number // tra 0 e 1, già con il peso del profilo
  spiegazione: string
}

export interface Punteggio {
  atteso: number // ISK al giorno
  rendimento: number // profitto atteso / investimento, al giorno
  interventi: number // cambi di prezzo stimati al giorno
  perIntervento: number // ISK per intervento
  fattori: Fattore[] // solo quelli che tolgono qualcosa, dal più pesante
}

const limita = (x: number, min: number) => Math.max(min, Math.min(1, x))
const pct = (n: number) => `${Math.round(Math.abs(n) * 100)}%`

export function calcolaPunteggio(m: Misure, profilo: NomeProfilo = 'equilibrato'): Punteggio {
  const pesi = PROFILI[profilo].pesi
  const fattori: Fattore[] = []
  const aggiungi = (chiave: ChiaveFattore, nome: string, base: number, spiegazione: string) => {
    const valore = Math.pow(base, pesi[chiave])
    if (valore < 0.995) fattori.push({ chiave, nome, valore, spiegazione })
  }

  // Concorrenza attiva: chi cambia prezzo spesso ti supera e si prende parte delle vendite.
  aggiungi(
    'concorrenza',
    'Concorrenza',
    1 / (1 + m.cambiUltimaOra / P.concorrentiPerDimezzare),
    `${m.cambiUltimaOra} ordini cambiati nell'ultima ora`,
  )

  // Merce già in vendita: più ce n'è, più a lungo aspetti il tuo turno.
  const quotaMerce =
    (m.giorniDiMerce - P.merceSenzaPenalita) / (P.merceGiorniPerMinimo - P.merceSenzaPenalita)
  aggiungi(
    'merce',
    'Merce in vendita',
    limita(1 - quotaMerce * (1 - P.merceFattoreMinimo), P.merceFattoreMinimo),
    `${Math.round(m.giorniDiMerce)} giorni di vendite già in vendita`,
  )

  // Andamento della settimana
  if (m.variazione7 < 0)
    aggiungi(
      'calo',
      'Prezzo in calo',
      limita(1 + P.calo * m.variazione7, P.caloFattoreMinimo),
      `−${pct(m.variazione7)} in 7 giorni`,
    )
  else if (m.variazione7 > P.bollaOltre)
    aggiungi('bolla', 'Possibile bolla', P.bollaFattore, `+${pct(m.variazione7)} in 7 giorni`)

  // Prezzo instabile
  aggiungi(
    'instabilita',
    'Instabilità',
    limita(
      1 - P.instabilitaPeso * Math.max(0, m.instabilita - P.instabilitaTollerata),
      P.instabilitaFattoreMinimo,
    ),
    `oscilla di circa il ${pct(m.instabilita)} al giorno`,
  )

  // Prezzi fuori dall'abituale
  if (m.prezzoVendita > m.massimo30)
    aggiungi('venditaCara', 'Vendita troppo cara', P.venditaSopraMassimo, 'sopra il massimo pagato in 30 giorni')
  else if (m.prezzoVendita > m.altoTipico * (1 + TRAPPOLE.sopraMassimiTipici))
    aggiungi('venditaCara', 'Vendita cara', P.venditaSopraTipico, 'sopra i massimi di un giorno tipico')
  if (m.prezzoAcquisto < m.minimo30)
    aggiungi('acquistoLento', 'Acquisto lento', P.acquistoSottoMinimo, 'sotto il minimo scambiato in 30 giorni')

  // Pochi pezzi al giorno: la stima è meno affidabile
  aggiungi(
    'stimaIncerta',
    'Stima incerta',
    limita(P.fiduciaMinima + ((1 - P.fiduciaMinima) * m.pezziAlGiorno) / P.pezziPerFiducia, P.fiduciaMinima),
    `solo ${m.pezziAlGiorno} pezzi al giorno`,
  )

  const atteso = m.profittoStimato * fattori.reduce((s, f) => s * f.valore, 1)
  const interventi = INTERVENTI.base + INTERVENTI.perCambioUltimaOra * m.cambiUltimaOra
  return {
    atteso,
    rendimento: m.investimento > 0 ? atteso / m.investimento : 0,
    interventi,
    perIntervento: atteso / interventi,
    fattori: fattori.sort((a, b) => a.valore - b.valore),
  }
}

/** Il numero con cui ordinare, secondo l'obiettivo scelto. */
export function valorePerObiettivo(p: Punteggio, obiettivo: Obiettivo): number {
  if (obiettivo === 'rendimento') return p.rendimento
  if (obiettivo === 'pocoLavoro') return p.perIntervento
  return p.atteso
}
