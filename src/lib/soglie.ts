// Consigli con condizioni precise (T8): le soglie vengono dal motore (costiGiro e stressGiro),
// con commissioni minime, modifiche e ribasso di prova, NON da testo libero. Ogni soglia cambia una
// sola variabile e tiene ferme le altre; il prezzo è arrotondato ai tick del gioco e ricontrollato.
// Una soglia dice quando il trade rispetta gli obiettivi, non che qualcuno accetterà quel prezzo.
import { costiGiro, stressGiro, type ParametriTrading, type TariffeTrading } from './logicaTrading.ts'
import { prezzoAlTick } from './prezzi.ts'

export interface DatiSoglie {
  acquisto: number
  vendita: number
  quantita: number
  tasse: TariffeTrading
  p: ParametriTrading
  budget: number
  quantitaMassimaFlusso: number | null // pezzi che lo scenario dei volumi permette in un giro
}

export type Vincolo = 'margine' | 'stress' | 'budget' | 'flusso' | 'nessuna-soluzione'

export interface Soglie {
  acquistoMassimo: number | null // compra al massimo a questo prezzo (vendita e quantità uguali)
  venditaMinima: number | null // vendi almeno a questo prezzo (acquisto e quantità uguali)
  quantitaMinima: number | null // sotto questa le commissioni minime mangiano il margine
  quantitaMassima: number // con budget e scenario dei volumi
  limiteQuantita: 'budget' | 'flusso'
  vincoloAcquisto: Vincolo | null // se non c'è soluzione: cosa la impedisce
  vincoloVendita: Vincolo | null
}

/** Il giro rispetta margine minimo e prova di ribasso? Se no, quale dei due manca. */
export function controllaGiro(acquisto: number, vendita: number, q: number, tasse: TariffeTrading, p: ParametriTrading): Vincolo | null {
  try {
    const c = costiGiro(acquisto, vendita, q, tasse, p)
    if (c.netto <= 0 || c.rendimento < p.margineMinimo) return 'margine'
    if (stressGiro(c, tasse, p).netto < 0) return 'stress'
    return null
  } catch {
    return 'nessuna-soluzione'
  }
}

const ITERAZIONI = 60

export function calcolaSoglie(d: DatiSoglie): Soglie {
  const ok = (a: number, v: number, q: number) => controllaGiro(a, v, q, d.tasse, d.p) === null

  // Acquisto massimo: più alto è l'acquisto, peggio è. Ricerca binaria, poi tick verso il basso.
  let acquistoMassimo: number | null = null
  let vincoloAcquisto: Vincolo | null = null
  if (ok(0.01, d.vendita, d.quantita)) {
    let lo = 0.01, hi = d.vendita
    for (let i = 0; i < ITERAZIONI; i++) {
      const m = (lo + hi) / 2
      if (ok(m, d.vendita, d.quantita)) lo = m
      else hi = m
    }
    let a = prezzoAlTick(lo, 'giu')
    while (a > 0.01 && !ok(a, d.vendita, d.quantita)) a = prezzoAlTick(a - 0.01 * Math.max(1, a / 1000), 'giu')
    acquistoMassimo = ok(a, d.vendita, d.quantita) ? a : null
  }
  if (acquistoMassimo === null) vincoloAcquisto = controllaGiro(0.01, d.vendita, d.quantita, d.tasse, d.p) ?? 'nessuna-soluzione'

  // Vendita minima: più alta è la vendita, meglio è. Limite alto generoso, poi tick verso l'alto.
  let venditaMinima: number | null = null
  let vincoloVendita: Vincolo | null = null
  const tetto = d.acquisto * 100
  if (ok(d.acquisto, tetto, d.quantita)) {
    let lo = d.acquisto, hi = tetto
    for (let i = 0; i < ITERAZIONI; i++) {
      const m = (lo + hi) / 2
      if (ok(d.acquisto, m, d.quantita)) hi = m
      else lo = m
    }
    let v = prezzoAlTick(hi, 'su')
    for (let i = 0; i < 20 && !ok(d.acquisto, v, d.quantita); i++) v = prezzoAlTick(v * 1.0001 + 0.01, 'su')
    venditaMinima = ok(d.acquisto, v, d.quantita) ? v : null
  }
  if (venditaMinima === null) vincoloVendita = 'nessuna-soluzione'

  // Quantità massima: budget (con le commissioni) e scenario dei volumi
  let qBudget = 0
  let hiQ = Math.floor(d.budget / d.acquisto)
  let loQ = 0
  while (loQ < hiQ) {
    const q = loQ + Math.ceil((hiQ - loQ) / 2)
    let costo = Infinity
    try {
      costo = costiGiro(d.acquisto, d.vendita, q, d.tasse, d.p).capitaleNecessario
    } catch {
      /* fuori scala */
    }
    if (costo <= d.budget) loQ = q
    else hiQ = q - 1
  }
  qBudget = loQ
  const flusso = d.quantitaMassimaFlusso === null ? Infinity : Math.floor(d.quantitaMassimaFlusso)
  const quantitaMassima = Math.max(0, Math.min(qBudget, flusso))
  const limiteQuantita = flusso < qBudget ? 'flusso' : 'budget'

  // Quantità minima: la commissione minima pesa di più sui giri piccoli. Il rendimento cresce con la
  // quantità finché la commissione minima conta, poi resta costante: basta cercare il primo che passa.
  let quantitaMinima: number | null = null
  if (quantitaMassima >= 1 && ok(d.acquisto, d.vendita, quantitaMassima)) {
    let lo = 1, hi = quantitaMassima
    while (lo < hi) {
      const q = Math.floor((lo + hi) / 2)
      if (ok(d.acquisto, d.vendita, q)) hi = q
      else lo = q + 1
    }
    quantitaMinima = lo
  }

  return { acquistoMassimo, venditaMinima, quantitaMinima, quantitaMassima, limiteQuantita, vincoloAcquisto, vincoloVendita }
}

/** Prezzo di vendita sotto cui la merce va in perdita sul costo dei lotti (costi ulteriori compresi). */
export function prezzoDiPareggio(costo: number, pezzi: number, tassaVendita: number, costiUlteriori = 0): number | null {
  if (!(pezzi > 0) || !(tassaVendita < 1)) return null
  let v = prezzoAlTick((costo + costiUlteriori) / (pezzi * (1 - tassaVendita)), 'su')
  while (v * pezzi * (1 - tassaVendita) < costo + costiUlteriori - 1e-6) v = prezzoAlTick(v * 1.0001 + 0.01, 'su')
  return v
}
