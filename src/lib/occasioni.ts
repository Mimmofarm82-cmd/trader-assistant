// Motore «Cerca occasioni» per lo station trading:
// compri con un ordine di acquisto appena sopra il migliore,
// rivendi con un ordine di vendita appena sotto il migliore, nella stessa stazione.
//
// Fonti: ESI (elenco oggetti, storico vendite, nomi) e Fuzzwork Market
// (riassunto dei prezzi per stazione, servizio gratuito della community).
import { LOGICA_TRADING, RICERCA, SCENARI_TRADING, SCENARIO_RIFERIMENTO, type Hub, type ScenarioTrading } from '../config'
import { esiGet, esiGetTutte, esiPost, orariEsi } from './esi'
import { normalizzaStoria, valutaTrading, type ValutazioneTrading, type TariffeTrading } from './logicaTrading'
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
import { salti } from './impostazioni'
import { chiaveCalibrazione, fattoriCalibrati } from './apprendimento'
import { leggiCalibrazioni } from './osservazioni'

export interface Occasione {
  typeId: number
  nome: string
  prezzoAcquisto: number // il prezzo a cui piazzare l'ordine di acquisto
  prezzoVendita: number // il prezzo a cui piazzare l'ordine di vendita
  guadagnoUnitario: number // netto, tasse incluse
  margine: number // guadagno / costo
  volumeGiornaliero: number // media degli ultimi 30 giorni nella regione
  pezziAlGiorno: number // nome legacy: quantità PER GIRO, vedere valutazioneTrading.giorniGiro
  profittoGiornaliero: number
  investimento: number // ISK necessari per un giro
  concorrentiAcquisto: number
  concorrentiVendita: number
  merceInVendita: number // pezzi in vendita in stazione, di tutti i venditori
  prezzoSubitoAcquisto: number // per comprare subito: il venditore più economico
  prezzoSubitoVendita: number // per vendere subito: il compratore migliore
  quotaAcquisti: number // parte delle vendite che va agli ordini di acquisto (velocità)
  storia: GiornoStorico[] // ultimi 30 giorni, per il grafico
  media30: number
  variazione7: number
  segnali: Segnale[]
  rischio: Rischio
  misure: Misure // tutto ciò che serve all'algoritmo di scelta
  profittoAtteso: number // profitto stimato corretto per il rischio
  fattori: Fattore[] // cosa ha abbassato il profitto atteso
  prezzi: FontePrezzi
  valutazioneTrading?: ValutazioneTrading // dello scenario applicato
  scenari?: Partial<Record<ScenarioTrading, ValutazioneTrading>> // tutte e tre, per cambiare scenario senza rifare la ricerca
  tariffeTrading?: TariffeTrading
  categoriaTrading?: string
  // Tarata sui tuoi ordini veri in questa stazione (fattore sulla quota personale), se i dati bastano
  // Correzioni dai tuoi riempimenti, una per lato che ha dati sufficienti
  calibrazione?: { acquisto: boolean; fattore: number; affidabilita: 'media' | 'alta'; ordini: number; giorni: number }[]
}

/** Da dove vengono i prezzi di compra e vendi */
export interface FontePrezzi {
  fonte: 'ccp' | 'fuzzwork' // ccp = ordini veri letti adesso; fuzzwork = riassunto, può avere mezz'ora
  ora: number
  esche: number // ordini-esca ignorati
}

interface OrdineEsi {
  order_id?: number
  location_id: number
  system_id: number
  issued: string
  is_buy_order: boolean
  price: number
  volume_remain: number
  min_volume?: number
  range: string
}

interface LatoFuzzwork {
  max: string
  min: string
  orderCount: string
  volume: string
}
type RispostaFuzzwork = Record<string, { buy: LatoFuzzwork; sell: LatoFuzzwork }>

export type Avanzamento = (testo: string) => void

