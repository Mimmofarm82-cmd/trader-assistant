// Riconciliazione degli ordini spariti dall'elenco di CCP. È UNA regola sola, usata dalle notifiche di
// vendita (popupOrdini.ts), dagli acquisti da rivendere (rivendere.ts) e dall'apprendimento
// (apprendimento.ts), così non ci sono due verità diverse sullo stesso ordine.
//
// Regole:
// - i pezzi passati di mano dopo l'ultima volta che ho visto l'ordine si confermano soltanto con lo
//   storico degli ordini chiusi di CCP (pezzi rimasti) oppure con transazioni attribuibili a
//   quell'ordine e a nessun altro, in un periodo letto per intero;
// - una transazione conferma la compravendita, non dice da quale ordine viene: se un altro ordine dello
//   stesso oggetto, lato e stazione poteva riceverla, l'attribuzione resta ambigua e non conto niente;
// - se lo storico non si legge (errore, pagine mancanti) l'ordine resta «in verifica»: il tempo che
//   passa può cambiare l'avviso, non creare pezzi venduti o comprati;
// - se lo storico è stato letto per intero e l'ordine non c'è nemmeno dopo l'attesa, l'esito è
//   «non confermato»: un avviso da controllare nel gioco, senza pezzi;
// - anche gli ordini scaduti si riconciliano: prima della scadenza possono aver venduto in parte.
// Funzioni pure: niente rete né localStorage, così si provano con node --test.
import { buchi, type Intervallo } from './letturaStorico.ts'

export interface ChiusoEsi {
  order_id: number
  state: 'cancelled' | 'expired'
  volume_remain: number
}

/** Storico degli ordini chiusi: letto per intero adesso, oppure non disponibile. */
export type StoricoOrdini = { letto: true; chiusi: ChiusoEsi[] } | { letto: false }

export const STORICO_NON_LETTO: StoricoOrdini = { letto: false }

export interface TransazioneVista {
  transaction_id?: number
  quantity?: number
  date: string
  type_id: number
  location_id?: number
  is_buy: boolean
}

/** Che cosa so di un ordine sparito. */
export interface OrdineSparito {
  id: number
  typeId: number
  luogoId?: number // senza la stazione le transazioni non si possono attribuire
  acquisto: boolean
  rimanenti: number // pezzi rimasti l'ultima volta che l'ho visto (o dopo l'ultima conferma)
  vistoIl?: number // ms: l'ultima volta che l'ho visto aperto (o fin dove so com'è andata)
  sparitoDa: number // ms: il primo controllo in cui non c'era più
  inizio?: number // ms: quando è stato messo, se lo so
}

/** Un altro ordine dello stesso personaggio, per capire se una transazione poteva essere sua. */
export interface OrdineVicino {
  id: number
  typeId: number
  luogoId?: number // assente: non so dov'era, quindi poteva essere lì
  acquisto: boolean
  inizio?: number // assente: non so da quando c'era, quindi poteva esserci
  fine?: number // assente: è ancora aperto
}

export interface Attribuzione {
  pezzi: number
  ids: number[]
  ultima: number // ms dell'ultima transazione usata
}

export interface RegoleRiconciliazione {
  attesaStoricoMs: number // CCP aggiorna lo storico degli ordini ogni ora
  giorniStoricoOrdini: number // lo storico di CCP arriva fin qui
}

export type StatoRiconciliato = 'completato' | 'annullato' | 'scaduto' | 'in-verifica' | 'non-confermato'
export type MotivoVerifica = 'storico-non-disponibile' | 'attesa-storico' | 'assente-dallo-storico' | 'fuori-dallo-storico'

export interface Riconciliato {
  stato: StatoRiconciliato
  pezzi: number // pezzi confermati adesso (dallo storico o dalle transazioni)
  rimanenti: number // pezzi ancora da spiegare (o rimasti nell'ordine chiuso)
  conferma?: 'storico' | 'transazioni'
  ids: number[] // transazioni attribuite adesso
  ultima?: number // ms dell'ultima transazione attribuita
  motivo?: MotivoVerifica // solo per «in verifica» e «non confermato»
}

const GIORNO = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString()

/** Elementi validi dello storico degli ordini (quello che non ha la forma giusta non conta). */
export function chiusiValidi(v: unknown): ChiusoEsi[] | null {
  if (!Array.isArray(v)) return null
  return v.filter(
    (c): c is ChiusoEsi =>
      !!c && typeof c === 'object' && Number.isSafeInteger((c as ChiusoEsi).order_id) &&
      Number.isSafeInteger((c as ChiusoEsi).volume_remain) && (c as ChiusoEsi).volume_remain >= 0,
  )
}

/** Lo storico di CCP dice i pezzi rimasti: 0 = riempito tutto, altrimenti annullato o scaduto. */
export function esitoDalloStorico(rimanenti: number, c: ChiusoEsi): Riconciliato {
  return {
    stato: c.volume_remain === 0 ? 'completato' : c.state === 'cancelled' ? 'annullato' : 'scaduto',
    pezzi: Math.max(0, rimanenti - c.volume_remain),
    rimanenti: c.volume_remain,
    conferma: 'storico',
    ids: [],
  }
}

