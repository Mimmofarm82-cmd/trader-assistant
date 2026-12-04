// Trasporto tra hub: compri subito dagli ordini di vendita di un hub, porti la merce con la
// tua nave in un altro hub e lì la rivendi: subito, agli ordini di acquisto, oppure con un
// tuo ordine di vendita. Comprare e vendere lo fai sempre tu nel gioco.
//
// Fonti: Fuzzwork Market per il primo filtro sui prezzi, ESI per gli ordini veri,
// lo storico delle vendite, il volume degli oggetti e la rotta.
import { RICERCA, TRASPORTO, type Hub } from '../config'
import { esiGet, esiGetTutte, esiPost } from './esi'
import { t } from './lingua'
import { inParallelo } from './mercato'
import { infoOggetto, prodottoNormale, type Avanzamento } from './occasioni'
import { prezzoSotto } from './prezzi'
import type { Tasse } from './tasse'

export type ModoVendita = 'subito' | 'ordine'

/** Cosa ferma la quantità: i soldi, la stiva, gli ordini disponibili o le vendite a destinazione. */
export type Limite = 'budget' | 'stiva' | 'ordini' | 'mercato'

export interface Viaggio {
  typeId: number
  nome: string
  m3: number // volume imballato di un pezzo
  pezzi: number
  prezzoMassimoAcquisto: number // il prezzo più alto che paghi (ultimo ordine di vendita che svuoti)
  prezzoVendita: number // subito: il prezzo più basso a cui vendi; ordine: il prezzo del tuo ordine
  costo: number // ISK spesi all'origine
  ricavo: number // ISK incassati a destinazione, già al netto delle tasse
  profitto: number
  margine: number // profitto / costo
  limite: Limite
  vendutiAlGiorno: number // a destinazione, media prudente
  giorniPerVendere: number | null // solo con ordine di vendita
  avvisi: string[]
}

export interface Rotta {
  salti: number // rotta sicura
  sistemiNonSicuri: number // sistemi sotto 0,5 sulla rotta sicura (0 = tutta alta sicurezza)
  saltiPiuBreve: number
  nonSicuriPiuBreve: number
}

export interface VoceCarico {
  viaggio: Viaggio
  pezzi: number
  costo: number
  profitto: number
  m3: number
}

export interface Carico {
  voci: VoceCarico[]
  costo: number
  profitto: number
  m3: number
}

export interface RisultatoTrasporto {
  viaggi: Viaggio[]
  carico: Carico
  rotta: Rotta | null
}

export interface LatoFuzzwork {
  max: string
  min: string
  orderCount: string
  volume: string
  percentile: string // prezzo al 5% del volume: più affidabile del minimo
}
export type RispostaFuzzwork = Record<string, { buy: LatoFuzzwork; sell: LatoFuzzwork }>

interface OrdineMercato {
  location_id: number
  price: number
  volume_remain: number
  min_volume?: number
}

/** Prezzi migliori in una stazione, da Fuzzwork Market (a blocchi di 1000 oggetti). */
export async function prezziStazione(
  hub: Hub,
  tipi: number[],
  avanza: (fatti: number, totale: number) => void,
): Promise<RispostaFuzzwork> {
  const blocchi: number[][] = []
  for (let i = 0; i < tipi.length; i += 1000) blocchi.push(tipi.slice(i, i + 1000))
  const prezzi: RispostaFuzzwork = {}
  let fatti = 0
  await inParallelo(blocchi, 3, async (b) => {
    const r = await fetch(`https://market.fuzzwork.co.uk/aggregates/?station=${hub.stazione}&types=${b.join(',')}`)
    if (!r.ok) throw new Error(t('Il servizio prezzi (Fuzzwork) ha risposto {stato}', { stato: r.status }))
    Object.assign(prezzi, await r.json())
    avanza(++fatti, blocchi.length)
  })
  return prezzi
}

// ---------- rotta ----------

const sicurezze = new Map<number, Promise<number>>()
function sicurezza(sistema: number): Promise<number> {
  let p = sicurezze.get(sistema)
  if (!p) {
    p = esiGet<{ security_status: number }>(`/universe/systems/${sistema}`).then((s) => s.security_status)
    sicurezze.set(sistema, p)
  }
  return p
}

async function sistemiNonSicuri(sistemi: number[]): Promise<number> {
  const s = await Promise.all(sistemi.map(sicurezza))
  // Nel gioco la sicurezza si arrotonda a un decimale: 0,45 vale già 0,5.
  return s.filter((x) => Math.round(x * 10) / 10 < 0.5).length
}

const rotte = new Map<string, Promise<Rotta>>()

