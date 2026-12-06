// I tuoi ordini e il confronto con i concorrenti nella stessa stazione.
import { esiGet, esiGetTutte, esiPost } from './esi'
import { salti } from './impostazioni'
import { haPermesso } from './eveAuth'
import { t } from './lingua'
import type { Modifica } from './modifiche'
import { prezzoSopra, prezzoSotto } from './prezzi'
import { giorniPerRiempire, scambiDi } from './velocita'

interface OrdineMio {
  order_id: number
  type_id: number
  location_id: number
  region_id: number
  price: number
  volume_remain: number
  volume_total: number
  is_buy_order?: boolean
  issued: string
  duration: number
}

interface OrdineMercato {
  order_id: number
  type_id: number
  location_id: number
  price: number
  is_buy_order: boolean
  volume_remain: number
  issued?: string
  system_id?: number
  range?: string // per gli ordini di acquisto: station, solarsystem, region o numero di salti
}

// Il mercato di CCP si aggiorna ogni 5 minuti: per così tanto, dopo che hai premuto «Fatto»,
// vale il prezzo che hai registrato tu; dopo, vale quello che CCP vede davvero.
const ATTESA_MERCATO = 6 * 60_000

export type StatoOrdine = 'migliore' | 'superato' | 'solo' | 'sconosciuto'

export interface OrdineAnalizzato {
  id: number
  typeId: number
  nome: string
  luogo: string
  luogoId: number
  regioneId: number
  acquisto: boolean
  prezzo: number
  rimanenti: number
  totali: number
  scadenza: Date
  stato: StatoOrdine
  prezzoConcorrente: number | null
  prezzoConsigliato: number | null
  davanti: number // pezzi degli altri che vengono serviti prima di te
  venditeGiorno: number | null // pezzi venduti al giorno nella regione
  quotaLato: number | null // parte di quelle vendite che va al tuo lato (acquisto o vendita)
  davantiLontani: number // pezzi di compratori di altre stazioni il cui raggio arriva fino a te
  riempimentoGiorni: number | null // tempo stimato per riempire quello che resta dell'ordine
  riempimentoDopoModifica: number | null // lo stesso tempo se metti il prezzo consigliato
  prezzoSubito: number | null // per comprare o vendere subito: il venditore più economico o il compratore migliore in stazione
  ultimaModifica: number // millisecondi epoch: da CCP o dalla tua ultima modifica registrata
}

// Le strutture dei giocatori hanno id oltre mille miliardi.
const eStruttura = (id: number) => id >= 1_000_000_000_000

const nomiCache = new Map<number, string>()

async function nomi(ids: number[]): Promise<void> {
  const mancanti = [...new Set(ids)].filter((id) => !nomiCache.has(id))
  const pubblici = mancanti.filter((id) => !eStruttura(id))
  for (let i = 0; i < pubblici.length; i += 900) {
    const r = await esiPost<{ id: number; name: string }[]>(
      '/universe/names',
      pubblici.slice(i, i + 900),
    )
    r.forEach((x) => nomiCache.set(x.id, x.name))
  }
  for (const id of mancanti.filter(eStruttura)) {
    try {
      const s = await esiGet<{ name: string }>(`/universe/structures/${id}`, true)
      nomiCache.set(id, s.name)
    } catch {
      nomiCache.set(id, t('Struttura {id}', { id }))
    }
  }
}

/** Il miglior prezzo di vendita degli altri in un luogo (null se nessuno vende lì). */
export async function migliorVenditaAltrui(
  regione: number,
  luogo: number,
  typeId: number,
  mieiOrdini: Set<number>,
): Promise<number | null> {
  const ordini = eStruttura(luogo)
    ? (await esiGetTutte<OrdineMercato>(`/markets/structures/${luogo}`, true)).map((o) => ({ ...o, location_id: luogo }))
    : await esiGetTutte<OrdineMercato>(`/markets/${regione}/orders?type_id=${typeId}&order_type=sell`)
  const prezzi = ordini
    .filter((o) => o.type_id === typeId && o.location_id === luogo && !o.is_buy_order && !mieiOrdini.has(o.order_id))
    .map((o) => o.price)
  return prezzi.length ? Math.min(...prezzi) : null
}

