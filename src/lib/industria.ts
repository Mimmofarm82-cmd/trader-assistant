// Industria: quanto costa costruire un oggetto T1 o T2 e quanto rende rivenderlo.
// Per il T2 conta anche l'invenzione: il blueprint T2 si ottiene da una copia del T1 con i datacore.
// Le ricette vengono dai dati statici ufficiali di CCP (src/dati/industria.json, preparato
// da scripts/aggiorna-industria.ts); prezzi da Fuzzwork, indici di costo e prezzi
// «adjusted» da ESI. Costruire lo fai sempre tu nel gioco.
import type { MieiBlueprint, MioBlueprint } from './blueprint'
import { INDUSTRIA, RICERCA, SKILL, type Hub } from '../config'
import { esiGet } from './esi'
import { t } from './lingua'
import { inParallelo } from './mercato'
import type { Avanzamento } from './occasioni'
import { prezzoSotto } from './prezzi'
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

let prezziAdjusted: Promise<Map<number, number>> | null = null

/** Prezzi «adjusted» di CCP: servono per calcolare la tassa del lavoro di produzione. */
export function prezziDiRiferimento(): Promise<Map<number, number>> {
  if (!prezziAdjusted) {
    prezziAdjusted = esiGet<{ type_id: number; adjusted_price?: number }[]>('/markets/prices').then(
      (r) => new Map(r.map((x) => [x.type_id, x.adjusted_price ?? 0])),
    )
    prezziAdjusted.catch(() => (prezziAdjusted = null))
  }
  return prezziAdjusted
}

export interface Indici {
  produzione: number // es. 0,0153 = 1,53%
  invenzione: number
  copia: number
}

let indici: Promise<Map<number, Indici>> | null = null

/** Indici di costo di produzione e invenzione in un sistema. */
export async function indiciDiCosto(sistema: number): Promise<Indici> {
  if (!indici) {
    indici = esiGet<{ solar_system_id: number; cost_indices: { activity: string; cost_index: number }[] }[]>(
      '/industry/systems',
    ).then(
      (r) =>
        new Map(
          r.map((s) => {
            const di = (a: string) => s.cost_indices.find((c) => c.activity === a)?.cost_index ?? 0
            return [
              s.solar_system_id,
              { produzione: di('manufacturing'), invenzione: di('invention'), copia: di('copying') },
            ]
          }),
        ),
    )
    indici.catch(() => (indici = null))
  }
  return (await indici).get(sistema) ?? { produzione: 0, invenzione: 0, copia: 0 }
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

// ---------- calcolo ----------

export type ModoVendita = 'subito' | 'ordine'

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
  tentativi: number // tentativi necessari, in media, per i run richiesti
  costo: number // per tutti i run richiesti
}

export interface Calcolo {
  ricetta: Ricetta
  mio: MioBlueprint | null // il blueprint che hai (per il T2: la copia già inventata)
  invenzione: CalcoloInvenzione | null
  materiali: RigaMateriale[]
  costoMateriali: number
  costoLavoro: number // tasse del lavoro di produzione
  costo: number // materiali + tasse + invenzione
  pezzi: number
  prezzoVendita: number
  ricavo: number // netto, tasse di vendita incluse
  profitto: number
  margine: number
  secondi: number
  profittoOra: number
  skillMancanti: { id: number; lv: number; hai: number }[]
  prezziMancanti: boolean // qualche prezzo non c'è nell'hub: calcolo incompleto
}

/** Materiale necessario: la regola del gioco, con il minimo di 1 per run. */
export function quantitaMateriale(base: number, run: number, me: number): number {
  const q = base * run * (1 - me / 100)
  return Math.max(run, Math.ceil(Math.round(q * 100) / 100))
}

/** Prezzo per comprare subito: il 5% più economico del volume in vendita (più affidabile del minimo). */
function prezzoAcquisto(p: RispostaFuzzwork[string] | undefined): number {
  if (!p) return 0
  const perc = Number(p.sell.percentile)
  return perc > 0 ? perc : Number(p.sell.min)
}

