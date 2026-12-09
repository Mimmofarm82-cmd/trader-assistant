// Adattatore comune della contabilità. Inizio, Profitti, notifiche di vendita, statistiche, traguardi,
// esportazioni e Industria leggono lo stesso registro cronologico FIFO di lotti.ts, invece di un
// costo medio calcolato su tutti gli acquisti salvati (che cambiava il profitto delle vendite passate
// a ogni acquisto nuovo ed estendeva il costo di un pezzo a pezzi mai documentati).
// Regole:
// - una vendita consuma soltanto pezzi comprati PRIMA di lei; un acquisto successivo non la cambia;
// - i pezzi venduti senza un acquisto documentato restano «senza costo»: niente costo zero né costo
//   preso da un altro pezzo, e non entrano nel risultato di trading;
// - le tasse attribuite a una vendita stanno con i suoi pezzi; commissioni del broker e tasse senza
//   riferimento restano in un conto a parte (speseNonAssegnate), contate una volta sola nel periodo
//   in cui le paghi.
// Funzioni pure: niente rete né localStorage.
import { costruisciLotti, type Contabilita, type OrigineDichiarata, type StatoTassa, type TransazioneLotto } from './lotti.ts'

const cache = new WeakMap<object, Contabilita>()

/** Contabilità FIFO delle sole compravendite (senza registro), calcolata una volta per elenco. */
export function contabilitaDi(transazioni: TransazioneLotto[]): Contabilita {
  let c = cache.get(transazioni)
  if (!c) {
    c = costruisciLotti(transazioni, [])
    cache.set(transazioni, c)
  }
  return c
}

export interface MargineVendita {
  data: string
  typeId: number
  quantita: number // pezzi venduti nella transazione
  coperti: number // pezzi con un acquisto documentato prima della vendita
  incassoCoperto: number // incasso dei pezzi coperti
  costo: number // costo FIFO dei pezzi coperti
  tassaCoperta: number // tassa attribuita ai pezzi coperti
  incassoSenzaCosto: number
  tassaSenzaCosto: number
  origineSenzaCosto: OrigineDichiarata | null // origine dichiarata dei pezzi senza costo
  statoTassa: StatoTassa
}

/** Per ogni transazione di vendita: quanti pezzi hanno un costo documentato e quale. */
export function marginiVendite(c: Contabilita): Map<number, MargineVendita> {
  const m = new Map<number, MargineVendita>()
  for (const l of c.lotti)
    for (const v of l.vendite) {
      const x = m.get(v.transazione) ?? {
        data: v.data,
        typeId: l.typeId,
        quantita: 0,
        coperti: 0,
        incassoCoperto: 0,
        costo: 0,
        tassaCoperta: 0,
        incassoSenzaCosto: 0,
        tassaSenzaCosto: 0,
        origineSenzaCosto: null,
        statoTassa: v.statoTassa,
      }
      x.quantita += v.quantita
      if (l.costo !== null && v.costo !== null) {
        x.coperti += v.quantita
        x.incassoCoperto += v.incasso
        x.costo += v.costo
        x.tassaCoperta += v.tassa
      } else {
        x.incassoSenzaCosto += v.incasso
        x.tassaSenzaCosto += v.tassa
        x.origineSenzaCosto = l.origine === 'trading' ? 'sconosciuto' : l.origine
      }
      m.set(v.transazione, x)
    }
  return m
}

/** Margine prima delle tasse dei soli pezzi coperti (incasso − costo FIFO). */
export const margineCoperto = (x: MargineVendita) => x.incassoCoperto - x.costo

/** Costo medio FIFO dei pezzi comprati e non ancora venduti: il costo storico delle scorte da trading. */
export function costoResiduoMedio(c: Contabilita): Map<number, number> {
  const somme = new Map<number, { pz: number; costo: number }>()
  for (const l of c.lotti) {
    if (l.costoResiduo === null || l.quantitaResidua <= 0) continue
    const s = somme.get(l.typeId) ?? { pz: 0, costo: 0 }
    s.pz += l.quantitaResidua
    s.costo += l.costoResiduo
    somme.set(l.typeId, s)
  }
  const fuori = new Map<number, number>()
  somme.forEach((s, id) => s.pz > 0 && fuori.set(id, s.costo / s.pz))
  return fuori
}

/**
 * Costo FIFO dei prossimi `pezzi` di un oggetto: quelli che una vendita adesso consumerebbe.
 * `coperti` < `pezzi` se gli acquisti documentati non bastano.
 */
export function costoProssimiPezzi(c: Contabilita, typeId: number, pezzi: number): { costo: number; coperti: number } {
  const aperti = c.lotti
    .filter((l) => l.typeId === typeId && l.costoResiduo !== null && l.quantitaResidua > 0)
    .sort((a, b) => a.data.localeCompare(b.data) || a.id.localeCompare(b.id))
  let resto = Math.max(0, pezzi)
  let costo = 0
  for (const l of aperti) {
    if (resto === 0) break
    const q = Math.min(resto, l.quantitaResidua)
    costo += (l.costoResiduo! * q) / l.quantitaResidua
    resto -= q
  }
  return { costo, coperti: Math.max(0, pezzi) - resto }
}
