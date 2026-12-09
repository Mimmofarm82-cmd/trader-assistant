// Profitto netto di un periodo, calcolato dallo storico già salvato nel browser (niente rete): serve al
// riquadro del portafoglio in Inizio, alla pagina Profitti e al Piano di crescita, che leggono lo stesso
// risultato. Metodo: registro cronologico FIFO (lotti.ts, contabilita.ts).
// - Ogni vendita del periodo consuma solo pezzi comprati prima di lei: un acquisto successivo non cambia
//   il suo profitto.
// - I pezzi senza un acquisto documentato restano «senza costo»: il loro incasso non è profitto di
//   trading (va con l'origine dichiarata: estratto, prodotto, dono, sconosciuta).
// - Tasse di vendita: quelle attribuite ai pezzi coperti stanno con la vendita; tasse senza riferimento e
//   commissioni del broker si contano una volta sola, nel periodo in cui le paghi. Le commissioni
//   pagate oggi possono riguardare ordini ancora aperti: sono un costo del periodo, non del lotto.
import { costruisciLotti, type Contabilita, type OrigineDichiarata } from './lotti.ts'
import type { Transazione, VoceRegistro } from './profitti'

export interface ProfittoPeriodo {
  netto: number // lordo − tasse − commissioni del periodo
  lordo: number // incasso − costo FIFO dei pezzi coperti venduti nel periodo
  tasse: number // tasse di vendita dei pezzi coperti + tasse senza riferimento pagate nel periodo
  commissioni: number // commissioni del broker pagate nel periodo (anche per ordini ancora aperti)
  incasso: number // incasso di tutte le vendite del periodo
  vendite: number // transazioni di vendita nel periodo
  senzaCosto: number // vendite con almeno un pezzo senza acquisto documentato (quei pezzi non sono contati)
  pezziSenzaCosto: number
  ricavoSenzaCosto: Record<OrigineDichiarata, number> // incasso − tasse dei pezzi senza costo, per origine
  tassaDaVerificare: number // vendite coperte la cui tassa non è stata trovata nel registro
}

const cent = (isk: number) => Math.round(isk * 100)

/** `da`: data ISO da cui contare (compresa). `c`: contabilità già calcolata (con le origini dichiarate). */
export function profittoPeriodo(
  transazioni: Transazione[],
  registro: VoceRegistro[],
  da: string,
  c: Contabilita = costruisciLotti(transazioni, registro),
): ProfittoPeriodo {
  let lordo = 0
  let tasse = 0
  let commissioni = 0
  let incasso = 0
  let pezziSenzaCosto = 0
  const vendite = new Set<number>()
  const senzaCosto = new Set<number>()
  const daVerificare = new Set<number>()
  const ricavo: Record<OrigineDichiarata, number> = { estratto: 0, prodotto: 0, dono: 0, sconosciuto: 0 }
  for (const l of c.lotti)
    for (const v of l.vendite) {
      if (v.data < da) continue
      vendite.add(v.transazione)
      incasso += cent(v.incasso)
      if (l.costo !== null && v.costo !== null) {
        lordo += cent(v.incasso) - cent(v.costo)
        tasse += cent(v.tassa)
        if (v.statoTassa !== 'confermata' && v.statoTassa !== 'stimata') daVerificare.add(v.transazione)
      } else {
        senzaCosto.add(v.transazione)
        pezziSenzaCosto += v.quantita
        const o: OrigineDichiarata = l.origine === 'trading' ? 'sconosciuto' : l.origine
        ricavo[o] += cent(v.incasso) - cent(v.tassa)
      }
    }
  for (const s of c.speseNonAssegnate) {
    if (s.data < da) continue
    if (s.tipo === 'tassa') tasse += cent(s.importo)
    else commissioni += cent(s.importo)
  }
  const isk = (n: number) => n / 100
  return {
    netto: isk(lordo - tasse - commissioni),
    lordo: isk(lordo),
    tasse: isk(tasse),
    commissioni: isk(commissioni),
    incasso: isk(incasso),
    vendite: vendite.size,
    senzaCosto: senzaCosto.size,
    pezziSenzaCosto,
    ricavoSenzaCosto: {
      estratto: isk(ricavo.estratto),
      prodotto: isk(ricavo.prodotto),
      dono: isk(ricavo.dono),
      sconosciuto: isk(ricavo.sconosciuto),
    },
    tassaDaVerificare: daVerificare.size,
  }
}

/**
 * Profitto STIMATO di una vendita appena vista: incasso meno tassa di vendita e commissione del broker
 * (percentuali attuali del personaggio), meno il costo FIFO dei pezzi con la sua commissione.
 * `costoMedio` = costo FIFO per pezzo dei pezzi venduti. null se il costo d'acquisto non è noto.
 */
export function profittoVendita(pezzi: number, prezzo: number, costoMedio: number | undefined, tasse: { vendita: number; broker: number }): number | null {
  if (costoMedio === undefined || !Number.isFinite(costoMedio) || !(pezzi > 0) || !Number.isFinite(prezzo)) return null
  return pezzi * (prezzo * (1 - tasse.vendita - tasse.broker) - costoMedio * (1 + tasse.broker))
}
