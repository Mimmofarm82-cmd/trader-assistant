// Errori di prezzo: un venditore nel tuo hub chiede molto meno del prezzo giusto, di solito per uno
// sbaglio di battitura. Il programma li cerca e te li segnala; comprare lo fai tu, nel gioco.
//
// Qui ci sono le letture vere: Fuzzwork Market (servizio gratuito della community: per ogni oggetto il venditore
// più economico in stazione e il prezzo medio del 5% più economico dei pezzi in vendita), il prezzo medio di CCP,
// lo storico e gli ordini di CCP. Quali oggetti controllare e quando sta in ricercaErrori.ts; il calcolo
// dell'errore (prezzo giusto prudente, rivendita vera, tasse, cassa) in analisiErrori.ts.
import { ERRORI_PREZZO, type Hub } from '../config'
import type { AnalisiErrore, GiornoStorico } from './analisiErrori'
import type { OrdineBook } from './capitale'
import { esiGet, esiGetTutte, esiPost, formattaBreve, formattaIsk, formattaNumero, orariEsi, prezziCcp } from './esi'
import { t } from './lingua'
import { creaRicerca, type FontiErrori, type RigaFuzzwork } from './ricercaErrori'

export interface ErrorePrezzo extends AnalisiErrore {
  nome: string
}

export interface OpzioniErrori {
  tasse: { vendita: number; broker: number } // le tue: la tassa di vendita e la commissione dell'hub
  cassa: number | null // ISK nel portafoglio (null = non letto)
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

/** CCP aggiorna gli storici una volta al giorno, verso le 11:05 ora del server. */
function prossimoStorico(adesso: number): number {
  const d = new Date(adesso)
  const oggi = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 11, 5)
  return oggi > adesso ? oggi : oggi + 86_400_000
}

const fonti: FontiErrori = {
  tipi: tipiDellaRegione,
  prezziMedi: () =>
    prezziCcp().then((r) => new Map(r.filter((x) => (x.average_price ?? 0) > 0).map((x) => [x.type_id, x.average_price!]))),
  async riassunti(stazione, tipi) {
    const r = await fetch(`https://market.fuzzwork.co.uk/aggregates/?station=${stazione}&types=${tipi.join(',')}`)
    if (!r.ok) throw new Error(t('Il servizio prezzi (Fuzzwork) ha risposto {stato}', { stato: r.status }))
    return (await r.json()) as Record<string, RigaFuzzwork>
  },
  async storia(regione, typeId) {
    const percorso = `/markets/${regione}/history?type_id=${typeId}`
    const giorni = await esiGet<GiornoStorico[]>(percorso).catch((e: Error & { stato?: number }) => {
      if (e.stato === 404) return [] // oggetto che CCP non conosce più: niente storico fino a domani
      throw e
    })
    const prossimi = orariEsi(percorso)?.prossimi.getTime() ?? NaN
    return { giorni, scade: Number.isFinite(prossimi) && prossimi > Date.now() ? prossimi : prossimoStorico(Date.now()) }
  },
  ordini: (regione, typeId) =>
    esiGetTutte<OrdineBook>(`/markets/${regione}/orders?type_id=${typeId}&order_type=all`).then((o) =>
      o.map((x) => ({ ...x, regione })),
    ),
}

const ricerca = creaRicerca(fonti, ERRORI_PREZZO)

/** Cerca gli errori di prezzo nell'hub. I più convenienti (guadagno dopo le tasse) per primi. */
export async function cercaErroriPrezzo(hub: Hub, opzioni: OpzioniErrori): Promise<ErrorePrezzo[]> {
  const { errori } = await ricerca.giro(hub, opzioni.tasse, opzioni.cassa)
  if (!errori.length) return []
  const nomi = await esiPost<{ id: number; name: string }[]>('/universe/names', [...new Set(errori.map((e) => e.typeId))])
  const nome = new Map(nomi.map((n) => [n.id, n.name]))
  return errori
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
  ]
  if (e.ultimo < Math.min(e.riferimento, e.media))
    parti.push(
      t('L’ultimo giorno di scambi si è venduto a {ultimo} ISK: per prudenza il prezzo giusto è questo.', { ultimo: senzaIsk(e.ultimo) }),
    )
  parti.push(
    t('Conviene comprarne {q} pagando al massimo {limite} ISK l’uno: spendi {costo} ISK.', {
      q: formattaNumero(e.daComprare),
      limite: senzaIsk(e.prezzoLimite),
      costo: formattaBreve(e.costo),
    }),
  )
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
