// Motore «Cerca occasioni» per lo station trading:
// compri con un ordine di acquisto appena sopra il migliore,
// rivendi con un ordine di vendita appena sotto il migliore, nella stessa stazione.
//
// Fonti: ESI (elenco oggetti, storico vendite, nomi) e Fuzzwork Market
// (riassunto dei prezzi per stazione, servizio gratuito della community).
import { RICERCA, type Hub } from '../config'
import { esiGet, esiGetTutte, esiPost } from './esi'
import { t } from './lingua'
import { inParallelo } from './mercato'
import { prezzoSopra, prezzoSotto } from './prezzi'
import {
  analizza,
  livelloRischio,
  segnaleGuerraPrezzi,
  type GiornoStorico,
  type Rischio,
  type Segnale,
} from './rischi'
import { calcolaPunteggio, type Fattore, type Misure } from './punteggio'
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
  merceInVendita: number // pezzi in vendita in stazione, di tutti i venditori
  storia: GiornoStorico[] // ultimi 30 giorni, per il grafico
  media30: number
  variazione7: number
  segnali: Segnale[]
  rischio: Rischio
  misure: Misure // tutto ciò che serve all'algoritmo di scelta
  profittoAtteso: number // profitto stimato corretto per il rischio
  fattori: Fattore[] // cosa ha abbassato il profitto atteso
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
  avanza('1/4 · ' + t('Elenco degli oggetti in vendita a {hub}…', { hub: hub.nome }))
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
    if (!r.ok) throw new Error(t('Il servizio prezzi (Fuzzwork) ha risposto {stato}', { stato: r.status }))
    Object.assign(prezzi, await r.json())
    fatti++
    avanza('2/4 · ' + t('Prezzi di {hub}: {fatti}/{totale} blocchi', { hub: hub.nome, fatti, totale: blocchi.length }))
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
        merceInVendita: Number(p.sell.volume),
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
      const storia = await esiGet<
        { date: string; volume: number; average: number; highest: number; lowest: number }[]
      >(
        `/markets/${hub.regione}/history?type_id=${k.typeId}`,
      )
      const giorno = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)
      const ultimi30 = storia.filter((g) => g.date >= giorno(30))
      const ultimi7 = storia.filter((g) => g.date >= giorno(7))
      // Scambiato quasi ogni giorno e da abbastanza tempo: niente fiammate da evento.
      const costante = ultimi30.length >= RICERCA.giorniAttiviMinimi
      const vecchio = storia.length > 0 && storia[0].date <= giorno(RICERCA.storiaMinimaGiorni)
      // Volume prudente: il più basso tra media a 7 e a 30 giorni (scarta i picchi passati).
      const volume = Math.min(
        ultimi30.reduce((s, g) => s + g.volume, 0) / 30,
        ultimi7.reduce((s, g) => s + g.volume, 0) / 7,
      )
      if (costante && vecchio && volume >= RICERCA.volumeMinimoGiornaliero) {
        const pezzi = Math.floor(Math.min(volume * RICERCA.quotaMercato, budget / k.acquisto))
        if (pezzi >= 1) {
          const giorni = ultimi30.map((g) => ({
            data: g.date,
            media: g.average,
            alto: g.highest,
            basso: g.lowest,
            volume: g.volume,
          }))
          const a = analizza(giorni, k.acquisto, k.vendita, volume, k.merceInVendita, k.concorrentiVendita)
          risultati.push({
            merceInVendita: k.merceInVendita,
            storia: giorni,
            media30: a.media30,
            variazione7: a.variazione7,
            segnali: a.segnali,
            rischio: livelloRischio(a.segnali),
            misure: {
              profittoStimato: k.guadagno * pezzi,
              pezziAlGiorno: pezzi,
              investimento: k.acquisto * costoAcquisto * pezzi,
              prezzoAcquisto: k.acquisto,
              prezzoVendita: k.vendita,
              massimo30: a.massimo30,
              minimo30: a.minimo30,
              altoTipico: a.altoTipico,
              variazione7: a.variazione7,
              instabilita: a.instabilita,
              giorniDiMerce: a.giorniDiMerce,
              cambiUltimaOra: 0,
            },
            profittoAtteso: 0,
            fattori: [],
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
      avanza('3/4 · ' + t('Vendite reali: {fatti}/{totale} oggetti controllati', { fatti: controllati, totale: candidati.length }))
  })

  // 5. Solo prodotti normali del mercato: niente SKIN, oggetti da evento o legacy
  avanza('4/4 · ' + t('Escludo oggetti da evento e legacy e cerco le trappole…'))
  const migliori: Occasione[] = []
  // Prendo i migliori per profitto e, a parte, quelli con il margine più alto:
  // servono quando l'obiettivo è il rendimento sul capitale.
  const scegli = async (elenco: Occasione[], quanti: number) => {
    let presi = 0
    const resto = elenco.filter((o) => !migliori.includes(o))
    for (let i = 0; i < resto.length && presi < quanti; i += 12) {
      const blocco = resto.slice(i, i + 12)
      const ok = await Promise.all(blocco.map((o) => prodottoNormale(o.typeId)))
      blocco.forEach((o, j) => {
        if (ok[j] && presi < quanti) {
          migliori.push(o)
          presi++
        }
      })
    }
  }
  await scegli([...risultati].sort((a, b) => b.profittoGiornaliero - a.profittoGiornaliero), RICERCA.riserva)
  await scegli([...risultati].sort((a, b) => b.margine - a.margine), RICERCA.riservaMargine)

  // 6. Guerra dei prezzi: quanti ordini in stazione sono stati cambiati nell'ultima ora
  const unOraFa = new Date(Date.now() - 3_600_000).toISOString()
  await inParallelo(migliori, 6, async (o) => {
    try {
      const ordini = await esiGetTutte<{ location_id: number; issued: string }>(
        `/markets/${hub.regione}/orders?type_id=${o.typeId}&order_type=all`,
      )
      const cambi = ordini.filter((x) => x.location_id === hub.stazione && x.issued >= unOraFa).length
      o.misure.cambiUltimaOra = cambi
      const s = segnaleGuerraPrezzi(cambi)
      if (s) {
        o.segnali.push(s)
        o.rischio = livelloRischio(o.segnali)
      }
    } catch {
      /* controllo non riuscito: restano gli altri segnali */
    }
  })

  // 7. Punteggio di base (stile equilibrato); la pagina lo ricalcola con stile e obiettivo scelti
  migliori.forEach((o) => {
    const p = calcolaPunteggio(o.misure)
    o.profittoAtteso = p.atteso
    o.fattori = p.fattori
  })
  migliori.sort((a, b) => b.profittoAtteso - a.profittoAtteso)

  // 8. Nomi
  if (migliori.length) {
    const nomi = await esiPost<{ id: number; name: string }[]>(
      '/universe/names',
      migliori.map((o) => o.typeId),
    )
    migliori.forEach((o) => (o.nome = nomi.find((n) => n.id === o.typeId)?.name ?? t('Oggetto {id}', { id: o.typeId })))
  }

  cache.set(chiave, { quando: Date.now(), dati: migliori })
  return migliori
}

// ---------- gruppi di mercato ----------

const percorsiGruppi = new Map<number, Promise<string[]>>()

/** Il percorso di un gruppo di mercato, es. ["Ship Equipment", "Hull & Armor", …]. */
function percorsoGruppo(id: number): Promise<string[]> {
  let p = percorsiGruppi.get(id)
  if (!p) {
    p = esiGet<{ name: string; parent_group_id?: number }>(`/markets/groups/${id}`).then(
      async (g) => [...(g.parent_group_id ? await percorsoGruppo(g.parent_group_id) : []), g.name],
    )
    percorsiGruppi.set(id, p)
  }
  return p
}

export interface InfoOggetto {
  published: boolean
  market_group_id?: number
  volume?: number
  packaged_volume?: number // volume imballato in m³: quello che conta nella stiva
}

const infoOggetti = new Map<number, Promise<InfoOggetto>>()

/** Dati dell'oggetto da ESI (una sola lettura per oggetto). */
export function infoOggetto(typeId: number): Promise<InfoOggetto> {
  let p = infoOggetti.get(typeId)
  if (!p) {
    p = esiGet<InfoOggetto>(`/universe/types/${typeId}`)
    p.catch(() => infoOggetti.delete(typeId))
    infoOggetti.set(typeId, p)
  }
  return p
}

const esitiProdotti = new Map<number, boolean>()

export async function prodottoNormale(typeId: number): Promise<boolean> {
  const noto = esitiProdotti.get(typeId)
  if (noto !== undefined) return noto
  let esito = false
  try {
    const info = await infoOggetto(typeId)
    if (info.published && info.market_group_id) {
      const percorso = await percorsoGruppo(info.market_group_id)
      esito = !percorso.some((nome) => RICERCA.gruppiEsclusi.includes(nome))
    }
  } catch {
    esito = false
  }
  esitiProdotti.set(typeId, esito)
  return esito
}