/** Filtri scelti da te nella ricerca delle occasioni (null = nessun limite). */
export interface FiltriRicerca {
  categoria: string | null // ramo principale del mercato, nome inglese di CCP (es. «Ammunition & Charges»)
  prezzoMin: number | null // prezzo d'acquisto per pezzo, ISK
  prezzoMax: number | null
  margineMin: number | null // frazione: 0,1 = 10%
  pezziGiornoMin: number | null // pezzi venduti al giorno nella regione
  tipi: number[] | null // ricerca per nome: solo questi oggetti, anche se non convengono
}

export const NESSUN_FILTRO: FiltriRicerca = {
  categoria: null,
  prezzoMin: null,
  prezzoMax: null,
  margineMin: null,
  pezziGiornoMin: null,
  tipi: null,
}

/** Ramo principale del mercato di un oggetto (es. «Ships»), o null se non è sul mercato. */
export async function categoriaDi(typeId: number): Promise<string | null> {
  const info = await infoOggetto(typeId)
  return info.market_group_id ? ((await percorsoGruppo(info.market_group_id))[0] ?? null) : null
}

const cache = new Map<string, { quando: number; dati: Occasione[] }>()
const DIECI_MINUTI = 10 * 60_000

export async function cercaOccasioni(
  hub: Hub,
  budget: number,
  tasse: Tasse,
  avanza: Avanzamento,
  forza = false,
  filtri: FiltriRicerca = NESSUN_FILTRO,
  tipiGiaImpegnati: ReadonlySet<number> = new Set(),
): Promise<Occasione[]> {
  const chiave = `${hub.stazione}:${budget}:${tasse.vendita}:${tasse.broker}:${JSON.stringify(filtri)}:${[...tipiGiaImpegnati].sort((a,b) => a-b).join(',')}`
  // Cercato per nome: lo mostro anche se non passa i controlli, così vedi perché conviene o no
  const perNome = filtri.tipi ? new Set(filtri.tipi) : null
  const margineMinimo = Math.max(RICERCA.margineMinimo, filtri.margineMin ?? 0)
  const c = cache.get(chiave)
  if (!forza && c && Date.now() - c.quando < DIECI_MINUTI) return c.dati
  const calibrazioni = leggiCalibrazioni()

  // 1. Tutti gli oggetti con ordini nella regione
  avanza('1/5 · ' + t('Elenco degli oggetti in vendita a {hub}…', { hub: hub.nome }))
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
    avanza('2/5 · ' + t('Prezzi di {hub}: {fatti}/{totale} blocchi', { hub: hub.nome, fatti, totale: blocchi.length }))
  })

  // 3. Primo filtro: margine netto e budget
  const costoAcquisto = 1 + tasse.broker
  const ricavoVendita = 1 - tasse.broker - tasse.vendita
  const tuttiCandidati = Object.entries(prezzi)
    .map(([id, p]) => {
      // Gli oggetti con ordini già aperti si gestiscono da «I miei ordini»:
      // non duplicare esposizione e non fare concorrenza ai propri ordini.
      if (tipiGiaImpegnati.has(Number(id))) return null
      const maxAcq = Number(p.buy.max)
      const minVen = Number(p.sell.min)
      if (perNome && !perNome.has(Number(id))) return null
      if (!(maxAcq > 0 && minVen > 0)) return null
      const acquisto = prezzoSopra(maxAcq)
      const vendita = prezzoSotto(minVen)
      const guadagno = vendita * ricavoVendita - acquisto * costoAcquisto
      const margine = guadagno / (acquisto * costoAcquisto)
      if (!perNome) {
        if (Number(p.buy.orderCount) < RICERCA.ordiniMinimiPerLato) return null
        if (Number(p.sell.orderCount) < RICERCA.ordiniMinimiPerLato) return null
        if (acquisto > budget || vendita <= acquisto) return null
        if (margine < margineMinimo || margine > RICERCA.margineMassimo) return null
        if (filtri.prezzoMin !== null && acquisto < filtri.prezzoMin) return null
        if (filtri.prezzoMax !== null && acquisto > filtri.prezzoMax) return null
      }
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
        subitoAcquisto: minVen,
        subitoVendita: maxAcq,
      }
    })
    .filter((x) => x !== null)
    .sort((a, b) => b.stima - a.stima)

  // Categoria scelta: tengo i migliori di quella categoria (le categorie si leggono una volta sola)
  let candidati = tuttiCandidati.slice(0, RICERCA.candidatiDaVerificare)
  if (filtri.categoria && !perNome) {
    candidati = []
    for (let i = 0; i < tuttiCandidati.length && candidati.length < RICERCA.candidatiDaVerificare; i += 24) {
      const blocco = tuttiCandidati.slice(i, i + 24)
      const categorie = await Promise.all(blocco.map((k) => categoriaDi(k.typeId).catch(() => null)))
      blocco.forEach((k, j) => categorie[j] === filtri.categoria && candidati.push(k))
      avanza(
        '2/5 · ' +
          t('Cerco gli oggetti della categoria: {fatti}/{totale} controllati, {trovati} trovati', {
            fatti: Math.min(i + 24, tuttiCandidati.length),
            totale: tuttiCandidati.length,
            trovati: candidati.length,
          }),
      )
    }
  }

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
      const oggi = giorno(0)
      // L'API non promette l'ordine del vettore; il giorno corrente è incompleto.
      storia.sort((a, b) => a.date.localeCompare(b.date))
      const ultimi30 = storia.filter((g) => g.date >= giorno(30) && g.date < oggi)
      const ultimi7 = ultimi30.filter((g) => g.date >= giorno(7))
      // Scambiato quasi ogni giorno e da abbastanza tempo: niente fiammate da evento.
      const costante = ultimi30.length >= RICERCA.giorniAttiviMinimi
      const vecchio = storia.length > 0 && storia[0].date <= giorno(RICERCA.storiaMinimaGiorni)
      // Volume prudente: il più basso tra media a 7 e a 30 giorni (scarta i picchi passati).
      const volume = Math.min(
        ultimi30.reduce((s, g) => s + g.volume, 0) / 30,
        ultimi7.reduce((s, g) => s + g.volume, 0) / 7,
      )
      const volumeMinimo = Math.max(RICERCA.volumeMinimoGiornaliero, filtri.pezziGiornoMin ?? 0)
      if (perNome || (costante && vecchio && volume >= volumeMinimo)) {
        const pezzi = Math.max(
          perNome ? 1 : 0,
          Math.floor(Math.min(volume * RICERCA.quotaMercato, budget / k.acquisto)),
        )
        if (pezzi >= 1) {
          const giorni = ultimi30.map((g) => ({
            data: g.date,
            media: g.average,
            alto: g.highest,
            basso: g.lowest,
            volume: g.volume,
          }))
          const a = analizza(giorni, k.acquisto, k.vendita, volume, k.merceInVendita, k.concorrentiVendita)
          // Prima selezione con il motore nuovo, sui prezzi di Fuzzwork: serve SOLO a scegliere chi
          // controllare con gli ordini veri di CCP (la valutazione finale si rifà con quelli).
          // Chi non passerebbe comunque (ordini che lo storico dice non si riempiono, prezzi fuori
          // norma) non occupa un posto tra i finalisti; gli altri si ordinano per profitto realistico.
          const pre = perNome
            ? null
            : valutaTrading(
                { acquisto: k.acquisto, vendita: k.vendita, budget, tasse, storia: giorni, prezziConfermati: true, oraPrezzi: Date.now() },
                parametriScenario('ottimistico', fattoriCalibrati(calibrazioni, k.typeId, hub.stazione)), // il più largo: gli altri scenari scartano solo di più
              )
          if (!pre || pre.ammissibile) risultati.push({
            merceInVendita: k.merceInVendita,
            prezzoSubitoAcquisto: k.subitoAcquisto,
            prezzoSubitoVendita: k.subitoVendita,
            quotaAcquisti: LOGICA_TRADING.quotaFlussoAcquisto,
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
            prezzi: { fonte: 'fuzzwork', ora: Date.now(), esche: 0 },
            typeId: k.typeId,
            nome: '',
            prezzoAcquisto: k.acquisto,
            prezzoVendita: k.vendita,
            guadagnoUnitario: k.guadagno,
            margine: k.margine,
            volumeGiornaliero: volume,
            pezziAlGiorno: pezzi,
            profittoGiornaliero: pre ? pre.profittoGiornaliero : k.guadagno * pezzi,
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
      avanza('3/5 · ' + t('Vendite reali: {fatti}/{totale} oggetti controllati', { fatti: controllati, totale: candidati.length }))
  })

  // 5. Solo prodotti normali del mercato: niente SKIN, oggetti da evento o legacy
  avanza('4/5 · ' + t('Escludo oggetti da evento e legacy e cerco le trappole…'))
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

  // 6. Prezzi in tempo reale e guerra dei prezzi, dagli ordini veri di CCP (aggiornati ogni 5 minuti).
  //    Il riassunto di Fuzzwork può avere mezz'ora: per i finalisti ricalcolo tutto dagli ordini.
  avanza('5/5 · ' + t('Prezzi in tempo reale da CCP…'))
  const unOraFa = new Date(Date.now() - 3_600_000).toISOString()
  const scartati = new Set<Occasione>()
  await inParallelo(migliori, 6, async (o) => {
    try {
      const percorso = `/markets/${hub.regione}/orders?type_id=${o.typeId}&order_type=all`
      const ordini = await esiGetTutte<OrdineEsi>(percorso)
      const sistemi = [...new Set(ordini.filter((x) => x.is_buy_order && x.location_id !== hub.stazione &&
        x.system_id !== hub.sistema && /^\d+$/.test(x.range) && Number(x.range) > 0).map((x) => x.system_id))]
      const distanze = new Map<number, number>()
      await inParallelo(sistemi, 3, async (id) => { distanze.set(id, await salti(id, hub.sistema)) })
      const vivo = prezziVivi(ordini, hub, o.volumeGiornaliero, distanze)
      if (!vivo) { scartati.add(o); return }
      if (vivo) {
        const acquisto = prezzoSopra(vivo.migliorAcquisto)
        const vendita = prezzoSotto(vivo.migliorVendita)
        const guadagno = vendita * ricavoVendita - acquisto * costoAcquisto
        const margine = guadagno / (acquisto * costoAcquisto)
        const pezzi = Math.max(
          perNome ? 1 : 0,
          Math.floor(Math.min(o.volumeGiornaliero * RICERCA.quotaMercato, budget / acquisto)),
        )
        // Con i prezzi di adesso l'affare non c'è più: lo tolgo (se non l'hai cercato per nome)
        const fuoriPrezzo =
          (filtri.prezzoMin !== null && acquisto < filtri.prezzoMin) ||
          (filtri.prezzoMax !== null && acquisto > filtri.prezzoMax)
        if (
          !perNome &&
          (vendita <= acquisto || margine < margineMinimo || margine > RICERCA.margineMassimo || pezzi < 1 || fuoriPrezzo)
        ) {
          scartati.add(o)
          return
        }
        const a = analizza(o.storia, acquisto, vendita, o.volumeGiornaliero, vivo.merceInVendita, vivo.venditori)
        Object.assign(o, {
          prezzoAcquisto: acquisto,
          prezzoVendita: vendita,
          guadagnoUnitario: guadagno,
          margine,
          pezziAlGiorno: pezzi,
          profittoGiornaliero: guadagno * pezzi,
          investimento: acquisto * costoAcquisto * pezzi,
          concorrentiAcquisto: vivo.compratori,
          concorrentiVendita: vivo.venditori,
          merceInVendita: vivo.merceInVendita,
          prezzoSubitoAcquisto: vivo.migliorVendita,
          prezzoSubitoVendita: vivo.migliorAcquisto,
          media30: a.media30,
          variazione7: a.variazione7,
          segnali: a.segnali,
          rischio: livelloRischio(a.segnali),
          prezzi: { fonte: 'ccp', ora: orariEsi(percorso)?.dati.getTime() ?? 0, esche: vivo.esche },
        })
        Object.assign(o.misure, {
          profittoStimato: guadagno * pezzi,
          pezziAlGiorno: pezzi,
          investimento: acquisto * costoAcquisto * pezzi,
          prezzoAcquisto: acquisto,
          prezzoVendita: vendita,
          giorniDiMerce: a.giorniDiMerce,
        })

        // Il piano completo usa capitale comprensivo di commissioni/reinserimenti,
        // quantità intere e SOMMA dei tempi di acquisto e vendita.
        o.storia = normalizzaStoria(o.storia, Date.now())
        const scenari: Partial<Record<ScenarioTrading, ValutazioneTrading>> = {}
        // I tuoi riempimenti veri in questa stazione correggono la quota personale (solo con dati sufficienti)
        // Acquisti e vendite separati: ogni lato usa solo i suoi dati, con la sua affidabilità
        const fattori = fattoriCalibrati(calibrazioni, o.typeId, hub.stazione)
        const lati = ([true, false] as const).flatMap((acq) => {
          const cal = calibrazioni.get(chiaveCalibrazione(o.typeId, hub.stazione, acq))
          return cal && cal.affidabilita !== 'bassa'
            ? [{ acquisto: acq, fattore: cal.fattore, affidabilita: cal.affidabilita, ordini: cal.ordini, giorni: cal.giorni }]
            : []
        })
        if (lati.length) o.calibrazione = lati
        for (const nome of Object.keys(SCENARI_TRADING) as ScenarioTrading[])
          scenari[nome] = valutaTrading({ acquisto, vendita, budget, tasse, storia: o.storia,
            prezziConfermati: true, oraPrezzi: o.prezzi.ora }, parametriScenario(nome, fattori))
        o.scenari = scenari
        o.tariffeTrading = { broker: tasse.broker, vendita: tasse.vendita }
        o.categoriaTrading = await categoriaDi(o.typeId).catch(() => null) ?? 'unknown'
        // Anche la ricerca per nome non può trasformare un dato mancante in un consiglio operativo.
        const scelto = Object.values(scenari).some((v) => v?.ammissibile && v.costi)
          ? conScenario(o, scenari[SCENARIO_RIFERIMENTO]?.ammissibile ? SCENARIO_RIFERIMENTO : 'ottimistico')
          : null
        if (!scelto) { scartati.add(o); return }
        Object.assign(o, scelto)
      }
      const cambi = ordini.filter((x) => x.location_id === hub.stazione && x.issued >= unOraFa).length
      o.misure.cambiUltimaOra = cambi
      const s = segnaleGuerraPrezzi(cambi)
      if (s) {
        o.segnali.push(s)
        o.rischio = livelloRischio(o.segnali)
      }
    } catch {
      // Fuzzwork serve a scoprire candidati, non ad autorizzare prezzi non verificati.
      scartati.add(o)
    }
  })
  for (let i = migliori.length - 1; i >= 0; i--) if (scartati.has(migliori[i])) migliori.splice(i, 1)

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

// ---------- prezzi in tempo reale ----------

export interface PrezziVivi {
  migliorAcquisto: number // il miglior ordine di acquisto che fa davvero concorrenza a te
  migliorVendita: number
  compratori: number
  venditori: number
  merceInVendita: number
  esche: number
}

/**
 * Dai veri ordini della regione: i prezzi da battere nella stazione dell'hub.
 * - In vendita contano gli ordini nella stazione.
 * - In acquisto contano anche gli ordini fuori stazione che arrivano fin lì (raggio «region»,
 *   o un raggio più ampio della stazione nello stesso sistema): si prendono la stessa merce.
 * - Anche i piccoli ordini e gli acquisti con min_volume elevato restano nel book:
 *   non si presume che un ordine piccolo sia falso. Un min_volume alto può rendere
 *   la quotazione prudente, mai autorizzare a ignorare una vendita immediatamente eseguibile.
 */
export function prezziVivi(ordini: OrdineEsi[], hub: Hub, _volumeGiornaliero: number,
  distanze: ReadonlyMap<number, number> = new Map()): PrezziVivi | null {
  const validi = ordini.filter((x) => Number.isFinite(x.price) && x.price > 0 &&
    Number.isSafeInteger(x.volume_remain) && x.volume_remain > 0 && Number.isFinite(Date.parse(x.issued)))
  const vendite = validi.filter((x) => !x.is_buy_order && x.location_id === hub.stazione)
  // Per i raggi numerici da altri sistemi servirebbe la distanza esatta: senza
  // tale dato non dichiarare questo book completo/verificato.
  if (validi.some((x) => x.is_buy_order && x.location_id !== hub.stazione &&
      x.system_id !== hub.sistema && /^\d+$/.test(x.range) && Number(x.range) > 0 && !distanze.has(x.system_id))) return null
  const acquisti = validi.filter(
    (x) =>
      x.is_buy_order &&
      (x.location_id === hub.stazione ||
        x.range === 'region' ||
        (x.system_id === hub.sistema && x.range !== 'station') ||
        (/^\d+$/.test(x.range) && distanze.has(x.system_id) && distanze.get(x.system_id)! <= Number(x.range))),
  )
  // Anche UN pezzo al prezzo migliore è un ordine reale. Ignorarlo può far
  // suggerire un acquisto che incrocia subito una vendita, distruggendo il margine.
  const veroVendita = vendite
  const veroAcquisto = acquisti
  if (!veroVendita.length || !veroAcquisto.length) return null
  const migliorVendita = Math.min(...veroVendita.map((x) => x.price))
  const migliorAcquisto = Math.max(...veroAcquisto.map((x) => x.price))
  const esche =
    vendite.filter((x) => x.price < migliorVendita).length + acquisti.filter((x) => x.price > migliorAcquisto).length
  return {
    migliorAcquisto,
    migliorVendita,
    compratori: veroAcquisto.length,
    venditori: veroVendita.length,
    merceInVendita: vendite.reduce((s, x) => s + x.volume_remain, 0),
    esche,
  }
}

// ---------- gruppi di mercato ----------

const percorsiGruppi = new Map<number, Promise<string[]>>()

/** Il percorso di un gruppo di mercato, es. ["Ship Equipment", "Hull & Armor", …]. */
export function percorsoGruppo(id: number): Promise<string[]> {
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

/** Parametri del motore per uno scenario dei volumi (tutti provvisori). */
export const parametriScenario = (nome: ScenarioTrading, fattori = { acquisto: 1, vendita: 1 }) => ({
  ...LOGICA_TRADING,
  ...SCENARI_TRADING[nome],
  quotaPersonaleAcquisto: Math.min(1, SCENARI_TRADING[nome].quotaPersonale * fattori.acquisto),
  quotaPersonaleVendita: Math.min(1, SCENARI_TRADING[nome].quotaPersonale * fattori.vendita),
})

/**
 * L'occasione vista con uno scenario dei volumi: quantità, tempi e profitto di quello scenario.
 * null se in quello scenario non passa i controlli (flusso, margine, ribasso di prova…).
 */
export function conScenario(o: Occasione, nome: ScenarioTrading): Occasione | null {
  const v = o.scenari?.[nome]
  if (!o.scenari) return o // ricerca vecchia, senza scenari
  if (!v?.ammissibile || !v.costi) return null
  return {
    ...o,
    valutazioneTrading: v,
    pezziAlGiorno: v.quantita, // nome legacy: quantità PER GIRO
    profittoGiornaliero: v.profittoGiornaliero,
    investimento: v.costi.capitaleNecessario,
    guadagnoUnitario: v.costi.netto / v.quantita,
    margine: v.costi.rendimento,
    misure: {
      ...o.misure,
      profittoStimato: v.profittoGiornaliero,
      pezziAlGiorno: v.quantita / v.giorniGiro,
      investimento: v.costi.capitaleNecessario,
    },
  }
}
