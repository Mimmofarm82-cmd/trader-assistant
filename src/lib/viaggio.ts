// Conto completo di un viaggio di trasporto: non solo il margine commerciale, ma anche il tempo
// (salti, carico e scarico, ritorno a vuoto), le spese e un eventuale contratto di corriere.
// La perdita del carico è una simulazione «se succede»: nessuna probabilità di attacco inventata.
// Funzioni pure.

export interface IpotesiViaggio {
  salti: number
  minutiPerSalto: number
  minutiCaricoScarico: number // comprare, caricare, scaricare e mettere in vendita
  ritornoAVuoto: boolean // torni indietro senza merce: il tempo del ritorno conta
  speseExtra: number // ISK: carburante, cloni, altro
  contratto: { ricompensa: number; collaterale: number } | null // lo porta un corriere al posto tuo
}

export interface ContoViaggio {
  profittoViaggio: number // margine del carico meno spese e ricompensa
  minuti: number // il tuo tempo
  profittoOra: number | null // null se il tempo è zero
  perdita: {
    perdi: number // se il carico va perso: costo della merce più le spese, meno il collaterale
    viaggiPerRecuperare: number | null // viaggi riusciti che servono a ripagarla (null se il viaggio non rende)
  }
}

export function ipotesiValide(i: IpotesiViaggio): boolean {
  const ok = (n: number) => Number.isFinite(n) && n >= 0
  return (
    ok(i.salti) && ok(i.minutiPerSalto) && ok(i.minutiCaricoScarico) && ok(i.speseExtra) &&
    (i.contratto === null || (ok(i.contratto.ricompensa) && ok(i.contratto.collaterale)))
  )
}

/** `profittoCarico` e `costoCarico` vengono dal carico consigliato (tasse di vendita già tolte). */
export function contoViaggio(profittoCarico: number, costoCarico: number, i: IpotesiViaggio): ContoViaggio {
  if (!ipotesiValide(i) || !Number.isFinite(profittoCarico) || !Number.isFinite(costoCarico)) throw new RangeError('Ipotesi del viaggio non valide')
  const ricompensa = i.contratto?.ricompensa ?? 0
  const profittoViaggio = profittoCarico - i.speseExtra - ricompensa
  // Con un corriere voli tu solo per comprare e mettere in vendita: il viaggio lo fa lui
  const volo = i.contratto ? 0 : i.salti * i.minutiPerSalto * (i.ritornoAVuoto ? 2 : 1)
  const minuti = volo + i.minutiCaricoScarico
  const perdi = Math.max(0, costoCarico + i.speseExtra - (i.contratto?.collaterale ?? 0))
  return {
    profittoViaggio,
    minuti,
    profittoOra: minuti > 0 ? profittoViaggio / (minuti / 60) : null,
    perdita: {
      perdi,
      viaggiPerRecuperare: profittoViaggio > 0 ? Math.ceil(perdi / profittoViaggio) : null,
    },
  }
}