/** Ordini di mercato visibili dove hai i tuoi ordini, raggruppati per luogo e oggetto. */
async function concorrenti(miei: OrdineMio[]): Promise<Map<string, OrdineMercato[]>> {
  const mappa = new Map<string, OrdineMercato[]>()
  const chiave = (luogo: number, tipo: number) => `${luogo}:${tipo}`
  const aggiungi = (o: OrdineMercato) => {
    const k = chiave(o.location_id, o.type_id)
    const elenco = mappa.get(k)
    if (elenco) elenco.push(o)
    else mappa.set(k, [o])
  }
  const cercati = new Set(miei.map((o) => chiave(o.location_id, o.type_id)))

  // Stazioni NPC: mercato della regione, un oggetto alla volta.
  const regionali = new Map<string, { regione: number; tipo: number }>()
  miei
    .filter((o) => !eStruttura(o.location_id))
    .forEach((o) => regionali.set(`${o.region_id}:${o.type_id}`, { regione: o.region_id, tipo: o.type_id }))

  await inParallelo([...regionali.values()], 6, async ({ regione, tipo }) => {
    const ordini = await esiGetTutte<OrdineMercato>(
      `/markets/${regione}/orders?type_id=${tipo}&order_type=all`,
    )
    ordini.filter((o) => cercati.has(chiave(o.location_id, o.type_id))).forEach(aggiungi)
    // Tutta la regione, solo per stimare il tempo di riempimento degli acquisti
    mappa.set(`regione:${regione}:${tipo}`, ordini)
  })

  // Strutture dei giocatori: serve il permesso di attracco; se manca, restano «sconosciuto».
  const strutture = [...new Set(miei.map((o) => o.location_id).filter(eStruttura))]
  await inParallelo(strutture, 2, async (id) => {
    try {
      const ordini = await esiGetTutte<OrdineMercato>(`/markets/structures/${id}`, true)
      ordini.forEach((o) => {
        const conLuogo = { ...o, location_id: id }
        if (cercati.has(chiave(id, o.type_id))) aggiungi(conLuogo)
      })
    } catch {
      /* nessun accesso al mercato di questa struttura */
    }
  })
  return mappa
}

/** Un ordine di acquisto compra anche dalle stazioni vicine, fino al suo raggio: arriva fino alla tua? */
async function arrivaFinoA(x: OrdineMercato, luogo: number, sistema: number | undefined): Promise<boolean> {
  if (x.location_id === luogo) return true
  const raggio = x.range ?? 'station'
  if (raggio === 'region') return true
  if (raggio === 'station' || sistema === undefined || x.system_id === undefined) return false
  if (x.system_id === sistema) return true
  const n = Number(raggio)
  if (raggio === 'solarsystem' || !Number.isFinite(n)) return false
  try {
    return (await salti(x.system_id, sistema)) <= n
  } catch {
    return false
  }
}

export async function inParallelo<T>(voci: T[], quanti: number, lavoro: (v: T) => Promise<void>) {
  let i = 0
  const operai = Array.from({ length: Math.min(quanti, voci.length) }, async () => {
    while (i < voci.length) await lavoro(voci[i++])
  })
  await Promise.all(operai)
}

