// Industria: quanto costa costruire un oggetto T1 o T2 e quanto rende rivenderlo.
// Per il T2 conta anche l'invenzione: il blueprint T2 si ottiene da una copia del T1 con i datacore.
// Le ricette vengono dai dati statici ufficiali di CCP (src/dati/industria.json, preparato
// da scripts/aggiorna-industria.ts); prezzi da Fuzzwork, indici di costo e prezzi
// «adjusted» da ESI. Costruire lo fai sempre tu nel gioco.
import type { MieiBlueprint, MioBlueprint } from './blueprint'
import { INDUSTRIA, RICERCA, SKILL, type Hub } from '../config'
import { liquida, type OrdineBook } from './capitale'
import { esiGet, esiGetTutte, esiInMemoria, orariEsi } from './esi'
import { t } from './lingua'
import { inParallelo } from './mercato'
import type { Avanzamento } from './occasioni'
import { prezzoSotto } from './prezzi'
import { completa, nuovaQualita, segnaMancanza, segnaStato, type AttivitaIndice, type Qualita } from './qualitaDati'
import { livello, type Skill } from './skill'
import type { Tasse } from './tasse'
import { prezziStazione, type RispostaFuzzwork } from './trasporto'

export interface Ricetta {
  blueprint: number
  prodotto: number
  quantita: number // pezzi prodotti da un run
  tempo: number // secondi per run, senza riduzioni
  materiali: { id: number; q: number }[]
  skill: { id: number; lv: number }[]
  tech: 1 | 2
  invenzione: Invenzione | null // solo T2
}

export interface Invenzione {
  blueprintT1: number
  probabilita: number // base, senza skill
  run: number // run della copia T2 che ottieni
  tempo: number
  materiali: { id: number; q: number }[] // datacore
  skill: { id: number; lv: number }[]
  codifica: number // la skill «Encryption Methods»
  materialiT1: { id: number; q: number }[] // per la tassa della copia del blueprint T1
}

export interface Decryptor {
  id: number
  probabilita: number // moltiplicatore
  run: number // run in più sulla copia T2
  me: number
  te: number
}

export interface DatiIndustria {
  versione: string
  ricette: Ricetta[]
  perProdotto: Map<number, Ricetta>
  decryptor: Decryptor[]
  nomi: Record<number, string>
}

// I decryptor servono a calcola(): li tengo qui quando le ricette sono caricate.
let elencoDecryptor: Decryptor[] = []

let dati: Promise<DatiIndustria> | null = null

type TuplaInvenzione = [number, number, number, number, [number, number][], [number, number][], number]

/** Le ricette T1 e T2 (caricate solo quando servono: il file è grande). */
export function caricaRicette(): Promise<DatiIndustria> {
  if (!dati) {
    dati = import('../dati/industria.json').then((m) => {
      const d = m.default as unknown as {
        versione: string
        ricette: [number, number, number, number, [number, number][], [number, number][], number, TuplaInvenzione | 0][]
        decryptor: [number, number, number, number, number][]
        nomi: Record<string, string>
      }
      const ricette = d.ricette.map(
        ([blueprint, prodotto, quantita, tempo, mat, sk, tech, inv]): Ricetta => ({
          blueprint,
          prodotto,
          quantita,
          tempo,
          materiali: mat.map(([id, q]) => ({ id, q })),
          skill: sk.map(([id, lv]) => ({ id, lv })),
          tech: tech === 2 ? 2 : 1,
          invenzione: inv
            ? {
                blueprintT1: inv[0],
                probabilita: inv[1],
                run: inv[2],
                tempo: inv[3],
                materiali: inv[4].map(([id, q]) => ({ id, q })),
                skill: inv[5].map(([id, lv]) => ({ id, lv })),
                codifica: inv[6],
                materialiT1: [],
              }
            : null,
        }),
      )
      // Ogni T2 conosce i materiali del suo T1: servono per la tassa della copia.
      const perBlueprint = new Map(ricette.map((r) => [r.blueprint, r]))
      ricette.forEach((r) => {
        if (r.invenzione) r.invenzione.materialiT1 = perBlueprint.get(r.invenzione.blueprintT1)?.materiali ?? []
      })
      elencoDecryptor = d.decryptor.map(([id, probabilita, run, me, te]) => ({ id, probabilita, run, me, te }))
      return {
        versione: d.versione,
        ricette,
        perProdotto: new Map(ricette.map((r) => [r.prodotto, r])),
        decryptor: elencoDecryptor,
        nomi: d.nomi as unknown as Record<number, string>,
      }
    })
    dati.catch(() => (dati = null))
  }
  return dati
}

