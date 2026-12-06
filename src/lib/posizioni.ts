// Dove sta davvero la merce dei lotti. La contabilità FIFO dice quanti pezzi hai comprato e non
// venduto e quanto li hai pagati; non sa se li hai spostati, consumati in produzione, messi in un
// contratto o persi. Qui confronto quei pezzi con quello che CCP vede negli asset e negli ordini di
// vendita aperti. I due dati restano distinti: il costo viene sempre dai lotti, la posizione dagli
// asset. Funzioni pure: niente rete né localStorage.

export interface PezziInLuogo {
  typeId: number
  luogo: number
  pezzi: number
}

/** Merce fisica letta da CCP: negli hangar (asset) o già in vendita (ordini aperti, merce in escrow). */
export interface Fisico {
  asset: PezziInLuogo[]
  inVendita: PezziInLuogo[]
}

export type StatoPosizione =
  | 'verificata' // tutti i pezzi dei lotti sono nella stazione dove li hai comprati
  | 'spostata' // ci sono, ma (anche) in altre stazioni
  | 'parziale' // ne trovo solo una parte: il resto è stato spostato fuori da CCP, consumato o perso
  | 'non-trovata' // nessun pezzo negli asset né negli ordini
  | 'ipotizzata' // asset non letti: uso la stazione d'acquisto, senza verifica

export interface PosizioneOggetto {
  typeId: number
  pezziLotti: number // pezzi rimasti secondo la contabilità
  stato: StatoPosizione
  dove: { luogo: number; pezzi: number; inVendita: number }[] // pezzi dei lotti attribuiti a ogni stazione
  nonTrovati: number // pezzi dei lotti che non vedo da nessuna parte
}

export interface Riconciliazione {
  oggetti: PosizioneOggetto[]
  richieste: PezziInLuogo[] // per la liquidazione: solo i pezzi trovati, dove sono (o la stazione d'acquisto, se ipotizzata)
  verificati: number // pezzi dei lotti trovati
  totali: number
  assetLetti: boolean
}

const somma = (l: PezziInLuogo[]) => l.reduce((s, x) => s + x.pezzi, 0)

/**
 * Attribuisce i pezzi dei lotti alla merce fisica: prima la stazione d'acquisto, poi le altre con più
 * pezzi. Un pezzo fisico vale per un solo pezzo dei lotti; i pezzi fisici in più (minati, prodotti,
 * comprati prima dello storico) non diventano merce di trading. Senza asset (fisico = null) ogni
 * posizione è «ipotizzata» e resta la stazione d'acquisto.
 */
export function riconciliaPosizioni(lotti: PezziInLuogo[], fisico: Fisico | null): Riconciliazione {
  const perTipo = new Map<number, PezziInLuogo[]>()
  for (const l of lotti) if (l.pezzi > 0) perTipo.set(l.typeId, [...(perTipo.get(l.typeId) ?? []), l])
  const oggetti: PosizioneOggetto[] = []
  const richieste: PezziInLuogo[] = []
  let verificati = 0
  let totali = 0

  for (const [typeId, propri] of perTipo) {
    const pezziLotti = somma(propri)
    totali += pezziLotti
    if (!fisico) {
      oggetti.push({
        typeId,
        pezziLotti,
        stato: 'ipotizzata',
        dove: propri.map((p) => ({ luogo: p.luogo, pezzi: p.pezzi, inVendita: 0 })),
        nonTrovati: 0,
      })
      richieste.push(...propri.map((p) => ({ ...p })))
      continue
    }
    // Merce fisica per stazione (hangar e ordini di vendita)
    const luoghi = new Map<number, { hangar: number; inVendita: number }>()
    for (const a of fisico.asset)
      if (a.typeId === typeId && a.pezzi > 0) {
        const x = luoghi.get(a.luogo) ?? { hangar: 0, inVendita: 0 }
        x.hangar += a.pezzi
        luoghi.set(a.luogo, x)
      }
    for (const o of fisico.inVendita)
      if (o.typeId === typeId && o.pezzi > 0) {
        const x = luoghi.get(o.luogo) ?? { hangar: 0, inVendita: 0 }
        x.inVendita += o.pezzi
        luoghi.set(o.luogo, x)
      }
    const acquisto = new Map(propri.map((p) => [p.luogo, p.pezzi]))
    const ordine = [...luoghi.entries()].sort(
      (a, b) => (acquisto.get(b[0]) ?? 0) - (acquisto.get(a[0]) ?? 0) || b[1].hangar + b[1].inVendita - (a[1].hangar + a[1].inVendita) || a[0] - b[0],
    )
    let resto = pezziLotti
    const dove: PosizioneOggetto['dove'] = []
    for (const [luogo, q] of ordine) {
      if (resto <= 0) break
      // Prima la merce in vendita (è certamente da commercio), poi quella in hangar
      const daVendita = Math.min(resto, q.inVendita)
      const daHangar = Math.min(resto - daVendita, q.hangar)
      const pezzi = daVendita + daHangar
      if (pezzi <= 0) continue
      dove.push({ luogo, pezzi, inVendita: daVendita })
      resto -= pezzi
      // Alla liquidazione vanno tutti i pezzi trovati: quelli già in un tuo ordine di vendita si
      // vendono ai compratori solo dopo averlo annullato (Libera ISK lo mette a confronto)
      richieste.push({ typeId, luogo, pezzi })
    }
    const trovati = pezziLotti - resto
    verificati += trovati
    const soloAcquisto = dove.every((d) => acquisto.has(d.luogo))
    const stato: StatoPosizione =
      trovati === 0 ? 'non-trovata' : resto > 0 ? 'parziale' : soloAcquisto ? 'verificata' : 'spostata'
    oggetti.push({ typeId, pezziLotti, stato, dove, nonTrovati: resto })
  }
  return { oggetti, richieste, verificati, totali, assetLetti: fisico !== null }
}