export function rottaTra(da: Hub, a: Hub): Promise<Rotta> {
  const k = `${da.sistema}:${a.sistema}`
  let p = rotte.get(k)
  if (!p) {
    p = (async () => {
      const [sicura, breve] = await Promise.all([
        esiGet<number[]>(`/route/${da.sistema}/${a.sistema}?flag=secure`),
        esiGet<number[]>(`/route/${da.sistema}/${a.sistema}?flag=shortest`),
      ])
      return {
        salti: sicura.length - 1,
        sistemiNonSicuri: await sistemiNonSicuri(sicura),
        saltiPiuBreve: breve.length - 1,
        nonSicuriPiuBreve: await sistemiNonSicuri(breve),
      }
    })()
    p.catch(() => rotte.delete(k))
    rotte.set(k, p)
  }
  return p
}

// ---------- ricerca ----------

export async function cercaTrasporti(
  da: Hub,
  a: Hub,
  budget: number,
  stiva: number,
  modo: ModoVendita,
  tasse: Tasse,
  avanza: Avanzamento,
): Promise<RisultatoTrasporto> {
  const rotta = rottaTra(da, a).catch(() => null)

  // 1. Oggetti in vendita nella regione di partenza
  avanza('1/5 · ' + t('Elenco degli oggetti in vendita a {hub}…', { hub: da.nome }))
  const tipi = await esiGetTutte<number>(`/markets/${da.regione}/types`)

  // 2. Prezzi migliori nelle due stazioni
  const [pDa, pA] = await Promise.all([
    prezziStazione(da, tipi, (f, n) =>
      avanza('2/5 · ' + t('Prezzi di {hub}: {fatti}/{totale} blocchi', { hub: da.nome, fatti: f, totale: n })),
    ),
    prezziStazione(a, tipi, (f, n) =>
      avanza('2/5 · ' + t('Prezzi di {hub}: {fatti}/{totale} blocchi', { hub: a.nome, fatti: f, totale: n })),
    ),
  ])

  // Quanto incassi per ogni ISK di prezzo a destinazione, tasse tolte.
  const netto = modo === 'subito' ? 1 - tasse.vendita : 1 - tasse.vendita - tasse.broker

  // 3. Primo filtro: margine dopo le tasse, con i prezzi migliori
  const grezzi = Object.entries(pDa)
    .map(([id, p]) => {
      const q = pA[id]
      if (!q) return null
      const acquisto = Number(p.sell.min)
      const vendita = modo === 'subito' ? Number(q.buy.max) : Number(q.sell.min) > 0 ? prezzoSotto(Number(q.sell.min)) : 0
      if (!(acquisto > 0 && vendita > 0) || acquisto > budget) return null
      const guadagno = vendita * netto - acquisto
      const margine = guadagno / acquisto
      if (margine < TRASPORTO.margineMinimo || margine > TRASPORTO.margineMassimo) return null
      const disponibili = Math.min(
        budget / acquisto,
        Number(p.sell.volume),
        modo === 'subito' ? Number(q.buy.volume) : Infinity,
      )
      return { typeId: Number(id), guadagno, disponibili, stima: guadagno * disponibili }
    })
    .filter((x) => x !== null)
    .sort((x, y) => y.stima - x.stima)
    .slice(0, TRASPORTO.candidatiVolume)

  // 4. Volume in m³: quanto ne entra nella stiva
  avanza('3/5 · ' + t('Controllo quanto spazio occupano gli oggetti…'))
  const conVolume: { typeId: number; m3: number; stima: number }[] = []
  await inParallelo(grezzi, 10, async (g) => {
    try {
      const info = await infoOggetto(g.typeId)
      const m3 = info.packaged_volume ?? info.volume ?? 0
      if (!(m3 > 0) || m3 > stiva) return
      conVolume.push({ typeId: g.typeId, m3, stima: g.guadagno * Math.min(g.disponibili, stiva / m3) })
    } catch {
      /* oggetto senza dati: lo saltiamo */
    }
  })
  conVolume.sort((x, y) => y.stima - x.stima)

  // Solo prodotti normali del mercato (niente SKIN, oggetti da evento o legacy)
  const daVerificare: typeof conVolume = []
  for (const c of conVolume) {
    if (daVerificare.length >= TRASPORTO.daVerificare) break
    if (await prodottoNormale(c.typeId)) daVerificare.push(c)
  }

  // 5. Ordini veri nelle due stazioni e vendite a destinazione
  const viaggi: Viaggio[] = []
  let controllati = 0
  await inParallelo(daVerificare, 6, async (c) => {
    try {
      const v = await calcolaViaggio(c.typeId, c.m3, da, a, budget, stiva, modo, netto)
      if (v) viaggi.push(v)
    } catch {
      /* ordini non leggibili: lo saltiamo */
    }
    controllati++
    if (controllati % 5 === 0)
      avanza('4/5 · ' + t('Ordini veri: {fatti}/{totale} oggetti controllati', { fatti: controllati, totale: daVerificare.length }))
  })

  viaggi.sort((x, y) => y.profitto - x.profitto)
  const migliori = viaggi.slice(0, TRASPORTO.quanti)
  avanza('5/5 · ' + t('Preparo il carico consigliato…'))
  const carico = caricoConsigliato(viaggi, budget, stiva)

  // 6. Nomi (dei migliori e di quelli nel carico)
  const conNome = [...new Set([...migliori, ...carico.voci.map((v) => v.viaggio)])]
  if (conNome.length) {
    const nomi = await esiPost<{ id: number; name: string }[]>('/universe/names', conNome.map((v) => v.typeId))
    conNome.forEach((v) => (v.nome = nomi.find((n) => n.id === v.typeId)?.name ?? t('Oggetto {id}', { id: v.typeId })))
  }

  return { viaggi: migliori, carico, rotta: await rotta }
}