export async function caricaOrdini(
  characterId: number,
  modifiche: Record<number, Modifica> = {},
): Promise<OrdineAnalizzato[]> {
  const miei = await esiGet<OrdineMio[]>(`/characters/${characterId}/orders`, true)
  if (miei.length === 0) return []

  const mieiId = new Set(miei.map((o) => o.order_id))
  const [mercato] = await Promise.all([
    concorrenti(miei),
    nomi([...miei.map((o) => o.type_id), ...miei.map((o) => o.location_id)]),
  ])

  const analizzati = await Promise.all(
    miei.map(async (o) => {
      const acquisto = !!o.is_buy_order
      const delLuogo = mercato.get(`${o.location_id}:${o.type_id}`) ?? []
      // Il mercato (aggiornato ogni 5 minuti) è più fresco dei tuoi ordini (ogni 20): se c'è, vale lui.
      const sulMercato = delLuogo.find((x) => x.order_id === o.order_id)
      const prezzoCcp = sulMercato?.price ?? o.price
      const emesso = Math.max(
        new Date(o.issued).getTime(),
        sulMercato?.issued ? new Date(sulMercato.issued).getTime() : 0,
      )
      // Il prezzo che hai registrato con «Fatto» vale solo finché CCP non ha avuto il tempo di vederlo.
      const locale = modifiche[o.order_id]
      const usaLocale =
        !!locale &&
        locale.quando > emesso &&
        locale.prezzo !== prezzoCcp &&
        (!sulMercato || Date.now() - locale.quando < ATTESA_MERCATO)
      const prezzo = usaLocale ? locale.prezzo : prezzoCcp
      const ultimaModifica = Math.max(emesso, usaLocale || locale?.prezzo === prezzoCcp ? (locale?.quando ?? 0) : 0)
      const rimanenti = sulMercato?.volume_remain ?? o.volume_remain
      const visto = mercato.has(`${o.location_id}:${o.type_id}`)

      // Concorrenti: solo gli ordini nella tua stazione (anche se nel gioco un compratore
      // di una stazione vicina, con un raggio ampio, può comprare prima di te).
      const altri = delLuogo.filter((x) => x.is_buy_order === acquisto && !mieiId.has(x.order_id))

      // Chi viene servito prima di te: prezzo migliore, oppure stesso prezzo ma ordine più vecchio.
      const primaDiMe = altri.filter((x) =>
        x.price === prezzo
          ? !!x.issued && new Date(x.issued).getTime() < emesso
          : acquisto
            ? x.price > prezzo
            : x.price < prezzo,
      )
      const davanti = primaDiMe.reduce((s, x) => s + x.volume_remain, 0)

      // Velocità: quanti pezzi arrivano al giorno dal tuo lato e quanto ci vuole a riempire l'ordine
      const scambi = await scambiDi(o.region_id, o.type_id)
      // Per il tempo contano anche i compratori di altre stazioni con un raggio che arriva fino
      // alla tua: nel gioco prendono la merce prima di te (lo stato invece guarda solo la tua stazione).
      let davantiLontani = 0
      let lontaniCheArrivano: OrdineMercato[] = []
      if (acquisto) {
        const sistema = sulMercato?.system_id ?? delLuogo.find((x) => x.system_id)?.system_id
        const lontani = (mercato.get(`regione:${o.region_id}:${o.type_id}`) ?? []).filter(
          (x) =>
            x.is_buy_order &&
            x.location_id !== o.location_id &&
            !mieiId.has(x.order_id) &&
            (x.price > prezzo || (x.price === prezzo && !!x.issued && new Date(x.issued).getTime() < emesso)),
        )
        const arrivano = await Promise.all(lontani.map((x) => arrivaFinoA(x, o.location_id, sistema)))
        lontaniCheArrivano = lontani.filter((_, i) => arrivano[i])
        davantiLontani = lontaniCheArrivano.reduce((s, x) => s + x.volume_remain, 0)
      }
      const riempimentoGiorni = scambi
        ? giorniPerRiempire(
            rimanenti,
            davanti + davantiLontani,
            scambi.venditeGiorno,
            acquisto ? scambi.quotaAcquisti : 1 - scambi.quotaAcquisti,
          )
        : null
      // Il prezzo per fare subito: compri dal venditore più economico o vendi al compratore migliore
      const opposti = delLuogo.filter((x) => x.is_buy_order !== acquisto && !mieiId.has(x.order_id)).map((x) => x.price)
      const prezzoSubito = opposti.length ? (acquisto ? Math.min(...opposti) : Math.max(...opposti)) : null

      let stato: StatoOrdine = 'sconosciuto'
      let migliore: number | null = null
      if (altri.length > 0) {
        const primo = altri.reduce((m, x) => ((acquisto ? x.price > m.price : x.price < m.price) ? x : m))
        migliore = primo.price
        stato = primaDiMe.length > 0 ? 'superato' : 'migliore'
      } else if (visto || !eStruttura(o.location_id)) {
        stato = 'solo'
      }

      const consigliato =
        stato === 'superato' && migliore !== null
          ? acquisto
            ? prezzoSopra(migliore)
            : prezzoSotto(migliore)
          : null

      // Dopo la modifica sei primo in stazione: restano davanti solo i compratori lontani che pagano di più
      const riempimentoDopoModifica =
        scambi && consigliato !== null
          ? giorniPerRiempire(
              rimanenti,
              acquisto ? lontaniCheArrivano.filter((x) => x.price > consigliato).reduce((s, x) => s + x.volume_remain, 0) : 0,
              scambi.venditeGiorno,
              acquisto ? scambi.quotaAcquisti : 1 - scambi.quotaAcquisti,
            )
          : null

      return {
        o, acquisto, prezzo, rimanenti, emesso, ultimaModifica, stato, migliore, consigliato, davanti, riempimentoDopoModifica,
        venditeGiorno: scambi?.venditeGiorno ?? null,
        quotaLato: scambi ? (acquisto ? scambi.quotaAcquisti : 1 - scambi.quotaAcquisti) : null,
        davantiLontani,
        riempimentoGiorni,
        prezzoSubito,
      }
    }),
  )

  return analizzati
    .map((a): OrdineAnalizzato => {
      const { o } = a
      return {
        id: o.order_id,
        typeId: o.type_id,
        nome: nomiCache.get(o.type_id) ?? t('Oggetto {id}', { id: o.type_id }),
        luogo: nomiCache.get(o.location_id) ?? t('Luogo {id}', { id: o.location_id }),
        luogoId: o.location_id,
        regioneId: o.region_id,
        acquisto: a.acquisto,
        prezzo: a.prezzo,
        rimanenti: a.rimanenti,
        totali: o.volume_total,
        scadenza: new Date(a.emesso + o.duration * 86_400_000),
        stato: a.stato,
        prezzoConcorrente: a.migliore,
        prezzoConsigliato: a.consigliato,
        davanti: a.davanti,
        venditeGiorno: a.venditeGiorno,
        quotaLato: a.quotaLato,
        davantiLontani: a.davantiLontani,
        riempimentoGiorni: a.riempimentoGiorni,
        riempimentoDopoModifica: a.riempimentoDopoModifica,
        prezzoSubito: a.prezzoSubito,
        ultimaModifica: a.ultimaModifica,
      }
    })
    .sort((a, b) => ordineStato[a.stato] - ordineStato[b.stato] || a.nome.localeCompare(b.nome))
}