// ---------- dati di mercato e indici ----------

/**
 * Prezzi «adjusted» di CCP: servono per la tassa del lavoro. Un oggetto senza prezzo non è nella
 * mappa (non vale zero: il calcolo diventa incompleto). Restano in memoria finché CCP non li aggiorna.
 */
export function prezziDiRiferimento(): Promise<Map<number, number>> {
  return esiInMemoria('/markets/prices', () =>
    esiGet<{ type_id: number; adjusted_price?: number }[]>('/markets/prices').then(
      (r) => new Map(r.filter((x) => (x.adjusted_price ?? 0) > 0).map((x) => [x.type_id, x.adjusted_price!])),
    ),
  )
}

/** Quando CCP ha calcolato i prezzi di riferimento e gli indici letti (null se non ancora letti). */
export const oraDatiCcp = () => ({
  prezzi: orariEsi('/markets/prices')?.dati ?? null,
  indici: orariEsi('/industry/systems')?.dati ?? null,
})

export interface Indici {
  produzione: number // es. 0,0153 = 1,53%; NaN = CCP non lo pubblica per questo sistema
  invenzione: number
  copia: number
}

/** Indici di costo di produzione, invenzione e copia in un sistema. Quelli che CCP non pubblica sono NaN. */
export async function indiciDiCosto(sistema: number): Promise<Indici> {
  const tutti = await esiInMemoria('/industry/systems', () =>
    esiGet<{ solar_system_id: number; cost_indices: { activity: string; cost_index: number }[] }[]>('/industry/systems').then(
      (r) =>
        new Map(
          r.map((s) => {
            const di = (a: string) => s.cost_indices.find((c) => c.activity === a)?.cost_index ?? NaN
            return [s.solar_system_id, { produzione: di('manufacturing'), invenzione: di('invention'), copia: di('copying') }]
          }),
        ),
    ),
  )
  return tutti.get(sistema) ?? { produzione: NaN, invenzione: NaN, copia: NaN }
}

export async function prezziPerRicette(hub: Hub, ricette: Ricetta[], avanza?: Avanzamento): Promise<RispostaFuzzwork> {
  const ids = new Set<number>()
  ricette.forEach((r) => {
    ids.add(r.prodotto)
    r.materiali.forEach((m) => ids.add(m.id))
    r.invenzione?.materiali.forEach((m) => ids.add(m.id))
  })
  if (ricette.some((r) => r.invenzione)) elencoDecryptor.forEach((d) => ids.add(d.id))
  return prezziStazione(hub, [...ids], (f, n) =>
    avanza?.(t('Prezzi di {hub}: {fatti}/{totale} blocchi', { hub: hub.nome, fatti: f, totale: n })),
  )
}

/**
 * Compratori veri di un prodotto nella regione dell'hub, letti da CCP: servono per sapere quanti
 * pezzi vendi subito e a che prezzo medio (il prezzo aggregato dice solo il migliore).
 */
export async function compratoriDelProdotto(hub: Hub, typeId: number, signal?: AbortSignal): Promise<BookVendita> {
  const ordini = await esiGetTutte<OrdineBook>(`/markets/${hub.regione}/orders?order_type=buy&type_id=${typeId}`, false, signal)
  return {
    ordini: ordini.map((o) => ({ ...o, is_buy_order: true, regione: hub.regione })),
    luogo: hub.stazione,
    sistema: hub.sistema,
    regione: hub.regione,
    ora: orariEsi(`/markets/${hub.regione}/orders?order_type=buy&type_id=${typeId}`)?.dati.getTime() ?? Date.now(),
  }
}

// ---------- calcolo ----------

