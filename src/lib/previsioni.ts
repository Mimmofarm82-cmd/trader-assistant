// Le previsioni del programma sugli oggetti che hai davvero scelto di comprare.
// Tra qualche settimana serviranno a confrontare «previsto» e «guadagnato davvero»
// (scheda Profitti) e a tarare da soli i pesi dell'algoritmo.
import type { NomeProfilo, Obiettivo } from '../config'
import type { Occasione } from './occasioni'
import type { Punteggio } from './punteggio'

export interface Previsione {
  quando: number
  typeId: number
  nome: string
  stazione: number
  profilo: NomeProfilo
  obiettivo: Obiettivo
  prezzoAcquisto: number
  prezzoVendita: number
  pezziAlGiorno: number
  profittoStimato: number
  profittoAtteso: number
  fattori: { chiave: string; valore: number }[]
  misure: Occasione['misure']
}

const CHIAVE = 'ta.previsioni' // localStorage
const MASSIMO = 500

export function leggiPrevisioni(): Previsione[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export function salvaPrevisione(
  o: Occasione,
  p: Punteggio,
  stazione: number,
  profilo: NomeProfilo,
  obiettivo: Obiettivo,
): void {
  const tutte = leggiPrevisioni()
  // Una sola previsione per oggetto ogni 6 ore (copiare due volte non conta doppio)
  const recente = tutte.find((x) => x.typeId === o.typeId && Date.now() - x.quando < 6 * 3_600_000)
  if (recente) return
  tutte.unshift({
    quando: Date.now(),
    typeId: o.typeId,
    nome: o.nome,
    stazione,
    profilo,
    obiettivo,
    prezzoAcquisto: o.prezzoAcquisto,
    prezzoVendita: o.prezzoVendita,
    pezziAlGiorno: o.pezziAlGiorno,
    profittoStimato: o.profittoGiornaliero,
    profittoAtteso: p.atteso,
    fattori: p.fattori.map((f) => ({ chiave: f.chiave, valore: f.valore })),
    misure: o.misure,
  })
  try {
    localStorage.setItem(CHIAVE, JSON.stringify(tutte.slice(0, MASSIMO)))
  } catch {
    /* memoria non disponibile */
  }
}