const ordineStato: Record<StatoOrdine, number> = { superato: 0, sconosciuto: 1, migliore: 2, solo: 3 }

export const PERMESSO_FINESTRE = 'esi-ui.open_window.v1'

/**
 * Chiede al client di EVE di aprire la finestra di mercato dell'oggetto (permesso esi-ui).
 * Attenzione: CCP risponde «ricevuto» anche se il gioco non è acceso con questo personaggio,
 * quindi il messaggio di riuscita dice che la richiesta è partita, non che la finestra è aperta.
 * Se va male, l'errore ha già un messaggio chiaro da mostrare.
 */
export async function apriNelGioco(typeId: number): Promise<void> {
  if (!haPermesso(PERMESSO_FINESTRE))
    throw new Error(t('Al tuo accesso manca il permesso per aprire le finestre nel gioco: premi «Esci» in alto e rientra.'))
  try {
    await esiPost(`/ui/openwindow/marketdetails?type_id=${typeId}`, undefined, true)
  } catch (e) {
    const stato = (e as { stato?: number }).stato
    if (stato === 401 || stato === 403)
      throw new Error(t('CCP non accetta il tuo accesso per aprire le finestre: premi «Esci» in alto e rientra.'))
    if (stato === 420 || stato === 429)
      throw new Error(t('Troppe richieste a CCP: aspetta un minuto e riprova.'))
    if (stato === undefined)
      throw new Error(t('Non riesco a contattare CCP: controlla la connessione e riprova.'))
    throw new Error(t('CCP non risponde in questo momento ({stato}): riprova tra poco.', { stato }))
  }
}

/** Messaggio da mostrare quando la richiesta è partita. */
export const testoFinestraInviata = () =>
  t('Richiesta mandata al gioco: la finestra si apre se EVE è acceso con questo stesso personaggio. Se non si apre, nel gioco apri una volta il mercato (Alt+R) e riprova: dopo funziona fino alla chiusura del gioco.')

export const PERMESSO_ROTTA = 'esi-ui.write_waypoint.v1'

/** Imposta nel client di EVE la rotta fino a una stazione, struttura o sistema (permesso esi-ui.write_waypoint). */
export async function impostaRotta(destinazione: number): Promise<void> {
  await esiPost(
    `/ui/autopilot/waypoint?destination_id=${destinazione}&add_to_beginning=false&clear_other_waypoints=true`,
    undefined,
    true,
  )
}