export type ModoVendita = 'subito' | 'ordine'

/** Tassa della struttura dove costruisci, come la vedi nel gioco: un dato dichiarato da te, con la data. */
export interface StrutturaDichiarata {
  tassa: number // frazione, es. 0,001 = 0,1%
  data: string // AAAA-MM-GG in cui l'hai letta
}

/** Compratori letti da CCP per la vendita subito, con il luogo dove vendi. */
export interface BookVendita {
  ordini: OrdineBook[]
  luogo: number // stazione dove vendi
  sistema: number
  regione: number
  ora: number // ms: quando CCP ha preparato questi ordini
}

export interface Parametri {
  run: number
  me: number // efficienza materiali del blueprint T1, 0-10 (per il T2 decide l'invenzione)
  te: number // efficienza tempo, 0-20
  decryptor: 'auto' | number // T2: 'auto' = il più conveniente, 0 = nessuno, altrimenti l'id
  alpha: boolean // gli Alpha pagano una tassa in più sulla produzione
  indici: Indici // del sistema dove costruisci e inventi
  modoVendita: ModoVendita
  tasse: Tasse
  skill: Skill | null
  miei?: MieiBlueprint | null // i blueprint del personaggio: per questi valgono i loro ME e TE
  struttura?: StrutturaDichiarata | null // senza, la tassa della stazione NPC PROVVISORIA di config.ts
  book?: BookVendita | null // vendita subito: senza, il prezzo aggregato (una stima)
}

export interface RigaMateriale {
  id: number
  quantita: number
  prezzo: number // per pezzo, comprando subito
  totale: number
}

export interface CalcoloInvenzione {
  decryptor: Decryptor | null
  probabilita: number // con le tue skill e il decryptor
  runPerCopia: number
  me: number // della copia T2 che ottieni
  te: number
  datacore: RigaMateriale[] // per un tentativo, decryptor incluso
  costoCopia: number // tassa per copiare un run del blueprint T1
  costoTentativo: number // datacore + decryptor + copia + tasse dell'invenzione
  runDaInventare: number // run del lotto che le tue copie T2 non coprono
  successiNecessari: number // copie T2 da ottenere: run da inventare / run per copia, per eccesso
  tentativiMedi: number // tentativi attesi per quei successi (successi / probabilità): non è una garanzia
  runAvanzati: number // run delle copie ottenute che il lotto non usa: restano a te
  tentativi: number // tentativi attribuiti al lotto, in media (costo allocato)
  costo: number // costo medio allocato ai run del lotto
  cassaMedia: number // quanto spendi in media per ottenere tutte le copie necessarie
}

/** Perché un lotto non si può fare così com'è (diverso da un dato che manca). */
export type Blocco =
  | { tipo: 'run-blueprint'; hai: number; servono: number } // copia con meno run del lotto, e niente da cui inventare
  | { tipo: 'compratori'; vendibili: number; pezzi: number } // vendita subito: non ci sono compratori per tutti

/** La vendita subito: quanti pezzi trovano un compratore e quanto incassi. */
export interface VenditaSubito {
  fonte: 'book' | 'aggregato' // compratori letti da CCP, oppure solo il migliore prezzo aggregato (stima)
  pezzi: number
  vendibili: number
  residuo: number // pezzi senza compratore adesso
  lordo: number
  netto: number // tassa di vendita tolta
  prezzoMedio: number | null
  ora: number | null // ms, solo per il book
}

export interface Calcolo {
  ricetta: Ricetta
  mio: MioBlueprint | null // il blueprint che hai (per il T2: le copie già inventate)
  runCoperti: number // run del lotto coperti dal tuo blueprint
  lavori: { run: number; me: number; te: number }[] // un lavoro per copia: ogni lavoro arrotonda i materiali per conto suo
  invenzione: CalcoloInvenzione | null
  materiali: RigaMateriale[]
  costoMateriali: number
  costoLavoro: number // tasse del lavoro di produzione (sulla parte nota, se mancano dati)
  costo: number // materiali + tasse + invenzione
  pezzi: number
  prezzoVendita: number
  vendita: VenditaSubito | null // solo per la vendita subito
  ricavo: number // netto, tasse di vendita incluse
  profitto: number
  margine: number
  secondi: number
  profittoOra: number
  skillMancanti: { id: number; lv: number; hai: number }[]
  prezziMancanti: boolean // qualche prezzo non c'è nell'hub: calcolo incompleto
  qualita: Qualita // da dove vengono i numeri e che cosa manca
  datiCompleti: boolean
  blocchi: Blocco[]
  pianificabile: boolean // il lotto si può fare con quello che hai o che puoi procurarti
  eseguibile: boolean // pianificabile e, con la vendita subito, compratori per tutti i pezzi
}

