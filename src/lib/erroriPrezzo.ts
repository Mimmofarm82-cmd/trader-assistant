// Errori di prezzo: un venditore nel tuo hub chiede molto meno del secondo venditore e del
// prezzo medio, di solito per uno sbaglio di battitura. Il programma li cerca e te li segnala;
// comprare lo fai tu, nel gioco.
//
// 1. Fuzzwork Market (servizio gratuito della community) dà per ogni oggetto il venditore più
//    economico e il prezzo medio del 5% più economico dei pezzi in vendita in stazione: se il
//    primo è molto sotto, è un ordine piccolo e isolato. Un solo giro di richieste per tutto l'hub.
// 2. Gli oggetti sospetti si verificano con gli ordini veri di CCP (ESI) e con lo storico vendite.
import { ERRORI_PREZZO, type Hub } from '../config'
import { esiGet, esiGetTutte, esiPost } from './esi'
import { t } from './lingua'
import { inParallelo } from './mercato'

export interface ErrorePrezzo {
  ordineId: number
  typeId: number
  nome: string
  prezzo: number // quello sbagliato
  secondo: number // il venditore dopo, in ordine di prezzo
  media: number // prezzo medio degli ultimi 7 giorni nella regione
  pezzi: number // quanti ne vende a quel prezzo
  sconto: number // 0,45 = il 45% sotto il più basso fra secondo venditore e media
  guadagno: number // comprando tutto e rivendendo al prezzo giusto (prima delle tasse)
}

interface LatoFuzzwork {
  min: string
  percentile: string // prezzo medio del 5% più economico dei pezzi in vendita
  orderCount: string
}
type RispostaFuzzwork = Record<string, { sell: LatoFuzzwork }>

interface OrdineCcp {
  order_id: number
  location_id: number
  price: number
  volume_remain: number
  is_buy_order: boolean
}

const tipiCache = new Map<number, { quando: number; tipi: number[] }>()

async function tipiDellaRegione(regione: number): Promise<number[]> {
  const c = tipiCache.get(regione)
  if (c && Date.now() - c.quando < ERRORI_PREZZO.tipiValidiOre * 3_600_000) return c.tipi
  const tipi = await esiGetTutte<number>(`/markets/${regione}/types`)
  tipiCache.set(regione, { quando: Date.now(), tipi })
  return tipi
}

/** Prezzo medio degli ultimi 7 giorni, pesato sui pezzi venduti. */
export async function mediaSettimana(regione: number, typeId: number): Promise<number | null> {
  const storia = await esiGet<{ date: string; volume: number; average: number }[]>(
    `/markets/${regione}/history?type_id=${typeId}`,
  )
  const da = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10)
  const ultimi = storia.filter((g) => g.date >= da && g.volume > 0)
  const pezzi = ultimi.reduce((s, g) => s + g.volume, 0)
  return pezzi > 0 ? ultimi.reduce((s, g) => s + g.average * g.volume, 0) / pezzi : null
}

/** Controlla un oggetto con gli ordini veri: è davvero un errore di prezzo? */
async function verifica(hub: Hub, typeId: number): Promise<Omit<ErrorePrezzo, 'nome'> | null> {
  const ordini = (await esiGetTutte<OrdineCcp>(`/markets/${hub.regione}/orders?type_id=${typeId}&order_type=sell`))
    .filter((o) => o.location_id === hub.stazione && !o.is_buy_order)
    .sort((a, b) => a.price - b.price)
  if (ordini.length < 2) return null
  const [primo, dopo] = ordini
  const sotto = (giusto: number) =>
    1 - primo.price / giusto >= ERRORI_PREZZO.sconto &&
    (giusto - primo.price) * primo.volume_remain >= ERRORI_PREZZO.guadagnoMinimo
  if (!sotto(dopo.price)) return null // lo storico lo leggo solo se serve
  const media = await mediaSettimana(hub.regione, typeId)
  if (media === null) return null
  const giusto = Math.min(dopo.price, media)
  const sconto = 1 - primo.price / giusto
  const guadagno = (giusto - primo.price) * primo.volume_remain
  if (sconto < ERRORI_PREZZO.sconto || guadagno < ERRORI_PREZZO.guadagnoMinimo) return null
  return {
    ordineId: primo.order_id,
    typeId,
    prezzo: primo.price,
    secondo: dopo.price,
    media,
    pezzi: primo.volume_remain,
    sconto,
    guadagno,
  }
}

/** Cerca gli errori di prezzo nell'hub. I più convenienti per primi. */
export async function cercaErroriPrezzo(hub: Hub): Promise<ErrorePrezzo[]> {
  const tipi = await tipiDellaRegione(hub.regione)
  const blocchi: number[][] = []
  for (let i = 0; i < tipi.length; i += 1000) blocchi.push(tipi.slice(i, i + 1000))
  const riassunto: RispostaFuzzwork = {}
  await inParallelo(blocchi, 3, async (b) => {
    const r = await fetch(`https://market.fuzzwork.co.uk/aggregates/?station=${hub.stazione}&types=${b.join(',')}`)
    if (!r.ok)
      throw new Error(
        t('Il servizio prezzi (Fuzzwork) ha risposto {stato}', {
          stato: r.status,
        }),
      )
    Object.assign(riassunto, await r.json())
  })

  // Sospetti: il più economico è molto sotto gli altri pezzi in vendita in stazione
  const sospetti = Object.entries(riassunto)
    .map(([id, p]) => ({
      typeId: Number(id),
      quota: Number(p.sell.min) / Number(p.sell.percentile),
      ordini: Number(p.sell.orderCount),
    }))
    .filter((s) => s.ordini >= 2 && s.quota > 0 && s.quota <= 1 - ERRORI_PREZZO.sconto)
    .sort((a, b) => a.quota - b.quota)
    .slice(0, ERRORI_PREZZO.daControllare)

  const trovati: Omit<ErrorePrezzo, 'nome'>[] = []
  await inParallelo(sospetti, 4, async (s) => {
    try {
      const e = await verifica(hub, s.typeId)
      if (e) trovati.push(e)
    } catch {
      /* un oggetto che non risponde non ferma gli altri */
    }
  })
  if (!trovati.length) return []

  const nomi = await esiPost<{ id: number; name: string }[]>('/universe/names', [
    ...new Set(trovati.map((e) => e.typeId)),
  ])
  const nome = new Map(nomi.map((n) => [n.id, n.name]))
  return trovati
    .map((e) => ({ ...e, nome: nome.get(e.typeId) ?? `#${e.typeId}` }))
    .sort((a, b) => b.guadagno - a.guadagno)
}
