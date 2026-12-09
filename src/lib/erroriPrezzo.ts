// Errori di prezzo: un venditore nel tuo hub chiede molto meno del prezzo giusto, di solito per uno
// sbaglio di battitura. Il programma li cerca e te li segnala; comprare lo fai tu, nel gioco.
//
// 1. Sospetti, con un solo giro di richieste per tutto l'hub: Fuzzwork Market (servizio gratuito della
//    community) dà per ogni oggetto il venditore più economico e il prezzo medio del 5% più economico dei
//    pezzi in vendita in stazione; il prezzo medio di CCP serve per gli errori fatti con più ordini insieme.
// 2. Ogni sospetto si verifica con gli ordini veri di CCP (vendita e acquisto) e con lo storico: il calcolo
//    sta in analisiErrori.ts (prezzo giusto prudente, rivendita vera, tasse, cassa).
import { ERRORI_PREZZO, type Hub } from '../config'
import { analizzaErrore, type AnalisiErrore, type GiornoStorico } from './analisiErrori'
import type { OrdineBook } from './capitale'
import { esiGet, esiGetTutte, esiPost, formattaBreve, formattaIsk, formattaNumero, prezziCcp } from './esi'
import { t } from './lingua'
import { inParallelo } from './mercato'

export interface ErrorePrezzo extends AnalisiErrore {
  nome: string
}

export interface OpzioniErrori {
  tasse: { vendita: number; broker: number } // le tue: la tassa di vendita e la commissione dell'hub
  cassa: number | null // ISK nel portafoglio (null = non letto)
}

interface LatoFuzzwork {
  min: string
  percentile: string // prezzo medio del 5% più economico dei pezzi in vendita
  orderCount: string
}
type RispostaFuzzwork = Record<string, { sell: LatoFuzzwork }>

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

/** Cerca gli errori di prezzo nell'hub. I più convenienti (guadagno dopo le tasse) per primi. */
export async function cercaErroriPrezzo(hub: Hub, opzioni: OpzioniErrori): Promise<ErrorePrezzo[]> {
  const [tipi, medi] = await Promise.all([
    tipiDellaRegione(hub.regione),
    prezziCcp()
      .then((r) => new Map(r.filter((x) => (x.average_price ?? 0) > 0).map((x) => [x.type_id, x.average_price!])))
      .catch(() => new Map<number, number>()), // senza, restano i sospetti di Fuzzwork
  ])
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

  // Sospetti: il più economico è molto sotto gli altri pezzi in vendita in stazione (un ordine sbagliato),
  // oppure molto sotto il prezzo medio di CCP (anche più ordini sbagliati insieme)
  const righe = Object.entries(riassunto)
    .map(([id, p]) => {
      const min = Number(p.sell.min)
      const medio = medi.get(Number(id))
      return {
        typeId: Number(id),
        quota: min / Number(p.sell.percentile),
        quotaMedia: medio ? min / medio : Infinity,
        ordini: Number(p.sell.orderCount),
      }
    })
    .filter((s) => s.ordini >= 2 && s.quota > 0)
  const soglia = 1 - ERRORI_PREZZO.sconto
  const perStazione = righe
    .filter((s) => s.quota <= soglia)
    .sort((a, b) => a.quota - b.quota)
    .slice(0, ERRORI_PREZZO.daControllare)
  const giaPresi = new Set(perStazione.map((s) => s.typeId))
  const perMedia = righe
    .filter((s) => !giaPresi.has(s.typeId) && s.quotaMedia <= soglia)
    .sort((a, b) => a.quotaMedia - b.quotaMedia)
    .slice(0, ERRORI_PREZZO.daControllareMedia)

  const trovati: AnalisiErrore[] = []
  await inParallelo([...perStazione, ...perMedia], 4, async (s) => {
    try {
      const [ordini, storia] = await Promise.all([
        esiGetTutte<OrdineBook>(`/markets/${hub.regione}/orders?type_id=${s.typeId}&order_type=all`),
        esiGet<GiornoStorico[]>(`/markets/${hub.regione}/history?type_id=${s.typeId}`),
      ])
      const esito = analizzaErrore(
        { typeId: s.typeId, hub, ordini: ordini.map((o) => ({ ...o, regione: hub.regione })), storia, tasse: opzioni.tasse, cassa: opzioni.cassa, adesso: Date.now() },
        ERRORI_PREZZO,
      )
      if ('errore' in esito) trovati.push(esito.errore)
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

const senzaIsk = (n: number) => formattaIsk(n).replace(' ISK', '')

/** Cosa fare con un errore di prezzo: quanti pezzi comprare, fino a che prezzo, come rivenderli e quanto resta. */
export function dettaglioErrore(e: ErrorePrezzo, hub: Hub): string {
  const parti = [
    t('{n} pezzi sotto il prezzo giusto a {hub}: il primo venditore normale chiede {riferimento} ISK, la media degli ultimi 7 giorni è {media} ISK.', {
      n: formattaNumero(e.pezzi),
      hub: hub.nome,
      riferimento: senzaIsk(e.riferimento),
      media: senzaIsk(e.media),
    }),
    t('Conviene comprarne {q} pagando al massimo {limite} ISK l’uno: spendi {costo} ISK.', {
      q: formattaNumero(e.daComprare),
      limite: senzaIsk(e.prezzoLimite),
      costo: formattaBreve(e.costo),
    }),
  ]
  if (e.subito.pezzi > 0 && e.subito.prezzoMinimo !== null)
    parti.push(
      t('{q} li rivendi subito ai compratori della stazione, senza scendere sotto {minimo} ISK.', {
        q: formattaNumero(e.subito.pezzi),
        minimo: senzaIsk(e.subito.prezzoMinimo),
      }),
    )
  if (e.conOrdine.pezzi > 0)
    parti.push(
      t('{q} li rivendi con un tuo ordine a {prezzo} ISK: in {giorni} giorni puoi venderne circa {capacita}.', {
        q: formattaNumero(e.conOrdine.pezzi),
        prezzo: senzaIsk(e.conOrdine.prezzo),
        giorni: ERRORI_PREZZO.giorniRivendita,
        capacita: formattaNumero(e.conOrdine.capacita),
      }),
    )
  parti.push(t('Guadagno dopo le tasse: circa {guadagno} ISK.', { guadagno: formattaBreve(e.guadagno) }))
  if (e.scartati > 0)
    parti.push(
      e.limite === 'cassa'
        ? t('Per gli altri {n} pezzi non ti bastano gli ISK del portafoglio.', { n: formattaNumero(e.scartati) })
        : t('Gli altri {n} pezzi non li conto: non si rivendono con guadagno in {giorni} giorni.', {
            n: formattaNumero(e.scartati),
            giorni: ERRORI_PREZZO.giorniRivendita,
          }),
    )
  if (!e.cassaNota) parti.push(t('Portafoglio non letto: non ho controllato se ti bastano gli ISK.'))
  parti.push(
    t('Fai presto: chi lo vede per primo compra. Nel gioco lo vedi solo se sei nella regione {regione}: il mercato mostra la regione in cui ti trovi.', {
      regione: hub.nomeRegione,
    }),
  )
  return parti.join(' ')
}