/** Materiale necessario per un lavoro: la regola del gioco, con il minimo di 1 per run. */
export function quantitaMateriale(base: number, run: number, me: number): number {
  const q = base * run * (1 - me / 100)
  return Math.max(run, Math.ceil(Math.round(q * 100) / 100))
}

/** Run divisi nei lavori che servono: ogni copia ha al massimo `perCopia` run. */
export function dividiInLavori(run: number, perCopia: number): number[] {
  const lavori: number[] = []
  if (!(perCopia >= 1)) return run > 0 ? [run] : []
  for (let resto = run; resto > 0; resto -= perCopia) lavori.push(Math.min(resto, perCopia))
  return lavori
}

/** Prezzo per comprare subito: il 5% più economico del volume in vendita (più affidabile del minimo). */
function prezzoAcquisto(p: RispostaFuzzwork[string] | undefined): number {
  if (!p) return 0
  const perc = Number(p.sell.percentile)
  return perc > 0 ? perc : Number(p.sell.min)
}

/**
 * Vendita subito con il solo prezzo aggregato: il miglior compratore e il volume totale degli ordini
 * d'acquisto. È un massimo (non tutti comprano al prezzo migliore) e non vende più pezzi del volume.
 */
export function venditaAggregata(p: RispostaFuzzwork[string] | undefined, pezzi: number, tassaVendita: number): VenditaSubito {
  const massimo = Number(p?.buy.max ?? 0)
  const volume = Math.max(0, Math.floor(Number(p?.buy.volume ?? 0)))
  const vendibili = massimo > 0 ? Math.min(pezzi, volume) : 0
  const lordo = vendibili * massimo
  return {
    fonte: 'aggregato',
    pezzi,
    vendibili,
    residuo: pezzi - vendibili,
    lordo,
    netto: lordo * (1 - tassaVendita),
    prezzoMedio: vendibili > 0 ? massimo : null,
    ora: null,
  }
}

/** Vendita subito sui compratori veri: dal prezzo più alto, rispettando raggio e quantità minima. */
export function venditaDalBook(typeId: number, pezzi: number, book: BookVendita, tassaVendita: number): VenditaSubito {
  const [l] = liquida([{ typeId, luogo: book.luogo, sistema: book.sistema, regione: book.regione, pezzi }], book.ordini, tassaVendita)
  return {
    fonte: 'book',
    pezzi,
    vendibili: l.vendibili,
    residuo: l.senzaCompratori,
    lordo: l.lordo,
    netto: l.netto,
    prezzoMedio: l.prezzoMedio,
    ora: book.ora,
  }
}

/**
 * Costi e profitto di un lotto. Il tuo blueprint copre i run che può: l'originale tutti, le copie
 * al massimo i loro run. Per il T2 i run mancanti si inventano (con «auto» il decryptor che costa
 * meno); per il T1 senza originale il lotto non è pianificabile oltre i run delle copie.
 */
export function calcola(
  r: Ricetta,
  par: Parametri,
  prezzi: RispostaFuzzwork,
  adjusted: Map<number, number>,
): Calcolo {
  const mio = par.miei?.get(r.blueprint) ?? null
  const coperti = !mio ? 0 : mio.originale ? par.run : Math.min(Math.max(0, mio.run), par.run)
  if (!r.invenzione || coperti === par.run) return calcolaCon(r, par, prezzi, adjusted, null, coperti)
  if (par.decryptor !== 'auto') {
    const scelto = elencoDecryptor.find((d) => d.id === par.decryptor) ?? null
    return calcolaCon(r, par, prezzi, adjusted, scelto, coperti)
  }
  const prove = [null, ...elencoDecryptor]
    .map((d) => calcolaCon(r, par, prezzi, adjusted, d, coperti))
    .filter((c, i) => i === 0 || !c.prezziMancanti)
  return prove.reduce((a, b) => (b.costo < a.costo ? b : a))
}