async function calcolaViaggio(
  typeId: number,
  m3: number,
  da: Hub,
  a: Hub,
  budget: number,
  stiva: number,
  modo: ModoVendita,
  netto: number,
): Promise<Viaggio | null> {
  const [offerte, destinazione, storia] = await Promise.all([
    esiGetTutte<OrdineMercato>(`/markets/${da.regione}/orders?type_id=${typeId}&order_type=sell`),
    esiGetTutte<OrdineMercato>(
      `/markets/${a.regione}/orders?type_id=${typeId}&order_type=${modo === 'subito' ? 'buy' : 'sell'}`,
    ),
    esiGet<{ date: string; volume: number; highest: number }[]>(`/markets/${a.regione}/history?type_id=${typeId}`),
  ])

  const giorno = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)
  const ultimi30 = storia.filter((g) => g.date >= giorno(30))
  const ultimi7 = storia.filter((g) => g.date >= giorno(7))
  const vendutiAlGiorno = Math.min(
    ultimi30.reduce((s, g) => s + g.volume, 0) / 30,
    ultimi7.reduce((s, g) => s + g.volume, 0) / 7,
  )
  // Come nelle Occasioni: all'arrivo dev'essere scambiato quasi ogni giorno e da abbastanza
  // tempo, così restano fuori gli oggetti da evento o legacy finiti in rami normali del mercato.
  const costante = ultimi30.length >= RICERCA.giorniAttiviMinimi
  const vecchio = storia.length > 0 && storia[0].date <= giorno(RICERCA.storiaMinimaGiorni)
  if (!costante || !vecchio) return null

  // Lato partenza: ordini di vendita in stazione, dal più economico.
  const asks = offerte
    .filter((o) => o.location_id === da.stazione)
    .sort((x, y) => x.price - y.price)
    .map((o) => ({ prezzo: o.price, resto: o.volume_remain }))
  if (asks.length === 0) return null

  // Lato arrivo: subito → ordini di acquisto dal più alto (senza quantità minima);
  // ordine → un solo prezzo, appena sotto il venditore più economico.
  let bids: { prezzo: number; resto: number }[]
  let limiteMercato = Infinity
  if (modo === 'subito') {
    bids = destinazione
      .filter((o) => o.location_id === a.stazione && (o.min_volume ?? 1) <= 1)
      .sort((x, y) => y.price - x.price)
      .map((o) => ({ prezzo: o.price, resto: o.volume_remain }))
  } else {
    const inVendita = destinazione.filter((o) => o.location_id === a.stazione)
    if (inVendita.length === 0) return null
    const piuBasso = Math.min(...inVendita.map((o) => o.price))
    limiteMercato = Math.floor(vendutiAlGiorno * TRASPORTO.quotaMercato * TRASPORTO.giorniPerVendere)
    bids = [{ prezzo: prezzoSotto(piuBasso), resto: limiteMercato }]
  }
  if (bids.length === 0) return null

  // Compro e vendo a blocchi finché ogni pezzo in più rende almeno il margine minimo.
  let i = 0
  let j = 0
  let pezzi = 0
  let costo = 0
  let ricavo = 0
  let spazio = stiva
  let soldi = budget
  let limite: Limite = 'ordini'
  let ultimoAcquisto = 0
  let ultimaVendita = 0
  while (i < asks.length && j < bids.length) {
    const ask = asks[i]
    const bid = bids[j]
    if (bid.prezzo * netto - ask.prezzo < ask.prezzo * TRASPORTO.margineMinimo) {
      limite = 'ordini' // gli ordini convenienti sono finiti
      break
    }
    const perSoldi = Math.floor(soldi / ask.prezzo)
    const perSpazio = Math.floor(spazio / m3)
    const q = Math.min(ask.resto, bid.resto, perSoldi, perSpazio)
    if (q <= 0) {
      if (perSoldi <= 0) limite = 'budget'
      else if (perSpazio <= 0) limite = 'stiva'
      else limite = modo === 'ordine' && bid.resto <= 0 ? 'mercato' : 'ordini'
      break
    }
    pezzi += q
    costo += q * ask.prezzo
    ricavo += q * bid.prezzo * netto
    soldi -= q * ask.prezzo
    spazio -= q * m3
    ultimoAcquisto = ask.prezzo
    ultimaVendita = bid.prezzo
    ask.resto -= q
    bid.resto -= q
    if (ask.resto <= 0) i++
    if (bid.resto <= 0) {
      if (modo === 'ordine') {
        limite = 'mercato'
        break
      }
      j++
    }
  }
  if (pezzi <= 0) return null
  const profitto = ricavo - costo
  if (profitto < TRASPORTO.profittoMinimo) return null

  const avvisi: string[] = []
  const sospetto = Math.max(0, ...ultimi30.map((g) => g.highest)) * (1 + TRASPORTO.acquistoSospetto)
  if (modo === 'subito') {
    if (sospetto > 0 && bids[0].prezzo > sospetto)
      avvisi.push(
        t("L'ordine di acquisto a destinazione è molto sopra i prezzi del mese: potrebbe essere una truffa o sparire prima che arrivi."),
      )
  } else {
    if (sospetto > 0 && ultimaVendita > sospetto)
      avvisi.push(t('Il prezzo di vendita è molto sopra i prezzi del mese: potresti non riuscire a vendere.'))
    if (vendutiAlGiorno < 1)
      avvisi.push(t('A destinazione se ne vende meno di uno al giorno: potresti restare con la merce.'))
  }

  return {
    typeId,
    nome: '',
    m3,
    pezzi,
    prezzoMassimoAcquisto: ultimoAcquisto,
    prezzoVendita: ultimaVendita,
    costo,
    ricavo,
    profitto,
    margine: profitto / costo,
    limite,
    vendutiAlGiorno,
    giorniPerVendere:
      modo === 'ordine' && vendutiAlGiorno > 0 ? Math.ceil(pezzi / (vendutiAlGiorno * TRASPORTO.quotaMercato)) : null,
    avvisi,
  }
}

