// Motore «Cerca occasioni» per lo station trading:
// compri con un ordine di acquisto appena sopra il migliore,
// rivendi con un ordine di vendita appena sotto il migliore, nella stessa stazione.
//
// Fonti: ESI (elenco oggetti, storico vendite, nomi) e Fuzzwork Market
// (riassunto dei prezzi per stazione, servizio gratuito della community).
import { RICERCA, type Hub } from '../config'
import { esiGet, esiGetTutte, esiPost } from './esi'
import { inParallelo } from './mercato'
import { prezzoSopra, prezzoSotto } from './prezzi'
import type { Tasse } from './tasse'

export interface Occasione {
  typeId: number
  nome: string
  prezzoAcquisto: number // il prezzo a cui piazzare l'ordine di acquisto
  prezzoVendita: number // il prezzo a cui piazzare l'ordine di vendita
  guadagnoUnitario: number // netto, tasse incluse
  margine: number // guadagno / costo
  volumeGiornaliero: number // media degli ultimi 30 giorni nella regione
  pezziAlGiorno: number // quanti puoi realisticamente comprare e rivendere
  profittoGiornaliero: number
  investimento: number // ISK necessari per un giro
  concorrentiAcquisto: number
  concorrentiVendita: number
}

interface LatoFuzzwork {
  max: string
  min: string
  orderCount: string
  volume: string
}
type RispostaFuzzwork = Record<string, { buy: LatoFuzzwork; sell: LatoFuzzwork }>

export type Avanzamento = (testo: string) => void

const cache = new Map<string, { quando: number; dati: Occasione[] }>()
const DIECI_MINUTI = 10 * 60_000

export async function cercaOccasioni(
  hub: Hub,
  budget: number,
  tasse: Tasse,
  avanza: Avanzamento,
  forza = false,
): Promise<Occasione[]> {
  const chiave = `${hub.stazione}:${budget}:${tasse.vendita}:${tasse.broker}`
  const c = cache.get(chiave)
  if (!forza && c && Date.now() - c.quando < DIECI_MINUTI) return c.dati

  // 1. Tutti gli oggetti con ordini nella regione
  avanza(`1/4 · Elenco degli oggetti in vendita a ${hub.nome}…`)
  const tipi = await esiGetTutte<number>(`/markets/${hub.regione}/types`)

  // 2. Prezzi migliori in stazione (a blocchi di 1000)
  const blocchi: number[][] = []
  for (let i = 0; i < tipi.length; i += 1000) blocchi.push(tipi.slice(i, i + 1000))
  const prezzi: RispostaFuzzwork = {}
  let fatti = 0
  await inParallelo(blocchi, 3, async (b) => {
    const r = await fetch(
      `https://market.fuzzwork.co.uk/aggregates/?station=${hub.stazione}&types=${b.join(',')}`,
    )
    if (!r.ok) throw new Error(`Il servizio prezzi (Fuzzwork) ha risposto ${r.status}`)
    Object.assign(prezzi, await r.json())
    fatti++
    avanza(`2/4 · Prezzi di ${hub.nome}: ${fatti}/${blocchi.length} blocchi`)
  })

  // 3. Primo filtro: margine netto e budget
  const costoAcquisto = 1 + tasse.broker
  const ricavoVendita = 1 - tasse.broker - tasse.vendita
  const candidati = Object.entries(prezzi)
    .map(([id, p]) => {
      const maxAcq = Number(p.buy.max)
      const minVen = Number(p.sell.min)
      if (!(maxAcq > 0 && minVen > 0)) return null
      if (Number(p.buy.orderCount) < RICERCA.ordiniMinimiPerLato) return null
      if (Number(p.sell.orderCount) < RICERCA.ordiniMinimiPerLato) return null
      const acquisto = prezzoSopra(maxAcq)
      const vendita = prezzoSotto(minVen)
      if (acquisto > budget || vendita <= acquisto) return null
      const guadagno = vendita * ricavoVendita - acquisto * costoAcquisto
      const margine = guadagno / (acquisto * costoAcquisto)
      if (margine < RICERCA.margineMinimo || margine > RICERCA.margineMassimo) return null
      // Stima grezza prima di guardare le vendite reali
      const pezzi = Math.min(budget / acquisto, Number(p.sell.volume) * RICERCA.quotaMercato)
      return {
        typeId: Number(id),
        acquisto,
        vendita,
        guadagno,
        margine,
        stima: guadagno * pezzi,
        concorrentiAcquisto: Number(p.buy.orderCount),
        concorrentiVendita: Number(p.sell.orderCount),
      }
    })
    .filter((x) => x !== null)
    .sort((a, b) => b.stima - a.stima)
    .slice(0, RICERCA.candidatiDaVerificare)

  // 4. Storico vendite reali (ultimi 30 giorni) per i candidati
  let controllati = 0
  const risultati: Occasione[] = []
  await inParallelo(candidati, 6, async (k) => {
    try {
      const storia = await esiGet<{ date: string; volume: number }[]>(
        `/markets/${hub.regione}/history?type_id=${k.typeId}`,
      )
      const ultimi = storia.slice(-30)
      const volume = ultimi.reduce((s, g) => s + g.volume, 0) / 30
      if (volume >= RICERCA.volumeMinimoGiornaliero) {
        const pezzi = Math.floor(Math.min(volume * RICERCA.quotaMercato, budget / k.acquisto))
        if (pezzi >= 1) {
          risultati.push({
            typeId: k.typeId,
            nome: '',
            prezzoAcquisto: k.acquisto,
            prezzoVendita: k.vendita,
            guadagnoUnitario: k.guadagno,
            margine: k.margine,
            volumeGiornaliero: volume,
            pezziAlGiorno: pezzi,
            profittoGiornaliero: k.guadagno * pezzi,
            investimento: k.acquisto * costoAcquisto * pezzi,
            concorrentiAcquisto: k.concorrentiAcquisto,
            concorrentiVendita: k.concorrentiVendita,
          })
        }
      }
    } catch {
      /* oggetto senza storico: lo saltiamo */
    }
    controllati++
    if (controllati % 10 === 0)
      avanza(`3/4 · Vendite reali: ${controllati}/${candidati.length} oggetti controllati`)
  })

  const migliori = risultati
    .sort((a, b) => b.profittoGiornaliero - a.profittoGiornaliero)
    .slice(0, RICERCA.quanti)

  // 5. Nomi
  avanza('4/4 · Nomi degli oggetti…')
  if (migliori.length) {
    const nomi = await esiPost<{ id: number; name: string }[]>(
      '/universe/names',
      migliori.map((o) => o.typeId),
    )
    migliori.forEach((o) => (o.nome = nomi.find((n) => n.id === o.typeId)?.name ?? `Oggetto ${o.typeId}`))
  }

  cache.set(chiave, { quando: Date.now(), dati: migliori })
  return migliori
}
