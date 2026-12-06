// Algoritmo di scelta della migliore occasione.
//
// Parte dal profitto giornaliero stimato (margine netto × pezzi che puoi fare al giorno)
// e lo moltiplica per un fattore di sconto per ogni rischio. Il risultato, il «profitto
// atteso», è ancora in ISK al giorno: è una classifica euristica di scenari,
// NON un valore atteso statistico calibrato. Lo stile di trading decide il peso dei rischi;
// l'obiettivo decide come ordinare: per profitto, per rendimento sul capitale o per poco lavoro.
import {
  ESPERIENZA,
  INTERVENTI,
  PROFILI,
  PUNTEGGIO as P,
  TRAPPOLE,
  type ChiaveFattore,
  type NomeProfilo,
  type Obiettivo,
} from '../config'
import { formattaBreve } from './esi'
import type { Esperienza } from './esperienza'
import type { Adattamento } from './tempoTrading'
import type { Spiegazione } from './strategie'
import { t } from './lingua'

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
  bonus: { valore: number; spiegazione: string } | null // ci hai già guadagnato: sale in classifica
  tempo?: Adattamento // «Poco lavoro»: quanto del profitto resta con il tuo tempo e i tuoi accessi
  strategia?: { nome: string; spiegazioni: Spiegazione[] } // perché la strategia attiva l'ha tenuta
}

const limita = (x: number, min: number) => Math.max(min, Math.min(1, x))
const pct = (n: number) => `${Math.round(Math.abs(n) * 100)}%`

export function calcolaPunteggio(
  m: Misure,
  profilo: NomeProfilo = 'equilibrato',
  esperienza?: Esperienza, // com'è andata con le tue compravendite di questo oggetto
): Punteggio {
  const pesi = PROFILI[profilo].pesi
  const fattori: Fattore[] = []
  const aggiungi = (chiave: ChiaveFattore, nome: string, base: number, spiegazione: string) => {
    const valore = Math.pow(base, pesi[chiave])
    if (valore < 0.995) fattori.push({ chiave, nome, valore, spiegazione })
  }

  // Concorrenza attiva: chi cambia prezzo spesso ti supera e si prende parte delle vendite.
  aggiungi(
    'concorrenza',
    t('Concorrenza'),
    1 / (1 + m.cambiUltimaOra / P.concorrentiPerDimezzare),
    t("{n} ordini cambiati nell'ultima ora", { n: m.cambiUltimaOra }),
  )

  // Merce già in vendita: più ce n'è, più a lungo aspetti il tuo turno.
  const quotaMerce =
    (m.giorniDiMerce - P.merceSenzaPenalita) / (P.merceGiorniPerMinimo - P.merceSenzaPenalita)
  aggiungi(
    'merce',
    t('Merce in vendita'),
    limita(1 - quotaMerce * (1 - P.merceFattoreMinimo), P.merceFattoreMinimo),
    t('{n} giorni di vendite già in vendita', { n: Math.round(m.giorniDiMerce) }),
  )

  // Andamento della settimana
  if (m.variazione7 < 0)
    aggiungi(
      'calo',
      t('Prezzo in calo'),
      limita(1 + P.calo * m.variazione7, P.caloFattoreMinimo),
      t('−{pct} in 7 giorni', { pct: pct(m.variazione7) }),
    )
  else if (m.variazione7 > P.bollaOltre)
    aggiungi('bolla', t('Possibile bolla'), P.bollaFattore, t('+{pct} in 7 giorni', { pct: pct(m.variazione7) }))

  // Prezzo instabile
  aggiungi(
    'instabilita',
    t('Instabilità'),
    limita(
      1 - P.instabilitaPeso * Math.max(0, m.instabilita - P.instabilitaTollerata),
      P.instabilitaFattoreMinimo,
    ),
    t('oscilla di circa il {pct} al giorno', { pct: pct(m.instabilita) }),
  )

  // Prezzi fuori dall'abituale
  if (m.prezzoVendita > m.massimo30)
    aggiungi('venditaCara', t('Vendita troppo cara'), P.venditaSopraMassimo, t('sopra il massimo pagato in 30 giorni'))
  else if (m.prezzoVendita > m.altoTipico * (1 + TRAPPOLE.sopraMassimiTipici))
    aggiungi('venditaCara', t('Vendita cara'), P.venditaSopraTipico, t('sopra i massimi di un giorno tipico'))
  if (m.prezzoAcquisto < m.minimo30)
    aggiungi('acquistoLento', t('Acquisto lento'), P.acquistoSottoMinimo, t('sotto il minimo scambiato in 30 giorni'))

  // Pochi pezzi al giorno: la stima è meno affidabile
  aggiungi(
    'stimaIncerta',
    t('Stima incerta'),
    limita(P.fiduciaMinima + ((1 - P.fiduciaMinima) * m.pezziAlGiorno) / P.pezziPerFiducia, P.fiduciaMinima),
    t('solo {n} pezzi al giorno', { n: m.pezziAlGiorno }),
  )

  // I tuoi affari: con abbastanza vendite, se ci hai perso scende, se ci hai guadagnato sale
  let bonus: Punteggio['bonus'] = null
  if (esperienza && esperienza.vendite >= ESPERIENZA.venditeMinime) {
    if (esperienza.netto < 0)
      aggiungi(
        'esperienza',
        t('I tuoi affari'),
        ESPERIENZA.perditaFattore,
        t('ci hai perso {isk} ISK in {n} vendite', { isk: formattaBreve(-esperienza.netto), n: esperienza.vendite }),
      )
    else if (esperienza.netto > 0)
      bonus = {
        valore: 1 + ESPERIENZA.bonus,
        spiegazione: t('ci hai guadagnato {isk} ISK in {n} vendite', { isk: formattaBreve(esperienza.netto), n: esperienza.vendite }),
      }
  }

  const atteso = m.profittoStimato * fattori.reduce((s, f) => s * f.valore, 1) * (bonus?.valore ?? 1)
  const interventi = INTERVENTI.base + INTERVENTI.perCambioUltimaOra * m.cambiUltimaOra
  return {
    atteso,
    rendimento: m.investimento > 0 ? atteso / m.investimento : 0,
    interventi,
    perIntervento: atteso / interventi,
    fattori: fattori.sort((a, b) => a.valore - b.valore),
    bonus,
  }
}

/** Il numero con cui ordinare, secondo l'obiettivo scelto. */
export function valorePerObiettivo(p: Punteggio, obiettivo: Obiettivo): number {
  if (obiettivo === 'rendimento') return p.rendimento
  // Poco lavoro: profitto atteso tenendo conto dei cambi di prezzo che riesci davvero a fare
  if (obiettivo === 'pocoLavoro') return p.tempo ? p.atteso * p.tempo.fattore : p.perIntervento
  return p.atteso
}