/**
 * Carico consigliato per un solo viaggio: sceglie gli oggetti che rendono di più per la
 * risorsa che finisce prima (soldi o stiva). Se un oggetto non entra tutto, ne prende una
 * parte; il profitto di quella parte è stimato in proporzione (per difetto: i primi pezzi
 * sono i più convenienti). Prova anche a partire dall'oggetto che da solo rende di più e
 * tiene il carico migliore. Gli oggetti con avvisi restano fuori.
 */
export function caricoConsigliato(viaggi: Viaggio[], budget: number, stiva: number): Carico {
  const sicuri = viaggi.filter((v) => v.avvisi.length === 0)
  const peso = (v: Viaggio) => Math.max(v.costo / budget, (v.pezzi * v.m3) / stiva)
  const perResa = [...sicuri].sort((x, y) => y.profitto / peso(y) - x.profitto / peso(x))
  const piuRedditizio = [...sicuri].sort((x, y) => y.profitto - x.profitto)[0]
  const prove = [riempi(perResa, budget, stiva)]
  if (piuRedditizio)
    prove.push(riempi([piuRedditizio, ...perResa.filter((v) => v !== piuRedditizio)], budget, stiva))
  return prove.reduce((x, y) => (y.profitto > x.profitto ? y : x))
}

function riempi(ordinati: Viaggio[], budget: number, stiva: number): Carico {
  const voci: VoceCarico[] = []
  let soldi = budget
  let spazio = stiva
  for (const v of ordinati) {
    if (voci.length >= TRASPORTO.vociCarico) break
    const costoUnitario = v.costo / v.pezzi
    const pezzi = Math.min(v.pezzi, Math.floor(soldi / costoUnitario), Math.floor(spazio / v.m3))
    if (pezzi <= 0) continue
    const quota = pezzi / v.pezzi
    const voce = { viaggio: v, pezzi, costo: v.costo * quota, profitto: v.profitto * quota, m3: pezzi * v.m3 }
    voci.push(voce)
    soldi -= voce.costo
    spazio -= voce.m3
  }
  return {
    voci,
    costo: voci.reduce((s, x) => s + x.costo, 0),
    profitto: voci.reduce((s, x) => s + x.profitto, 0),
    m3: voci.reduce((s, x) => s + x.m3, 0),
  }
}
