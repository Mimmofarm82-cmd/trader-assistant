// Profitto netto di un periodo, calcolato dallo storico già salvato nel browser (niente rete): serve al
// riquadro del portafoglio in Inizio. Stesso conto della pagina Profitti: per ogni vendita incasso meno
// costo medio d'acquisto (da tutti gli acquisti salvati), poi meno tasse di vendita e commissioni del
// periodo lette dal registro. Una vendita senza costo noto non viene contata come guadagno pieno: lo dico.
import type { Transazione, VoceRegistro } from './profitti'

export interface ProfittoPeriodo {
  netto: number
  vendite: number // transazioni di vendita nel periodo
  senzaCosto: number // vendite di oggetti di cui non ho il prezzo d'acquisto (escluse dal profitto)
}

export function costoMedioPerOggetto(transazioni: Transazione[]): Map<number, number> {
  const acquisti = new Map<number, { pz: number; spesa: number }>()
  for (const x of transazioni)
    if (x.is_buy) {
      const a = acquisti.get(x.type_id) ?? { pz: 0, spesa: 0 }
      a.pz += x.quantity
      a.spesa += x.quantity * x.unit_price
      acquisti.set(x.type_id, a)
    }
  const costi = new Map<number, number>()
  acquisti.forEach((a, id) => a.pz > 0 && costi.set(id, a.spesa / a.pz))
  return costi
}

/** `da`: data ISO da cui contare (compresa). */
export function profittoPeriodo(transazioni: Transazione[], registro: VoceRegistro[], da: string, costi = costoMedioPerOggetto(transazioni)): ProfittoPeriodo {
  let lordo = 0
  let vendite = 0
  let senzaCosto = 0
  for (const x of transazioni) {
    if (x.is_buy || x.date < da) continue
    vendite++
    const c = costi.get(x.type_id)
    if (c === undefined) senzaCosto++
    else lordo += x.quantity * (x.unit_price - c)
  }
  let spese = 0
  for (const v of registro)
    if (v.date >= da && (v.ref_type === 'transaction_tax' || v.ref_type === 'brokers_fee')) spese -= v.amount ?? 0
  return { netto: lordo - spese, vendite, senzaCosto }
}
