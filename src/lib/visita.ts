// «Bentornato»: cosa è successo dall'ultima visita. A ogni apertura salvo una piccola
// fotografia (ora, portafoglio, ordini aperti) e la confronto con quella di adesso.
import { esiGet } from './esi'
import { nomiOggetti } from './esporta'
import { contabilitaDi, marginiVendite } from './contabilita'
import { aggiornaStorico } from './profitti'

const CHIAVE = 'ta.visita' // per personaggio (vedi personaggi.ts)
const GIORNO = 86_400_000
const PAUSA_MINIMA = 30 * 60_000 // sotto mezz'ora non è un «ritorno»

interface Foto {
  quando: number
  saldo: number
  ordini: Record<number, number> // order_id → pezzi rimasti
}

interface OrdineEsi {
  order_id: number
  type_id: number
  is_buy_order?: boolean
  issued: string
  duration: number
  volume_remain: number
  price: number
}

export interface Riepilogo {
  da: number // ora dell'ultima visita
  vendite: number // pezzi venduti
  incasso: number
  guadagno: number // sul costo FIFO dei pezzi comprati prima della vendita, prima di tasse
  acquisti: number // ISK spesi
  saldo: number // variazione del portafoglio
  chiusi: number // ordini che non ci sono più (venduti tutti, scaduti o annullati)
  mossi: number // ordini che si sono riempiti in parte
  inScadenza: { nome: string; ore: number; acquisto: boolean }[] // entro 2 giorni
  migliore: { nome: string; guadagno: number } | null
}

function leggi(): Foto | null {
  try {
    return JSON.parse(localStorage.getItem(CHIAVE) ?? 'null')
  } catch {
    return null
  }
}

/** Il riepilogo dall'ultima visita (null alla prima visita o dopo una pausa breve) e la nuova fotografia. */
export async function caricaRiepilogo(characterId: number): Promise<Riepilogo | null> {
  const prima = leggi()
  const [saldo, ordini, { transazioni }] = await Promise.all([
    esiGet<number>(`/characters/${characterId}/wallet`, true),
    esiGet<OrdineEsi[]>(`/characters/${characterId}/orders`, true),
    aggiornaStorico(characterId),
  ])
  const adesso = Date.now()
  const foto: Foto = { quando: adesso, saldo, ordini: Object.fromEntries(ordini.map((o) => [o.order_id, o.volume_remain])) }
  // Dopo una pausa breve tengo la fotografia vecchia: il riepilogo resta quello dall'ultimo vero ritorno
  if (!prima || adesso - prima.quando >= PAUSA_MINIMA) {
    try {
      localStorage.setItem(CHIAVE, JSON.stringify(foto))
    } catch {
      /* memoria non disponibile */
    }
  }
  if (!prima) return null

  const da = new Date(prima.quando).toISOString()
  const nuove = transazioni.filter((x) => x.date > da)
  const margini = marginiVendite(contabilitaDi(transazioni))
  const perOggetto = new Map<number, number>()
  let vendite = 0
  let incasso = 0
  let guadagno = 0
  let acquisti = 0
  for (const x of nuove) {
    if (x.is_buy) {
      acquisti += x.quantity * x.unit_price
      continue
    }
    vendite += x.quantity
    incasso += x.quantity * x.unit_price
    const m = margini.get(x.transaction_id)
    if (m && m.coperti > 0) {
      const g = m.incassoCoperto - m.costo
      guadagno += g
      perOggetto.set(x.type_id, (perOggetto.get(x.type_id) ?? 0) + g)
    }
  }

  const aperti = new Map(ordini.map((o) => [o.order_id, o]))
  let chiusi = 0
  let mossi = 0
  for (const [id, rimasti] of Object.entries(prima.ordini)) {
    const o = aperti.get(Number(id))
    if (!o) chiusi++
    else if (o.volume_remain < rimasti) mossi++
  }

  const scadenze = ordini
    .map((o) => ({ o, ore: (Date.parse(o.issued) + o.duration * GIORNO - adesso) / 3_600_000 }))
    .filter((x) => x.o.duration > 0 && x.ore < 48)
    .sort((a, b) => a.ore - b.ore)
  const top = [...perOggetto.entries()].sort((a, b) => b[1] - a[1])[0]
  const nomi = await nomiOggetti([...scadenze.map((x) => x.o.type_id), ...(top ? [top[0]] : [])])

  return {
    da: prima.quando,
    vendite,
    incasso,
    guadagno,
    acquisti,
    saldo: saldo - prima.saldo,
    chiusi,
    mossi,
    inScadenza: scadenze.map((x) => ({ nome: nomi.get(x.o.type_id) ?? String(x.o.type_id), ore: Math.max(0, x.ore), acquisto: !!x.o.is_buy_order })),
    migliore: top && top[1] > 0 ? { nome: nomi.get(top[0]) ?? String(top[0]), guadagno: top[1] } : null,
  }
}

export const PAUSA = PAUSA_MINIMA
