// «Impara dai tuoi affari»: com'è andata davvero con ogni oggetto che hai già comprato e rivenduto.
// Usa le compravendite salvate in questo browser (vedi profitti.ts); niente esce dal browser.
import { contabilitaDi, marginiVendite } from './contabilita'
import type { Transazione } from './profitti'
import type { Tasse } from './tasse'

export interface Esperienza {
  vendite: number // quante vendite abbinate a un acquisto (FIFO: comprato prima della vendita)
  pezzi: number
  netto: number // ISK guadagnati (o persi), tolte tassa di vendita e commissioni
  margine: number // netto / spesa
}

/** Per ogni oggetto: quanto hai guadagnato o perso vendendolo, con le tue tasse di oggi. */
export function esperienzaPerOggetto(transazioni: Transazione[], tasse: Tasse): Map<number, Esperienza> {
  const m = new Map<number, Esperienza & { spesa: number }>()
  // Solo i pezzi con un acquisto documentato prima della vendita, al loro costo FIFO
  for (const v of marginiVendite(contabilitaDi(transazioni)).values()) {
    if (v.coperti === 0) continue
    const e = m.get(v.typeId) ?? { vendite: 0, pezzi: 0, netto: 0, margine: 0, spesa: 0 }
    const spesa = v.costo * (1 + tasse.broker)
    e.vendite++
    e.pezzi += v.coperti
    e.spesa += spesa
    e.netto += v.incassoCoperto * (1 - tasse.vendita - tasse.broker) - spesa
    m.set(v.typeId, e)
  }
  const esito = new Map<number, Esperienza>()
  m.forEach((e, id) =>
    esito.set(id, { vendite: e.vendite, pezzi: e.pezzi, netto: e.netto, margine: e.spesa > 0 ? e.netto / e.spesa : 0 }),
  )
  return esito
}
