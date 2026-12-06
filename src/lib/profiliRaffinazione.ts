// Resa e tassa di raffinazione per stazione o struttura: ogni posto ha i suoi valori (bonus della
// struttura, tassa del proprietario, standing). Un solo valore generale non descrive ogni luogo.
// Funzioni pure.

export interface ProfiloRaffinazione {
  resa: number // resa base della struttura, in frazione (0,5 = 50%)
  tassa: number // in frazione
  confermato: boolean // l'hai letto nella finestra di raffinazione del gioco
}

export interface ParametriRaffinazione {
  resa: number
  tassa: number
  origine: 'luogo' | 'generale'
  confermato: boolean
}

export const profiloValido = (p: unknown): p is ProfiloRaffinazione => {
  const x = p as ProfiloRaffinazione
  return (
    !!x && typeof x === 'object' && Number.isFinite(x.resa) && x.resa > 0 && x.resa <= 1 &&
    Number.isFinite(x.tassa) && x.tassa >= 0 && x.tassa <= 1 && typeof x.confermato === 'boolean'
  )
}

/** I valori da usare per la merce che sta in `luogo`: quelli del posto, se li hai scritti, altrimenti i generali. */
export function parametriPer(
  luogo: number | null,
  profili: Record<string, unknown> | undefined,
  generale: { resa: number; tassa: number },
): ParametriRaffinazione {
  const p = luogo === null ? undefined : profili?.[String(luogo)]
  if (profiloValido(p)) return { resa: p.resa, tassa: p.tassa, origine: 'luogo', confermato: p.confermato }
  return { resa: generale.resa, tassa: generale.tassa, origine: 'generale', confermato: false }
}