/**
 * Costi e profitto di una produzione. Per il T2 prova anche i decryptor: con «auto» tiene
 * quello che costa meno per i run richiesti (nessun decryptor compreso).
 */
export function calcola(
  r: Ricetta,
  par: Parametri,
  prezzi: RispostaFuzzwork,
  adjusted: Map<number, number>,
): Calcolo {
  // Se hai già il blueprint T2 non serve inventare.
  if (!r.invenzione || par.miei?.has(r.blueprint)) return calcolaCon(r, par, prezzi, adjusted, null)
  if (par.decryptor !== 'auto') {
    const scelto = elencoDecryptor.find((d) => d.id === par.decryptor) ?? null
    return calcolaCon(r, par, prezzi, adjusted, scelto)
  }
  const prove = [null, ...elencoDecryptor]
    .map((d) => calcolaCon(r, par, prezzi, adjusted, d))
    .filter((c, i) => i === 0 || !c.prezziMancanti)
  return prove.reduce((a, b) => (b.costo < a.costo ? b : a))
}

function calcolaCon(
  r: Ricetta,
  par: Parametri,
  prezzi: RispostaFuzzwork,
  adjusted: Map<number, number>,
  dec: Decryptor | null,
): Calcolo {
  let prezziMancanti = false
  const mio = par.miei?.get(r.blueprint) ?? null
  const inventa = r.invenzione && !mio ? r.invenzione : null
  // Il tuo blueprint ha i suoi ME e TE; la copia T2 inventata ha ME 2 e TE 4, più il decryptor.
  const me = mio ? mio.me : inventa ? INDUSTRIA.meInventato + (dec?.me ?? 0) : par.me
  const te = mio ? mio.te : inventa ? INDUSTRIA.teInventato + (dec?.te ?? 0) : par.te
  const materiali = r.materiali.map((m) => {
    const quantita = quantitaMateriale(m.q, par.run, me)
    const prezzo = prezzoAcquisto(prezzi[m.id])
    if (!(prezzo > 0)) prezziMancanti = true
    return { id: m.id, quantita, prezzo, totale: quantita * prezzo }
  })
  const costoMateriali = materiali.reduce((s, m) => s + m.totale, 0)

  // Valore stimato del prodotto: materiali senza riduzioni ME, ai prezzi «adjusted» di CCP.
  const valoreRun = r.materiali.reduce((s, m) => s + m.q * (adjusted.get(m.id) ?? 0), 0)
  const tasseLavoro = INDUSTRIA.tassaStruttura + INDUSTRIA.tassaScc
  const tassaAlpha = par.alpha ? INDUSTRIA.tassaAlpha : 0
  const costoLavoro = valoreRun * par.run * (par.indici.produzione + tasseLavoro + tassaAlpha)

  let invenzione: CalcoloInvenzione | null = null
  if (inventa) {
    const inv = inventa
    const lv = (id: number) => (par.skill ? livello(par.skill, id) : 0)
    const scienze = inv.skill.filter((s) => s.id !== inv.codifica).reduce((s, x) => s + lv(x.id), 0)
    const probabilita = Math.min(
      1,
      inv.probabilita * (1 + scienze / 30 + lv(inv.codifica) / 40) * (dec?.probabilita ?? 1),
    )
    const runPerCopia = inv.run + (dec?.run ?? 0)
    const datacore = [...inv.materiali, ...(dec ? [{ id: dec.id, q: 1 }] : [])].map((m) => {
      const prezzo = prezzoAcquisto(prezzi[m.id])
      if (!(prezzo > 0)) prezziMancanti = true
      return { id: m.id, quantita: m.q, prezzo, totale: m.q * prezzo }
    })
    // Ogni tentativo consuma un run di una copia del blueprint T1: la tassa di copia si
    // calcola sul 2% del valore stimato del prodotto T1.
    const valoreT1 = inv.materialiT1.reduce((s, m) => s + m.q * (adjusted.get(m.id) ?? 0), 0)
    const costoCopia = valoreT1 * INDUSTRIA.quotaValoreInvenzione * (par.indici.copia + tasseLavoro)
    const costoTentativo =
      datacore.reduce((s, m) => s + m.totale, 0) +
      costoCopia +
      valoreRun * INDUSTRIA.quotaValoreInvenzione * (par.indici.invenzione + tasseLavoro)
    const tentativi = par.run / (runPerCopia * probabilita)
    invenzione = {
      decryptor: dec,
      probabilita,
      runPerCopia,
      me,
      te,
      datacore,
      costoCopia,
      costoTentativo,
      tentativi,
      costo: costoTentativo * tentativi,
    }
  }
  const costo = costoMateriali + costoLavoro + (invenzione?.costo ?? 0)

  const pezzi = r.quantita * par.run
  const p = prezzi[r.prodotto]
  let prezzoVendita = 0
  let netto = 0
  if (par.modoVendita === 'subito') {
    prezzoVendita = Number(p?.buy.max ?? 0)
    netto = 1 - par.tasse.vendita
  } else {
    const minimo = Number(p?.sell.min ?? 0)
    prezzoVendita = minimo > 0 ? prezzoSotto(minimo) : 0
    netto = 1 - par.tasse.vendita - par.tasse.broker
  }
  if (!(prezzoVendita > 0)) prezziMancanti = true
  const ricavo = prezzoVendita * pezzi * netto
  const profitto = ricavo - costo

  const lvIndustry = par.skill ? livello(par.skill, SKILL.industry) : 0
  const lvAdvanced = par.skill ? livello(par.skill, SKILL.advancedIndustry) : 0
  const secondi =
    r.tempo *
    par.run *
    (1 - te / 100) *
    (1 - INDUSTRIA.riduzioneIndustry * lvIndustry) *
    (1 - INDUSTRIA.riduzioneAdvancedIndustry * lvAdvanced)

  // Skill per costruire e, per il T2, per inventare (senza doppioni).
  const richieste = new Map<number, number>()
  ;[...r.skill, ...(inventa?.skill ?? [])].forEach((s) => richieste.set(s.id, Math.max(s.lv, richieste.get(s.id) ?? 0)))
  const skillMancanti = par.skill
    ? [...richieste]
        .map(([id, lv]) => ({ id, lv, hai: livello(par.skill!, id) }))
        .filter((s) => s.hai < s.lv)
    : []

  return {
    ricetta: r,
    mio,
    invenzione,
    materiali,
    costoMateriali,
    costoLavoro,
    costo,
    pezzi,
    prezzoVendita,
    ricavo,
    profitto,
    margine: costo > 0 ? profitto / costo : 0,
    secondi,
    profittoOra: secondi > 0 ? profitto / (secondi / 3600) : 0,
    skillMancanti,
    prezziMancanti,
  }
}

/** Datacore (e decryptor) da comprare per i tentativi di invenzione che servono, in media. */
export function datacoreNecessari(c: Calcolo): { id: number; quantita: number }[] {
  if (!c.invenzione) return []
  const tentativi = Math.ceil(c.invenzione.tentativi)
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

export async function cercaDaCostruire(
  hub: Hub,
  sistemaProduzione: number,
  budget: number,
  par: Omit<Parametri, 'run' | 'indici'>,
  soloConSkill: boolean,
  livelloTech: LivelloTech,
  soloMiei: boolean,
  avanza: Avanzamento,
): Promise<{ proposte: Proposta[]; indici: Indici; nomi: Record<number, string> }> {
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

  // Primo filtro: un run, margine e budget
  const candidati = ricette
    .map((r) => calcola(r, { ...par, run: 1, indici }, prezzi, adjusted))
    .filter(
      (c) =>
        !c.prezziMancanti &&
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
        const run = Math.floor(Math.min(perTempo, perVendite, perBudget))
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
  return { proposte: proposte.slice(0, INDUSTRIA.quanti), indici, nomi: d.nomi }
}