function calcolaCon(
  r: Ricetta,
  par: Parametri,
  prezzi: RispostaFuzzwork,
  adjusted: Map<number, number>,
  dec: Decryptor | null,
  coperti: number,
): Calcolo {
  // Prezzi aggregati (Fuzzwork) e valori di config: una stima, finché non arrivano dati osservati
  const qualita = nuovaQualita('stimato')
  const blocchi: Blocco[] = []
  let prezziMancanti = false
  const mio = par.miei?.get(r.blueprint) ?? null
  const mancanti = par.run - coperti
  const inventa = r.invenzione && mancanti > 0 ? r.invenzione : null
  const runPerCopia = inventa ? inventa.run + (dec?.run ?? 0) : 0
  const meInventato = INDUSTRIA.meInventato + (dec?.me ?? 0)
  const teInventato = INDUSTRIA.teInventato + (dec?.te ?? 0)

  // I lavori del lotto. Con il tuo blueprint valgono i suoi ME e TE; le copie T2 inventate hanno
  // ME 2 e TE 4 più il decryptor, un lavoro per copia; senza blueprint T1 si simula con ME e TE scelti.
  const lavori: { run: number; me: number; te: number }[] = []
  if (coperti > 0) lavori.push({ run: coperti, me: mio!.me, te: mio!.te })
  if (inventa) dividiInLavori(mancanti, runPerCopia).forEach((run) => lavori.push({ run, me: meInventato, te: teInventato }))
  else if (mancanti > 0) {
    lavori.push({ run: mancanti, me: mio ? mio.me : par.me, te: mio ? mio.te : par.te })
    // Una copia T1 con meno run del lotto non fa gli altri run: serve un'altra copia o l'originale
    if (mio && !mio.originale) blocchi.push({ tipo: 'run-blueprint', hai: coperti, servono: par.run })
  }
  const materiali = r.materiali.map((m) => {
    const quantita = lavori.reduce((s, l) => s + quantitaMateriale(m.q, l.run, l.me), 0)
    const prezzo = prezzoAcquisto(prezzi[m.id])
    if (!(prezzo > 0)) {
      prezziMancanti = true
      segnaMancanza(qualita, { tipo: 'prezzo', id: m.id })
    }
    return { id: m.id, quantita, prezzo, totale: quantita * prezzo }
  })
  const costoMateriali = materiali.reduce((s, m) => s + m.totale, 0)

  // Valore stimato del prodotto: materiali senza riduzioni ME, ai prezzi «adjusted» di CCP.
  // Un prezzo o un indice che CCP non pubblica non vale zero: il costo conta solo la parte nota.
  const valoreDi = (mat: { id: number; q: number }[]) =>
    mat.reduce((s, m) => {
      const a = adjusted.get(m.id)
      if (a !== undefined && a > 0) return s + m.q * a
      segnaMancanza(qualita, { tipo: 'prezzo-riferimento', id: m.id })
      return s
    }, 0)
  const indice = (k: AttivitaIndice) => {
    const x = par.indici[k]
    if (Number.isFinite(x)) return x
    segnaMancanza(qualita, { tipo: 'indice', attivita: k })
    return 0
  }
  const valoreRun = valoreDi(r.materiali)
  if (par.struttura) segnaStato(qualita, 'dichiarato')
  const tasseLavoro = (par.struttura?.tassa ?? INDUSTRIA.tassaStruttura) + INDUSTRIA.tassaScc
  const tassaAlpha = par.alpha ? INDUSTRIA.tassaAlpha : 0
  const costoLavoro = valoreRun * par.run * (indice('produzione') + tasseLavoro + tassaAlpha)

  let invenzione: CalcoloInvenzione | null = null
  if (inventa) {
    const inv = inventa
    const lv = (id: number) => (par.skill ? livello(par.skill, id) : 0)
    const scienze = inv.skill.filter((s) => s.id !== inv.codifica).reduce((s, x) => s + lv(x.id), 0)
    const probabilita = Math.min(
      1,
      inv.probabilita * (1 + scienze / 30 + lv(inv.codifica) / 40) * (dec?.probabilita ?? 1),
    )
    const datacore = [...inv.materiali, ...(dec ? [{ id: dec.id, q: 1 }] : [])].map((m) => {
      const prezzo = prezzoAcquisto(prezzi[m.id])
      if (!(prezzo > 0)) {
        prezziMancanti = true
        segnaMancanza(qualita, { tipo: 'prezzo', id: m.id })
      }
      return { id: m.id, quantita: m.q, prezzo, totale: m.q * prezzo }
    })
    // Ogni tentativo consuma un run di una copia del blueprint T1: la tassa di copia si
    // calcola sul 2% del valore stimato del prodotto T1.
    const valoreT1 = valoreDi(inv.materialiT1)
    const costoCopia = valoreT1 * INDUSTRIA.quotaValoreInvenzione * (indice('copia') + tasseLavoro)
    const costoTentativo =
      datacore.reduce((s, m) => s + m.totale, 0) +
      costoCopia +
      valoreRun * INDUSTRIA.quotaValoreInvenzione * (indice('invenzione') + tasseLavoro)
    // Le copie sono intere: servono abbastanza successi per i run mancanti. Il costo allocato al
    // lotto è la media per run; la cassa media copre tutte le copie, anche i run che avanzano.
    const successiNecessari = Math.ceil(mancanti / runPerCopia)
    const tentativiMedi = successiNecessari / probabilita
    const tentativi = mancanti / (runPerCopia * probabilita)
    invenzione = {
      decryptor: dec,
      probabilita,
      runPerCopia,
      me: meInventato,
      te: teInventato,
      datacore,
      costoCopia,
      costoTentativo,
      runDaInventare: mancanti,
      successiNecessari,
      tentativiMedi,
      runAvanzati: successiNecessari * runPerCopia - mancanti,
      tentativi,
      costo: costoTentativo * tentativi,
      cassaMedia: costoTentativo * tentativiMedi,
    }
  }
  const costo = costoMateriali + costoLavoro + (invenzione?.costo ?? 0)

  const pezzi = r.quantita * par.run
  const p = prezzi[r.prodotto]
  let prezzoVendita = 0
  let ricavo = 0
  let vendita: VenditaSubito | null = null
  if (par.modoVendita === 'subito') {
    vendita = par.book ? venditaDalBook(r.prodotto, pezzi, par.book, par.tasse.vendita) : venditaAggregata(p, pezzi, par.tasse.vendita)
    if (vendita.fonte === 'book') segnaStato(qualita, 'osservato')
    prezzoVendita = vendita.prezzoMedio ?? Number(p?.buy.max ?? 0)
    ricavo = vendita.netto
    if (vendita.residuo > 0) blocchi.push({ tipo: 'compratori', vendibili: vendita.vendibili, pezzi })
  } else {
    const minimo = Number(p?.sell.min ?? 0)
    prezzoVendita = minimo > 0 ? prezzoSotto(minimo) : 0
    ricavo = prezzoVendita * pezzi * (1 - par.tasse.vendita - par.tasse.broker)
  }
  if (!(prezzoVendita > 0)) {
    prezziMancanti = true
    segnaMancanza(qualita, { tipo: 'prezzo', id: r.prodotto })
  }
  const profitto = ricavo - costo

  const lvIndustry = par.skill ? livello(par.skill, SKILL.industry) : 0
  const lvAdvanced = par.skill ? livello(par.skill, SKILL.advancedIndustry) : 0
  const riduzioneSkill = (1 - INDUSTRIA.riduzioneIndustry * lvIndustry) * (1 - INDUSTRIA.riduzioneAdvancedIndustry * lvAdvanced)
  // Con una sola linea i lavori vanno uno dopo l'altro
  const secondi = lavori.reduce((s, l) => s + r.tempo * l.run * (1 - l.te / 100), 0) * riduzioneSkill

  // Skill per costruire e, per il T2, per inventare (senza doppioni).
  const richieste = new Map<number, number>()
  ;[...r.skill, ...(inventa?.skill ?? [])].forEach((s) => richieste.set(s.id, Math.max(s.lv, richieste.get(s.id) ?? 0)))
  const skillMancanti = par.skill
    ? [...richieste]
        .map(([id, lv]) => ({ id, lv, hai: livello(par.skill!, id) }))
        .filter((s) => s.hai < s.lv)
    : []

  const pianificabile = !blocchi.some((b) => b.tipo === 'run-blueprint')
  return {
    ricetta: r,
    mio,
    runCoperti: coperti,
    lavori,
    invenzione,
    materiali,
    costoMateriali,
    costoLavoro,
    costo,
    pezzi,
    prezzoVendita,
    vendita,
    ricavo,
    profitto,
    margine: costo > 0 ? profitto / costo : 0,
    secondi,
    profittoOra: secondi > 0 ? profitto / (secondi / 3600) : 0,
    skillMancanti,
    prezziMancanti,
    qualita,
    datiCompleti: completa(qualita),
    blocchi,
    pianificabile,
    eseguibile: pianificabile && blocchi.length === 0,
  }
}

