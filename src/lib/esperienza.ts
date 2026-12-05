// «Impara dai tuoi affari»: com'è andata davvero con ogni oggetto che hai già comprato e rivenduto.
// Usa le compravendite salvate in questo browser (vedi profitti.ts); niente esce dal browser.
import { costiMedi, type Transazione } from './profitti'
import type { Tasse } from './tasse'

export interface Esperienza {
  vendite: number // quante vendite abbinate a un acquisto
  pezzi: number
  netto: number // ISK guadagnati (o persi), tolte tassa di vendita e commissioni
  margine: number // netto / spesa
}

/** Per ogni oggetto: quanto hai guadagnato o perso vendendolo, con le tue tasse di oggi. */
export function esperienzaPerOggetto(transazioni: Transazione[], tasse: Tasse): Map<number, Esperienza> {
  const costo = costiMedi(transazioni)
  const m = new Map<number, Esperienza & { spesa: number }>()
  for (const x of transazioni) {
    const c = costo.get(x.type_id)
    if (x.is_buy || c === undefined) continue
    const e = m.get(x.type_id) ?? { vendite: 0, pezzi: 0, netto: 0, margine: 0, spesa: 0 }
    const spesa = x.quantity * c * (1 + tasse.broker)
    e.vendite++
    e.pezzi += x.quantity
    e.spesa += spesa
    e.netto += x.quantity * x.unit_price * (1 - tasse.vendita - tasse.broker) - spesa
    m.set(x.type_id, e)
  }
  const esito = new Map<number, Esperienza>()
  m.forEach((e, id) =>
    esito.set(id, { vendite: e.vendite, pezzi: e.pezzi, netto: e.netto, margine: e.spesa > 0 ? e.netto / e.spesa : 0 }),
  )
  return esito
}
