// Costo opportunità dei materiali che hai già: usarli per produrre vuol dire rinunciare a venderli.
// Per ogni materiale tre valori distinti: quanto incasseresti vendendolo adesso (ai compratori,
// tassa tolta), quanto l'avevi pagato (dallo storico salvato, se c'è) e quanto costerebbe
// ricomprarlo. Funzioni pure.

export interface MaterialeOpportunita {
  id: number
  servono: number
  hai: number
  usati: number // min(servono, hai)
  seLiVendi: number | null // usati × miglior acquisto × (1 − tassa); null se nessun compratore
  costoStorico: number | null // usati × costo FIFO dei pezzi ancora in magazzino; null se non li hai comprati (o non è salvato)
  riacquisto: number | null // usati × prezzo per comprarli subito; null se non in vendita
}

export interface Opportunita {
  materiali: MaterialeOpportunita[]
  seLiVendi: number
  riacquisto: number
  costoStorico: number | null // null se manca anche per un solo materiale usato
  completo: boolean // tutti i prezzi necessari ci sono
  // Profitto della produzione se i materiali tuoi li valuti a quanto incasseresti vendendoli:
  // positivo = produrre rende più che vendere i materiali
  profittoControVendita: number | null
}

export function costoOpportunita(
  materiali: { id: number; quantita: number; prezzo: number }[], // prezzo = per comprarli subito
  posseduti: Map<number, number>,
  migliorAcquisto: Map<number, number>, // prezzo che i compratori pagano adesso
  prezzoPagato: Map<number, number>, // costo FIFO medio dei pezzi comprati e non ancora venduti (contabilita.ts)
  tassaVendita: number,
  profittoComprandoTutto: number, // il profitto del calcolatore, materiali tutti comprati
): Opportunita {
  const righe: MaterialeOpportunita[] = materiali.map((m) => {
    const hai = Math.max(0, Math.floor(posseduti.get(m.id) ?? 0))
    const usati = Math.min(m.quantita, hai)
    const compratore = migliorAcquisto.get(m.id)
    const pagato = prezzoPagato.get(m.id)
    return {
      id: m.id,
      servono: m.quantita,
      hai,
      usati,
      seLiVendi: usati === 0 ? 0 : compratore && compratore > 0 ? usati * compratore * (1 - tassaVendita) : null,
      costoStorico: usati === 0 ? 0 : pagato && pagato > 0 ? usati * pagato : null,
      riacquisto: usati === 0 ? 0 : m.prezzo > 0 ? usati * m.prezzo : null,
    }
  })
  const completo = righe.every((r) => r.seLiVendi !== null && r.riacquisto !== null)
  const somma = (k: 'seLiVendi' | 'riacquisto') => righe.reduce((s, r) => s + (r[k] ?? 0), 0)
  const storicoNoto = righe.every((r) => r.costoStorico !== null)
  return {
    materiali: righe,
    seLiVendi: somma('seLiVendi'),
    riacquisto: somma('riacquisto'),
    costoStorico: storicoNoto ? righe.reduce((s, r) => s + (r.costoStorico ?? 0), 0) : null,
    completo,
    // Un prezzo mancante non diventa zero: senza tutti i prezzi il confronto non si fa
    profittoControVendita: completo ? profittoComprandoTutto + somma('riacquisto') - somma('seLiVendi') : null,
  }
}