/**
 * Probabilità di avere almeno `k` successi con `n` tentativi, se ogni tentativo riesce con
 * probabilità `p` indipendentemente dagli altri (l'ipotesi del gioco per l'invenzione).
 * Esempio: un successo, cinque tentativi al 40% → 1 − 0,6⁵ = 0,92224. Non è una garanzia.
 */
export function probabilitaAlmeno(k: number, n: number, p: number): number {
  if (k <= 0) return 1
  if (n < k || !(p > 0)) return 0
  if (p >= 1) return 1
  let termine = Math.pow(1 - p, n) // probabilità di zero successi
  let meno = 0
  for (let i = 0; i < k; i++) {
    meno += termine
    termine *= ((n - i) / (i + 1)) * (p / (1 - p))
  }
  return Math.min(1, Math.max(0, 1 - meno))
}

/** Datacore (e decryptor) da comprare per i tentativi attesi: tentativi interi, mai una frazione. */
export function datacoreNecessari(c: Calcolo): { id: number; quantita: number }[] {
  if (!c.invenzione) return []
  const tentativi = Math.ceil(c.invenzione.tentativiMedi)
  return c.invenzione.datacore.map((d) => ({ id: d.id, quantita: d.quantita * tentativi }))
}

/** Lista da incollare nella finestra «Multibuy» del gioco: un materiale per riga (datacore inclusi). */
export function listaMultibuy(c: Calcolo, nomi: Record<number, string>): string {
  return [...c.materiali, ...datacoreNecessari(c)].map((m) => `${nomi[m.id] ?? m.id}\t${m.quantita}`).join('\n')
}