/**
 * Transazioni che spiegano i pezzi mancanti di un ordine sparito: stesso oggetto, lato e stazione,
 * dopo l'ultima volta che l'ho visto e prima che sparisse, con quantità e numero. Ognuna va a un solo
 * ordine: se un altro ordine poteva riceverla, o il periodo non è stato letto per intero, o i pezzi
 * superano quelli mancanti, non attribuisco niente.
 */
export function transazioniDellOrdine(
  x: OrdineSparito,
  vicini: OrdineVicino[],
  transazioni: TransazioneVista[],
  usate: Set<number>,
  copertura: Intervallo[] | undefined,
): Attribuzione | null {
  if (x.vistoIl === undefined || x.luogoId === undefined) return null
  const da = x.vistoIl
  const a = x.sparitoDa
  if (!copertura || buchi(copertura, iso(da), iso(a)).length > 0) return null
  const scelte = transazioni.filter((t) => {
    const d = Date.parse(t.date)
    return (
      Number.isSafeInteger(t.transaction_id) && Number.isSafeInteger(t.quantity) && (t.quantity as number) > 0 &&
      t.type_id === x.typeId && t.is_buy === x.acquisto && t.location_id === x.luogoId &&
      d > da && d <= a && !usate.has(t.transaction_id as number)
    )
  })
  if (scelte.length === 0) return null
  for (const t of scelte) {
    const d = Date.parse(t.date)
    const altro = vicini.some(
      (y) =>
        y.id !== x.id && y.typeId === x.typeId && y.acquisto === x.acquisto &&
        (y.luogoId === undefined || y.luogoId === x.luogoId) &&
        (y.inizio === undefined || y.inizio <= d) && (y.fine === undefined || y.fine >= d),
    )
    if (altro) return null // poteva essere di un altro ordine: resta l'incertezza
  }
  const pezzi = scelte.reduce((s, t) => s + (t.quantity as number), 0)
  if (pezzi > x.rimanenti) return null // più pezzi di quelli mancanti: c'era un altro ordine che non ho visto
  return { pezzi, ids: scelte.map((t) => t.transaction_id as number), ultima: Math.max(...scelte.map((t) => Date.parse(t.date))) }
}

/** Nessuna conferma dei pezzi: resta in verifica o, dopo l'attesa, diventa «non confermato». */
export function esitoSenzaConferma(
  x: Pick<OrdineSparito, 'sparitoDa' | 'inizio'>,
  storicoLetto: boolean,
  adesso: number,
  r: RegoleRiconciliazione,
): { stato: 'in-verifica' | 'non-confermato'; motivo: MotivoVerifica } {
  const attesa = adesso - x.sparitoDa
  const limite = r.giorniStoricoOrdini * GIORNO
  if (!storicoLetto)
    return attesa >= limite
      ? { stato: 'non-confermato', motivo: 'fuori-dallo-storico' }
      : { stato: 'in-verifica', motivo: 'storico-non-disponibile' }
  if (attesa < r.attesaStoricoMs) return { stato: 'in-verifica', motivo: 'attesa-storico' }
  // Se l'ordine è più vecchio di quanto lo storico di CCP conserva, l'assenza non dice niente
  const vecchio = x.inizio !== undefined && adesso - x.inizio >= limite
  return { stato: 'non-confermato', motivo: vecchio ? 'fuori-dallo-storico' : 'assente-dallo-storico' }
}

/**
 * La regola completa per un ordine sparito: prima lo storico di CCP, poi le transazioni, altrimenti in
 * verifica o non confermato. `attribuisci` cerca le transazioni solo se serve.
 */
export function riconciliaSparito(
  x: OrdineSparito,
  storico: StoricoOrdini,
  attribuisci: () => Attribuzione | null,
  adesso: number,
  r: RegoleRiconciliazione,
): Riconciliato {
  const chiuso = storico.letto ? storico.chiusi.find((c) => c.order_id === x.id) : undefined
  if (chiuso) return esitoDalloStorico(x.rimanenti, chiuso)
  const att = attribuisci()
  const pezzi = att?.pezzi ?? 0
  const rimanenti = x.rimanenti - pezzi
  const base = { pezzi, rimanenti, ids: att?.ids ?? [], ultima: att?.ultima, conferma: att ? ('transazioni' as const) : undefined }
  if (att && rimanenti === 0) return { ...base, stato: 'completato' }
  return { ...base, ...esitoSenzaConferma(x, storico.letto, adesso, r) }
}

/** Identificatore stabile di un riempimento: lo stesso ordine con gli stessi pezzi rimasti è lo stesso evento. */
export const idEvento = (lato: 'v' | 'a', ordine: number | string, rimanentiDopo: number) => `${lato}:${ordine}:${rimanentiDopo}`
/** Identificatore stabile dell'avviso «da verificare» di un ordine. */
export const idVerifica = (ordine: number | string) => `x:${ordine}`
