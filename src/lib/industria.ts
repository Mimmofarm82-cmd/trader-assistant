// Industria: quanto costa costruire un oggetto T1 e quanto rende rivenderlo.
// Le ricette vengono dai dati statici ufficiali di CCP (src/dati/industria.json, preparato
// da scripts/aggiorna-industria.ts); prezzi da Fuzzwork, indici di costo e prezzi
// «adjusted» da ESI. Costruire lo fai sempre tu nel gioco.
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
}

export interface DatiIndustria {
  versione: string
  ricette: Ricetta[]
  perProdotto: Map<number, Ricetta>
  nomi: Record<number, string>
}

let dati: Promise<DatiIndustria> | null = null

/** Le ricette T1 (caricate solo quando servono: il file è grande). */
export function caricaRicette(): Promise<DatiIndustria> {
  if (!dati) {
    dati = import('../dati/industria.json').then((m) => {
      const d = m.default as unknown as {
        versione: string
        ricette: [number, number, number, number, [number, number][], [number, number][]][]
        nomi: Record<string, string>
      }
      const ricette = d.ricette.map(
        ([blueprint, prodotto, quantita, tempo, mat, sk]): Ricetta => ({
          blueprint,
          prodotto,
          quantita,
          tempo,
          materiali: mat.map(([id, q]) => ({ id, q })),
          skill: sk.map(([id, lv]) => ({ id, lv })),
        }),
      )
      return {
        versione: d.versione,
        ricette,
        perProdotto: new Map(ricette.map((r) => [r.prodotto, r])),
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

let indici: Promise<Map<number, number>> | null = null

/** Indice di costo della produzione in un sistema (es. 0,0153 = 1,53%). */
export async function indiceDiCosto(sistema: number): Promise<number> {
  if (!indici) {
    indici = esiGet<{ solar_system_id: number; cost_indices: { activity: string; cost_index: number }[] }[]>(
      '/industry/systems',
    ).then(
      (r) =>
        new Map(
          r.map((s) => [s.solar_system_id, s.cost_indices.find((c) => c.activity === 'manufacturing')?.cost_index ?? 0]),
        ),
    )
    indici.catch(() => (indici = null))
  }
  return (await indici).get(sistema) ?? 0
}

export async function prezziPerRicette(hub: Hub, ricette: Ricetta[], avanza?: Avanzamento): Promise<RispostaFuzzwork> {
  const ids = new Set<number>()
  ricette.forEach((r) => {
    ids.add(r.prodotto)
    r.materiali.forEach((m) => ids.add(m.id))
  })
  return prezziStazione(hub, [...ids], (f, n) =>
    avanza?.(t('Prezzi di {hub}: {fatti}/{totale} blocchi', { hub: hub.nome, fatti: f, totale: n })),
  )
}

// ---------- calcolo ----------

export type ModoVendita = 'subito' | 'ordine'

export interface Parametri {
  run: number
  me: number // efficienza materiali del blueprint, 0-10
  te: number // efficienza tempo, 0-20
  indice: number // indice di costo del sistema dove costruisci
  modoVendita: ModoVendita
  tasse: Tasse
  skill: Skill | null
}

export interface RigaMateriale {
  id: number
  quantita: number
  prezzo: number // per pezzo, comprando subito
  totale: number
}

export interface Calcolo {
  ricetta: Ricetta
  materiali: RigaMateriale[]
  costoMateriali: number
  costoLavoro: number // tasse del lavoro di produzione
  costo: number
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

export function calcola(
  r: Ricetta,
  par: Parametri,
  prezzi: RispostaFuzzwork,
  adjusted: Map<number, number>,
): Calcolo {
  let prezziMancanti = false
  const materiali = r.materiali.map((m) => {
    const quantita = quantitaMateriale(m.q, par.run, par.me)
    const prezzo = prezzoAcquisto(prezzi[m.id])
    if (!(prezzo > 0)) prezziMancanti = true
    return { id: m.id, quantita, prezzo, totale: quantita * prezzo }
  })
  const costoMateriali = materiali.reduce((s, m) => s + m.totale, 0)

  // Valore stimato del lavoro: materiali senza riduzioni ME, ai prezzi «adjusted» di CCP.
  const valoreStimato = r.materiali.reduce((s, m) => s + m.q * par.run * (adjusted.get(m.id) ?? 0), 0)
  const costoLavoro = valoreStimato * (par.indice + INDUSTRIA.tassaStruttura + INDUSTRIA.tassaScc)
  const costo = costoMateriali + costoLavoro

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
    (1 - par.te / 100) *
    (1 - INDUSTRIA.riduzioneIndustry * lvIndustry) *
    (1 - INDUSTRIA.riduzioneAdvancedIndustry * lvAdvanced)

  const skillMancanti = par.skill
    ? r.skill
        .map((s) => ({ id: s.id, lv: s.lv, hai: livello(par.skill!, s.id) }))
        .filter((s) => s.hai < s.lv)
    : []

  return {
    ricetta: r,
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

/** Lista da incollare nella finestra «Multibuy» del gioco: un materiale per riga. */
export function listaMultibuy(c: Calcolo, nomi: Record<number, string>): string {
  return c.materiali.map((m) => `${nomi[m.id] ?? m.id}\t${m.quantita}`).join('\n')
}

// ---------- classifica ----------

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
  par: Omit<Parametri, 'run' | 'indice'>,
  soloConSkill: boolean,
  avanza: Avanzamento,
): Promise<{ proposte: Proposta[]; indice: number; nomi: Record<number, string> }> {
  avanza('1/4 · ' + t('Carico le ricette dei blueprint…'))
  const d = await caricaRicette()
  const [adjusted, indice] = await Promise.all([prezziDiRiferimento(), indiceDiCosto(sistemaProduzione)])

  avanza('2/4 · ' + t('Prezzi di materiali e prodotti…'))
  const prezzi = await prezziPerRicette(hub, d.ricette, (s) => avanza('2/4 · ' + s))

  // Primo filtro: un run, margine e budget
  const candidati = d.ricette
    .map((r) => calcola(r, { ...par, run: 1, indice }, prezzi, adjusted))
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
  return { proposte: proposte.slice(0, INDUSTRIA.quanti), indice, nomi: d.nomi }
}