// ---------- classifica ----------

export type LivelloTech = 'T1' | 'T2' | 'tutti'

export interface Proposta {
  calcolo: Calcolo // un run
  runAlGiorno: number // con una linea di produzione, limitati da tempo, vendite e budget
  profittoGiorno: number
  vendutiAlGiorno: number
}

export interface RisultatoRicerca {
  proposte: Proposta[]
  indici: Indici
  nomi: Record<number, string>
  incompleti: number // prodotti esclusi perché manca un dato di CCP (prezzo di riferimento o indice)
}

export async function cercaDaCostruire(
  hub: Hub,
  sistemaProduzione: number,
  budget: number,
  par: Omit<Parametri, 'run' | 'indici'>,
  soloConSkill: boolean,
  livelloTech: LivelloTech,
  soloMiei: boolean,
  avanza: Avanzamento,
): Promise<RisultatoRicerca> {
  avanza('1/4 · ' + t('Carico le ricette dei blueprint…'))
  const d = await caricaRicette()
  const [adjusted, indici] = await Promise.all([prezziDiRiferimento(), indiciDiCosto(sistemaProduzione)])
  const miei = par.miei
  const ricette = d.ricette.filter(
    (r) =>
      (livelloTech === 'tutti' || (livelloTech === 'T2') === (r.tech === 2)) &&
      // I tuoi: il blueprint, o per il T2 quello T1 da cui inventarlo.
      (!soloMiei || !miei || miei.has(r.blueprint) || (!!r.invenzione && miei.has(r.invenzione.blueprintT1))),
  )

  avanza('2/4 · ' + t('Prezzi di materiali e prodotti…'))
  const prezzi = await prezziPerRicette(hub, ricette, (s) => avanza('2/4 · ' + s))

  // Primo filtro: un run, margine e budget. Un calcolo con dati di CCP mancanti non entra in
  // classifica (sarebbe ottimista): lo conto, e la pagina dice quanti sono.
  const calcolati = ricette.map((r) => calcola(r, { ...par, run: 1, indici }, prezzi, adjusted))
  const incompleti = calcolati.filter((c) => !c.prezziMancanti && !c.datiCompleti).length
  const candidati = calcolati
    .filter(
      (c) =>
        !c.prezziMancanti &&
        c.datiCompleti &&
        c.eseguibile &&
        c.costo <= budget &&
        c.margine >= INDUSTRIA.margineMinimo &&
        c.margine <= INDUSTRIA.margineMassimo &&
        Number(prezzi[c.ricetta.prodotto]?.sell.orderCount ?? 0) >= RICERCA.ordiniMinimiPerLato &&
        (!soloConSkill || c.skillMancanti.length === 0),
    )
    .sort((a, b) => b.profittoOra - a.profittoOra)
    .slice(0, INDUSTRIA.daVerificare)

  // Vendite reali del prodotto nella regione dell'hub
  avanza('3/4 · ' + t('Controllo quanto si vende ogni prodotto…'))
  const proposte: Proposta[] = []
  let fatti = 0
  await inParallelo(candidati, 6, async (c) => {
    try {
      const storia = await esiGet<{ date: string; volume: number }[]>(
        `/markets/${hub.regione}/history?type_id=${c.ricetta.prodotto}`,
      )
      const giorno = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)
      const ultimi30 = storia.filter((g) => g.date >= giorno(30))
      const ultimi7 = storia.filter((g) => g.date >= giorno(7))
      const costante = ultimi30.length >= RICERCA.giorniAttiviMinimi
      const vecchio = storia.length > 0 && storia[0].date <= giorno(RICERCA.storiaMinimaGiorni)
      const venduti = Math.min(
        ultimi30.reduce((s, g) => s + g.volume, 0) / 30,
        ultimi7.reduce((s, g) => s + g.volume, 0) / 7,
      )
      if (costante && vecchio && venduti >= INDUSTRIA.vendutiMinimi) {
        const perTempo = 86_400 / c.secondi
        const perVendite = (venduti * INDUSTRIA.quotaMercato) / c.ricetta.quantita
        const perBudget = budget / c.costo
        // Vendita subito: non più pezzi di quanti ne comprano adesso gli ordini d'acquisto (stima aggregata)
        const perCompratori =
          par.modoVendita === 'subito'
            ? Math.max(0, Math.floor(Number(prezzi[c.ricetta.prodotto]?.buy.volume ?? 0))) / c.ricetta.quantita
            : Infinity
        const run = Math.floor(Math.min(perTempo, perVendite, perBudget, perCompratori))
        if (run >= 1)
          proposte.push({ calcolo: c, runAlGiorno: run, profittoGiorno: c.profitto * run, vendutiAlGiorno: venduti })
      }
    } catch {
      /* prodotto senza storico: lo saltiamo */
    }
    if (++fatti % 10 === 0)
      avanza('3/4 · ' + t('Vendite reali: {fatti}/{totale} oggetti controllati', { fatti, totale: candidati.length }))
  })

  avanza('4/4 · ' + t('Preparo la classifica…'))
  proposte.sort((a, b) => b.profittoGiorno - a.profittoGiorno)
  return { proposte: proposte.slice(0, INDUSTRIA.quanti), indici, nomi: d.nomi, incompleti }
}
