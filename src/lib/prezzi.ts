// Regole dei prezzi di EVE: un prezzo può avere al massimo 4 cifre significative
// (e mai meno di 0,01 ISK). Quindi «superare» un concorrente significa passare
// al primo prezzo valido più basso (vendita) o più alto (acquisto).

function scatto(prezzo: number): number {
  if (prezzo <= 0) return 0.01
  return Math.max(0.01, 10 ** (Math.floor(Math.log10(prezzo)) - 3))
}

function arrotonda(n: number): number {
  return Math.round(n * 100) / 100
}

/** Prezzo di vendita appena sotto quello del concorrente. */
export function prezzoSotto(concorrente: number): number {
  // Lo scatto va calcolato sul prezzo che otterremo: sotto 1000 diventa più fine.
  const s = scatto(concorrente - scatto(concorrente))
  const passi = Math.ceil(concorrente / s - 1e-9) - 1
  return arrotonda(Math.max(passi, 1) * s)
}

/** Prezzo di acquisto appena sopra quello del concorrente. */
export function prezzoSopra(concorrente: number): number {
  const s = scatto(concorrente)
  const passi = Math.floor(concorrente / s + 1e-9) + 1
  return arrotonda(passi * s)
}

/** Il gioco accetta il prezzo? (al massimo 4 cifre significative, mai meno di 0,01 ISK) */
export function prezzoValido(prezzo: number): boolean {
  if (!(prezzo >= 0.01)) return false
  const passi = prezzo / scatto(prezzo)
  return Math.abs(passi - Math.round(passi)) < 1e-6
}

/** Testo da incollare nella finestra di modifica dell'ordine nel gioco. */
export function testoPerIlGioco(prezzo: number): string {
  return prezzo.toFixed(2)
}

/** Il prezzo valido nel gioco più vicino, verso il basso o verso l'alto. */
export function prezzoAlTick(prezzo: number, verso: 'giu' | 'su'): number {
  if (!(prezzo > 0)) return 0.01
  const s = scatto(prezzo)
  const passi = verso === 'giu' ? Math.floor(prezzo / s + 1e-9) : Math.ceil(prezzo / s - 1e-9)
  return arrotonda(Math.max(0.01, passi * s))
}
