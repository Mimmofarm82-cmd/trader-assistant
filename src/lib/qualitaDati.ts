// Qualità di un dato o di un calcolo: da dove vengono i numeri e che cosa manca.
// Un dato che manca non diventa zero: il calcolo resta visibile, ma è «incompleto» e dice che
// cosa manca. Un calcolo può mescolare più fonti (per esempio prezzi osservati e una tassa
// dichiarata): per questo gli stati sono un elenco, non un'etichetta sola.

export type StatoDato = 'osservato' | 'dichiarato' | 'stimato' | 'incompleto' | 'obsoleto' | 'non-verificabile'

export type AttivitaIndice = 'produzione' | 'invenzione' | 'copia'

export type Mancanza =
  | { tipo: 'prezzo'; id: number } // nessun prezzo di mercato nell'hub
  | { tipo: 'prezzo-riferimento'; id: number } // prezzo «adjusted» di CCP assente: tassa del lavoro incompleta
  | { tipo: 'tempo'; id: number } // tempo di copia del blueprint assente nei dati di CCP: durata non nota
  | { tipo: 'indice'; attivita: AttivitaIndice } // indice di costo del sistema non pubblicato da CCP

export interface Qualita {
  stati: StatoDato[]
  mancanze: Mancanza[]
}

export const nuovaQualita = (...stati: StatoDato[]): Qualita => ({ stati: [...new Set(stati)], mancanze: [] })

export function segnaStato(q: Qualita, s: StatoDato): void {
  if (!q.stati.includes(s)) q.stati.push(s)
}

const chiave = (m: Mancanza) => JSON.stringify(m)

/** Aggiunge una mancanza (una volta sola) e segna il calcolo come incompleto. */
export function segnaMancanza(q: Qualita, m: Mancanza): void {
  const k = chiave(m)
  if (!q.mancanze.some((x) => chiave(x) === k)) q.mancanze.push(m)
  segnaStato(q, 'incompleto')
}

/** Completo: niente manca e nessun dato è incompleto, scaduto o non verificabile. */
export const completa = (q: Qualita): boolean =>
  q.mancanze.length === 0 && !q.stati.some((s) => s === 'incompleto' || s === 'obsoleto' || s === 'non-verificabile')

export function unisciQualita(...q: Qualita[]): Qualita {
  const r = nuovaQualita()
  for (const x of q) {
    x.stati.forEach((s) => segnaStato(r, s))
    x.mancanze.forEach((m) => segnaMancanza(r, m))
  }
  return r
}
