// Piano skill: quale skill allenare dopo, quanto ci metti e quanti ISK ti fa guadagnare.
// Rank, attributi e requisiti delle skill vengono dai dati ufficiali di CCP (ESI), i tempi
// dai tuoi attributi e dai punti skill che hai già, gli ISK dalle tue vendite vere.
import { SKILL, TASSE } from '../config'
import { esiGet, esiPost } from './esi'
import { haPermesso } from './eveAuth'
import { locale, t } from './lingua'
import { aggiornaStorico } from './profitti'
import { caricaSkill, descriviRaggio, livello, livelloAllenato, ordiniMassimi, type Skill } from './skill'
import { calcolaTasse } from './tasse'

export const PERMESSO_CODA = 'esi-skills.read_skillqueue.v1'

const MINUTO = 60_000
const GIORNO = 86_400_000

// ---------- dati delle skill (da ESI) ----------

type Attributo = 'charisma' | 'intelligence' | 'memory' | 'perception' | 'willpower'
const ATTRIBUTI: Record<number, Attributo> = {
  164: 'charisma',
  165: 'intelligence',
  166: 'memory',
  167: 'perception',
  168: 'willpower',
}

export interface InfoSkill {
  id: number
  nome: string
  rank: number
  primario: Attributo
  secondario: Attributo
  richiede: { id: number; livello: number }[]
  soloOmega: boolean // dai dati di CCP: un account Alpha non può allenarla
}

interface TipoEsi {
  type_id: number
  name: string
  dogma_attributes?: { attribute_id: number; value: number }[]
}

const cacheInfo = new Map<number, Promise<InfoSkill>>()

function infoSkill(id: number): Promise<InfoSkill> {
  let p = cacheInfo.get(id)
  if (!p) {
    p = esiGet<TipoEsi>(`/universe/types/${id}`).then((tipo) => {
      const a = new Map((tipo.dogma_attributes ?? []).map((x) => [x.attribute_id, x.value]))
      // 182-184: skill richieste, 277-279: il livello di ciascuna
      const richiede = [
        [182, 277],
        [183, 278],
        [184, 279],
      ]
        .filter(([s]) => a.has(s))
        .map(([s, l]) => ({ id: a.get(s)!, livello: a.get(l) ?? 1 }))
      return {
        id,
        nome: tipo.name,
        rank: a.get(275) ?? 1,
        primario: ATTRIBUTI[a.get(180) ?? 0] ?? 'memory',
        secondario: ATTRIBUTI[a.get(181) ?? 0] ?? 'intelligence',
        richiede,
        soloOmega: a.get(1047) === 1, // canNotBeTrainedOnTrial
      }
    })
    p.catch(() => cacheInfo.delete(id))
    cacheInfo.set(id, p)
  }
  return p
}

// ---------- limiti degli account Alpha ----------

const CHIAVE_ALPHA = 'ta.limiti-alpha'
const ALPHA_VALIDI = 7 * GIORNO

/**
 * Fino a che livello un account Alpha (gratis) può allenare ogni skill. CCP li pubblica nei suoi
 * dati statici; Fuzzwork, che usiamo già per i prezzi, li mette in un piccolo file (circa 12 kB).
 * Li tengo in questo browser per una settimana. Se non arrivano, resta solo «solo Omega» da ESI.
 */
let limitiInCorso: Promise<Map<number, number> | null> | null = null
export function limitiAlpha(): Promise<Map<number, number> | null> {
  if (!limitiInCorso) {
    limitiInCorso = (async () => {
      try {
        const c = JSON.parse(localStorage.getItem(CHIAVE_ALPHA) ?? 'null') as { ora: number; l: [number, number][] } | null
        if (c && Date.now() - c.ora < ALPHA_VALIDI) return new Map(c.l)
      } catch {
        /* memoria non leggibile: li riscarico */
      }
      try {
        const r = await fetch(SKILL.limitiAlphaUrl)
        if (!r.ok) throw new Error(String(r.status))
        const l = new Map<number, number>()
        // "cloneGradeID","typeID","level": i gradi Alpha delle quattro razze; tengo il livello più alto
        for (const riga of (await r.text()).split('\n').slice(1)) {
          const [, tipo, lv] = riga.replace(/"/g, '').split(',').map(Number)
          if (tipo > 0 && lv > 0) l.set(tipo, Math.max(l.get(tipo) ?? 0, lv))
        }
        if (l.size < 50) throw new Error('vuoto')
        try {
          localStorage.setItem(CHIAVE_ALPHA, JSON.stringify({ ora: Date.now(), l: [...l] }))
        } catch {
          /* memoria piena: li uso solo adesso */
        }
        return l
      } catch {
        limitiInCorso = null // riprovo la prossima volta
        return null
      }
    })()
  }
  return limitiInCorso
}

/** Punti skill totali per avere un livello: 250 × rank × √32^(livello−1). */
export const spPerLivello = (rank: number, lv: number) => (lv <= 0 ? 0 : Math.ceil(250 * rank * Math.pow(2, 2.5 * (lv - 1))))

export type Attributi = Record<Attributo, number>

/** Punti skill al minuto: primario + metà del secondario; un account Alpha va a metà velocità. */
export const spAlMinuto = (attr: Attributi, info: InfoSkill, alpha: boolean) =>
  (attr[info.primario] + attr[info.secondario] / 2) * (alpha ? 0.5 : 1)

// ---------- coda di allenamento ----------

export interface VoceCoda {
  id: number
  nome: string
  livello: number
  inizio: string | null
  fine: string | null // null se la coda è in pausa
}

interface CodaEsi {
  skill_id: number
  finished_level: number
  queue_position: number
  start_date?: string
  finish_date?: string
}

// ---------- il piano ----------

/** Cosa vuoi fare nel gioco: ogni attività ha le sue skill e i suoi obiettivi. */
export type Attivita =
  | 'trading'
  | 'industria'
  | 'mining'
  | 'risorse'
  | 'trasporto'
  | 'pi'
  | 'ricerca'
  | 'pve'
  | 'pvp'
  | 'esplorazione'
  | 'salvage'
  | 'basi'

export interface VocePiano {
  info: InfoSkill
  livello: number // quello che il gioco ti fa usare
  obiettivo: number // livello consigliato per questa attività
  allenato: number
  prossimo: number | null // null se è già al 5
  tempoMs: number | null // per allenare il prossimo livello
  mancano: { nome: string; livello: number }[] // requisiti che non hai
  vantaggio: string
  iskMese: number | null // quanto risparmi in un mese, se si può misurare
  inCoda: number | null // livello più alto già in coda
  tempoObiettivoMs: number // per arrivare all'obiettivo (0 se ci sei già)
  limiteAlpha: number | null // livello massimo con un account Alpha: 0 = solo Omega, null = non lo so
  obiettivoPossibile: number // l'obiettivo, ma per un account Alpha non oltre il suo limite
}

export interface Piano {
  attivita: Attivita
  voci: VocePiano[]
  consigliata: VocePiano | null
  perche: 'isk' | 'ordine' // consigliata per gli ISK al mese o perché è la prima della lista che ti manca
  totaleMs: number // allenamento per arrivare a tutti gli obiettivi dell'attività
  ordini: { usati: number; massimo: number }
  incasso30: number
  commissioni30: number
  alpha: boolean
  coda: VoceCoda[] | null // null se il login non ha il permesso
}

interface Regola {
  id: number
  attivita: Attivita
  obiettivo: number
  /** Testo del vantaggio e ISK al mese per passare dal livello lv a lv+1. */
  vantaggio: (lv: number) => { testo: string; iskMese?: number }
}

const percento = (x: number) => `${(Math.round(x * 10000) / 100).toLocaleString(locale)}%`

function regole(s: Skill, incasso30: number, commissioni30: number, ordini: { usati: number; massimo: number }): Regola[] {
  const tasse = calcolaTasse(livello(s, SKILL.accounting), livello(s, SKILL.brokerRelations))
  // Valore degli ordini su cui hai pagato commissioni, ricavato da quante ne hai pagate
  const ordinato = tasse.broker > 0 ? commissioni30 / tasse.broker : 0
  const raggio = (id: number, cosa: string): Regola => ({
    id,
    attivita: 'trading',
    obiettivo: 3,
    vantaggio: (lv) => ({ testo: t('{cosa}: da «{da}» a «{a}».', { cosa, da: descriviRaggio(lv), a: descriviRaggio(lv + 1) }) }),
  })
  const ordiniIn = (id: number, n: number, obiettivo: number): Regola => ({
    id,
    attivita: 'trading',
    obiettivo,
    vantaggio: () => ({ testo: t('+{n} ordini (ne usi {usati} su {massimo}).', { n, ...ordini }) }),
  })
  const linee = (n: number) => ({ testo: t('+1 lavoro in contemporanea (oggi {n}).', { n }) })
  const produzione = 1 + livello(s, SKILL.massProduction) + livello(s, SKILL.advancedMassProduction)
  const ricerca = 1 + livello(s, SKILL.laboratoryOperation) + livello(s, SKILL.advancedLaboratoryOperation)

  return [
    {
      id: SKILL.accounting,
      attivita: 'trading',
      obiettivo: 5,
      vantaggio: (lv) => {
        const da = TASSE.venditaBase * (1 - TASSE.riduzioneAccounting * lv)
        const a = TASSE.venditaBase * (1 - TASSE.riduzioneAccounting * (lv + 1))
        return { testo: t('Tassa di vendita da {da} a {a}.', { da: percento(da), a: percento(a) }), iskMese: incasso30 * (da - a) }
      },
    },
    {
      id: SKILL.brokerRelations,
      attivita: 'trading',
      obiettivo: 5,
      vantaggio: (lv) => {
        const da = Math.max(0, TASSE.brokerBase - TASSE.riduzioneBrokerRelations * lv)
        const a = Math.max(0, TASSE.brokerBase - TASSE.riduzioneBrokerRelations * (lv + 1))
        return { testo: t('Commissione broker da {da} a {a}.', { da: percento(da), a: percento(a) }), iskMese: ordinato * (da - a) }
      },
    },
    {
      id: SKILL.advancedBrokerRelations,
      attivita: 'trading',
      obiettivo: 4,
      vantaggio: (lv) => ({
        testo: t('Sconto sulla commissione quando cambi il prezzo di un ordine: da {da}% a {a}%.', {
          da: 50 + 6 * lv,
          a: 50 + 6 * (lv + 1),
        }),
      }),
    },
    ordiniIn(SKILL.trade, 4, 4),
    ordiniIn(SKILL.retail, 8, 4),
    ordiniIn(SKILL.wholesale, 16, 1),
    ordiniIn(SKILL.tycoon, 32, 1),
    raggio(SKILL.procurement, t('Ordini di acquisto a distanza')),
    raggio(SKILL.marketing, t('Ordini di vendita a distanza')),
    raggio(SKILL.daytrading, t('Modifiche di prezzo a distanza')),
    {
      id: SKILL.industry,
      attivita: 'industria',
      obiettivo: 5,
      vantaggio: () => ({ testo: t('Produzione più veloce del {n}%.', { n: 4 }) }),
    },
    {
      id: SKILL.advancedIndustry,
      attivita: 'industria',
      obiettivo: 4,
      vantaggio: () => ({ testo: t('Produzione più veloce del {n}%.', { n: 3 }) }),
    },
    { id: SKILL.massProduction, attivita: 'industria', obiettivo: 4, vantaggio: () => linee(produzione) },
    { id: SKILL.advancedMassProduction, attivita: 'industria', obiettivo: 3, vantaggio: () => linee(produzione) },
    { id: SKILL.science, attivita: 'industria', obiettivo: 4, vantaggio: () => ({ testo: t('Serve per la ricerca dei blueprint e per l’invenzione.') }) },
    { id: SKILL.laboratoryOperation, attivita: 'industria', obiettivo: 3, vantaggio: () => linee(ricerca) },
    { id: SKILL.advancedLaboratoryOperation, attivita: 'industria', obiettivo: 2, vantaggio: () => linee(ricerca) },
    ...ALTRE,
  ]
}

// Le altre attività: skill in ordine di importanza, con il livello a cui conviene arrivare.
// I bonus sono quelli scritti da CCP nella descrizione di ogni skill.
const fissa = (attivita: Attivita, id: number, obiettivo: number, testo: string): Regola => ({
  id,
  attivita,
  obiettivo,
  vantaggio: () => ({ testo }),
})

const ALTRE: Regola[] = [
  // Mining
  fissa('mining', 3386, 5, t('+5% di minerale estratto per livello.')),
  fissa('mining', 32918, 4, t('Serve per le fregate da mining (Venture) e ne aumenta i bonus.')),
  fissa('mining', 3410, 4, t('+5% di minerale estratto per livello.')),
  fissa('mining', 17940, 4, t('Serve per le chiatte da mining (Procurer, Retriever, Covetor) e ne aumenta i bonus.')),
  fissa('mining', 3442, 3, t('+10% di resa dei droni da mining (e di danno dei droni) per livello.')),
  fissa('mining', 3385, 4, t('+3% di materiali quando raffini minerale e ghiaccio, per livello.')),
  fissa('mining', 3389, 4, t('+2% di materiali quando raffini minerale e ghiaccio, per livello.')),
  fissa('mining', 16281, 3, t('Ghiaccio estratto più in fretta: −5% del tempo di ciclo per livello.')),
  fissa('mining', 22551, 1, t('Serve per gli Exhumer (Skiff, Mackinaw, Hulk), le chiatte migliori.')),
  fissa('mining', 3438, 4, t('+5% di resa dei droni da mining per livello.')),
  fissa('mining', 22578, 3, t('I moduli che aumentano l’estrazione usano meno CPU: −5% per livello.')),
  fissa('mining', 11395, 2, t('Serve per minare il Mercoxit; −10% di probabilità della nube che danneggia la nave, per livello.')),
  fissa('mining', 25544, 3, t('+1 modulo per raccogliere gas per livello.')),
  // PvE: missioni e anomalie
  fissa('pve', 3436, 5, t('+1 drone in campo per livello.')),
  fissa('pve', 24241, 4, t('+5% di danno dei droni leggeri per livello.')),
  fissa('pve', 3442, 4, t('+10% di danno dei droni per livello.')),
  fissa('pve', 33699, 4, t('+5% di danno dei droni medi per livello.')),
  fissa('pve', 3416, 4, t('Scudo che si ricarica più in fretta: −5% del tempo per livello.')),
  fissa('pve', 3393, 4, t('Riparazioni più rapide: −5% della durata per livello.')),
  fissa('pve', 3418, 4, t('+5% di capacitore per livello.')),
  fissa('pve', 3417, 4, t('Capacitore che si ricarica più in fretta: −5% del tempo per livello.')),
  fissa('pve', 3437, 3, t('+5 km di raggio di controllo dei droni per livello.')),
  fissa('pve', 3356, 3, t('+5% di paga delle missioni per livello.')),
  fissa('pve', 3355, 3, t('+5% di aumento degli standing con agenti, corporazioni e fazioni NPC per livello.')),
  fissa('pve', 3359, 3, t('+4% di standing effettivo con le corporazioni NPC amiche per livello.')),
  fissa('pve', 23618, 4, t('+5% di scudo, corazza e struttura dei droni per livello.')),
  fissa('pve', 12305, 3, t('+5% di velocità dei droni per livello.')),
  fissa('pve', 23566, 3, t('+3 km di raggio di controllo dei droni per livello.')),
  fissa('pve', 25863, 3, t('Serve per recuperare materiali dai relitti; più probabilità di riuscire a ogni livello.')),
  // PvP: armi a torretta e missili, puntamento
  fissa('pvp', 3300, 4, t('Torrette: +2% di cadenza di tiro per livello.')),
  fissa('pvp', 3310, 4, t('Torrette: +4% di cadenza di tiro per livello.')),
  fissa('pvp', 3315, 4, t('Torrette: +3% di danno per livello.')),
  fissa('pvp', 3312, 4, t('Torrette: +5% di tracking per livello.')),
  fissa('pvp', 3311, 3, t('Torrette: +5% di gittata ottimale per livello.')),
  fissa('pvp', 3319, 4, t('Missili: +2% di cadenza di tiro per livello.')),
  fissa('pvp', 21071, 3, t('Missili: +3% di cadenza di tiro per livello.')),
  fissa('pvp', 20315, 3, t('Missili: +2% di danno per livello.')),
  fissa('pvp', 3431, 4, t('Agganci i bersagli più in fretta: +5% per livello.')),
  fissa('pvp', 3429, 3, t('+1 bersaglio agganciato per livello.')),
  fissa('pvp', 3318, 4, t('Armi che usano meno CPU: −5% per livello.')),
  fissa('pvp', 11207, 3, t('Armi che usano meno power grid: −2% per livello.')),
  fissa('pvp', 3317, 3, t('Torrette: +5% di gittata in caduta (falloff) per livello.')),
  fissa('pvp', 20312, 3, t('Missili: più danno ai bersagli piccoli (−5% del fattore di firma per livello).')),
  fissa('pvp', 20314, 3, t('Missili: più danno ai bersagli veloci (−10% del fattore di velocità per livello).')),
  fissa('pvp', 3452, 3, t('+5% di spinta di afterburner e microwarpdrive per livello.')),
  fissa('pvp', 3454, 3, t('Il microwarpdrive consuma meno capacitore: −5% per livello.')),
  // Esplorazione
  fissa('esplorazione', 3412, 4, t('Sonde più forti, più precise e più rapide: 5% per livello.')),
  fissa('esplorazione', 21718, 4, t('Per i siti di dati: +10 di coerenza del virus per livello.')),
  fissa('esplorazione', 13278, 4, t('Per i siti di reliquie: +10 di coerenza del virus per livello.')),
  fissa('esplorazione', 25739, 3, t('+5% di forza delle sonde per livello.')),
  fissa('esplorazione', 25810, 3, t('Sonde più precise: −5% di deviazione per livello.')),
  fissa('esplorazione', 25811, 3, t('Scansioni più rapide: −5% del tempo per livello.')),
  fissa('esplorazione', 11579, 4, t('Dopo il cloak agganci prima: −10% del ritardo per livello.')),
  fissa('esplorazione', 3453, 3, t('Nave più agile (entri in warp prima): +5% per livello.')),
  // Processo di risorse: raffinazione e reazioni
  fissa('risorse', 3385, 5, t('+3% di materiali quando raffini minerale e ghiaccio, per livello.')),
  fissa('risorse', 3389, 5, t('+2% di materiali quando raffini minerale e ghiaccio, per livello.')),
  fissa('risorse', 60377, 4, t('+2% di materiali raffinando Plagioclase, Pyroxeres, Scordite e Veldspar, per livello.')),
  fissa('risorse', 60378, 4, t('+2% di materiali raffinando Hedbergite, Hemorphite, Jaspet, Kernite e Omber, per livello.')),
  fissa('risorse', 60379, 3, t('+2% di materiali raffinando Crokite, Dark Ochre e Gneiss, per livello.')),
  fissa('risorse', 60380, 3, t('+2% di materiali raffinando Arkonor, Bistot e Spodumain, per livello.')),
  fissa('risorse', 18025, 4, t('+2% di materiali quando raffini il ghiaccio, per livello.')),
  fissa('risorse', 12196, 3, t('+2% di materiali quando raffini moduli e navi, per livello.')),
  fissa('risorse', 12189, 2, t('+2% di materiali quando raffini il Mercoxit, per livello.')),
  fissa('risorse', 60381, 2, t('+2% di materiali raffinando Bezdnacine, Rakovene e Talassonite, per livello.')),
  fissa('risorse', 46152, 3, t('+2% di materiali raffinando le rocce lunari più comuni (Zeolites, Sylvite, Bitumens, Coesite), per livello.')),
  fissa('risorse', 46153, 3, t('+2% di materiali raffinando Cobaltite, Euxenite, Titanite e Scheelite, per livello.')),
  fissa('risorse', 46154, 2, t('+2% di materiali raffinando Otavite, Sperrylite, Vanadinite e Chromite, per livello.')),
  fissa('risorse', 46155, 2, t('+2% di materiali raffinando Carnotite, Zircon, Pollucite e Cinnabar, per livello.')),
  fissa('risorse', 46156, 1, t('+2% di materiali raffinando Xenotime, Monazite, Loparite e Ytterbite, per livello.')),
  fissa('risorse', 45746, 3, t('Serve per le reazioni nelle raffinerie; −4% del tempo delle reazioni per livello.')),
  fissa('risorse', 45748, 2, t('+1 reazione in contemporanea per livello.')),
  // Trasporto: navi da carico e viaggi sicuri
  fissa('trasporto', 3340, 3, t('Serve per le navi da carico Gallente (Industrial) e ne aumenta i bonus.')),
  fissa('trasporto', 3342, 3, t('Serve per le navi da carico Caldari (Industrial) e ne aumenta i bonus.')),
  fissa('trasporto', 3343, 3, t('Serve per le navi da carico Amarr (Industrial) e ne aumenta i bonus.')),
  fissa('trasporto', 3341, 3, t('Serve per le navi da carico Minmatar (Industrial) e ne aumenta i bonus.')),
  fissa('trasporto', 3453, 4, t('Nave più agile (entri in warp prima): +5% per livello.')),
  fissa('trasporto', 3327, 4, t('Nave più agile: +2% per livello.')),
  fissa('trasporto', 3449, 4, t('+5% di velocità massima per livello.')),
  fissa('trasporto', 3455, 4, t('Il warp consuma meno capacitore: −10% per livello.')),
  fissa('trasporto', 3394, 4, t('+5% di corazza per livello.')),
  fissa('trasporto', 19719, 1, t('Serve per le Transport Ship (Blockade Runner e Deep Space Transport), più sicure per i carichi di valore.')),
  fissa('trasporto', 11579, 4, t('Serve per il cloak dei Blockade Runner; −10% del ritardo per agganciare dopo il cloak, per livello.')),
  fissa('trasporto', 20342, 1, t('Serve per pilotare le navi capitali e le navi da trasporto più grandi (Freighter).')),
  fissa('trasporto', 20533, 1, t('Serve per i Freighter; +5% di agilità delle navi capitali per livello.')),
  fissa('trasporto', 20527, 1, t('Serve per il Freighter Gallente (Obelisk), la nave da carico enorme.')),
  fissa('trasporto', 20526, 1, t('Serve per il Freighter Caldari (Charon), la nave da carico enorme.')),
  fissa('trasporto', 20524, 1, t('Serve per il Freighter Amarr (Providence), la nave da carico enorme.')),
  fissa('trasporto', 20528, 1, t('Serve per il Freighter Minmatar (Fenrir), la nave da carico enorme.')),
  fissa('trasporto', 29029, 1, t('Serve per i Jump Freighter, che saltano da un sistema all’altro senza gate.')),
  fissa('trasporto', 21611, 3, t('+20% di distanza massima di salto per livello.')),
  fissa('trasporto', 21610, 3, t('I salti consumano meno carburante: −10% per livello.')),
  // Planetary Interaction
  fissa('pi', 2495, 5, t('+1 pianeta con un command center per livello (fino a 6 pianeti).')),
  fissa('pi', 2505, 5, t('Command center migliori: più strutture collegate su ogni pianeta, a ogni livello.')),
  fissa('pi', 13279, 3, t('Scansioni dei pianeti da più lontano: 1 anno luce al livello 1, 5 al livello 3.')),
  fissa('pi', 2406, 3, t('Scansioni dei pianeti più precise: trovi meglio le zone ricche di risorse.')),
  fissa('pi', 2403, 3, t('Scansioni dei pianeti ancora più precise.')),
  // Ricerca e invenzione
  fissa('ricerca', 3402, 4, t('Serve per la ricerca dei blueprint e per l’invenzione.')),
  fissa('ricerca', 3409, 4, t('Ricerca dei materiali (ME) più veloce: +5% per livello.')),
  fissa('ricerca', 3403, 4, t('Ricerca del tempo (TE) più veloce: +5% per livello.')),
  fissa('ricerca', 3406, 4, t('+1 lavoro di ricerca in contemporanea per livello.')),
  fissa('ricerca', 24624, 3, t('+1 lavoro di ricerca in contemporanea per livello.')),
  fissa('ricerca', 3388, 4, t('Produzione e ricerca più veloci: −3% del tempo per livello.')),
  fissa('ricerca', 24270, 2, t('Avvii i lavori di ricerca anche lontano: 5 salti in più per livello.')),
  fissa('ricerca', 11452, 3, t('Per inventare e costruire oggetti T2 di ingegneria meccanica (navi, corazze); alza la probabilità dell’invenzione.')),
  fissa('ricerca', 11453, 3, t('Per inventare e costruire oggetti T2 elettronici e droni; alza la probabilità dell’invenzione.')),
  fissa('ricerca', 11449, 3, t('Per inventare e costruire missili e lanciamissili T2; alza la probabilità dell’invenzione.')),
  fissa('ricerca', 11446, 3, t('Scienza per l’invenzione T2 (fisica dei gravitoni); alza la probabilità dell’invenzione.')),
  fissa('ricerca', 11442, 3, t('Scienza per l’invenzione T2 (ingegneria delle naniti); alza la probabilità dell’invenzione.')),
  fissa('ricerca', 11433, 3, t('Scienza per l’invenzione T2 (fisica delle alte energie); alza la probabilità dell’invenzione.')),
  fissa('ricerca', 11441, 3, t('Scienza per l’invenzione T2 (fisica del plasma); alza la probabilità dell’invenzione.')),
  fissa('ricerca', 11447, 3, t('Scienza per l’invenzione T2 (fisica dei laser); alza la probabilità dell’invenzione.')),
  fissa('ricerca', 11455, 3, t('Scienza per l’invenzione T2 (fisica quantistica); alza la probabilità dell’invenzione.')),
  fissa('ricerca', 11529, 3, t('Scienza per l’invenzione T2 (ingegneria molecolare); alza la probabilità dell’invenzione.')),
  fissa('ricerca', 11448, 3, t('Scienza per l’invenzione T2 (fisica elettromagnetica); alza la probabilità dell’invenzione.')),
  fissa('ricerca', 11451, 3, t('Scienza per l’invenzione T2 (fisica nucleare); alza la probabilità dell’invenzione.')),
  fissa('ricerca', 11443, 3, t('Scienza per l’invenzione T2 (fisica idromagnetica); alza la probabilità dell’invenzione.')),
  fissa('ricerca', 23087, 3, t('Per l’invenzione degli oggetti Amarr: alza la probabilità di riuscita.')),
  fissa('ricerca', 21790, 3, t('Per l’invenzione degli oggetti Caldari: alza la probabilità di riuscita.')),
  fissa('ricerca', 23121, 3, t('Per l’invenzione degli oggetti Gallente: alza la probabilità di riuscita.')),
  fissa('ricerca', 21791, 3, t('Per l’invenzione degli oggetti Minmatar: alza la probabilità di riuscita.')),
  fissa('ricerca', 3408, 1, t('Per l’invenzione degli oggetti T3 (tecnologia Sleeper).')),
  // Salvage e Abyssal
  fissa('salvage', 25863, 4, t('Serve per recuperare materiali dai relitti; più probabilità di riuscire a ogni livello.')),
  fissa('salvage', 3440, 3, t('+2% di probabilità di recupero dei droni da salvage, per livello.')),
  fissa('salvage', 57164, 3, t('+2% di velocità e di probabilità di recupero dei droni da salvage, per livello.')),
  fissa('salvage', 26252, 3, t('Base per le skill dei rig, le modifiche permanenti della nave.')),
  fissa('salvage', 26253, 3, t('Rig di corazza: −10% degli svantaggi per livello.')),
  fissa('salvage', 26261, 3, t('Rig di scudo: −10% degli svantaggi per livello.')),
  fissa('salvage', 28164, 3, t('Ti fa surriscaldare i moduli per farli rendere di più per poco tempo.')),
  fissa('salvage', 13278, 4, t('Per i siti di reliquie: +10 di coerenza del virus per livello.')),
  fissa('salvage', 21718, 4, t('Per i siti di dati: +10 di coerenza del virus per livello.')),
  fissa('salvage', 3551, 3, t('Scanner di nave e di carico più veloci: +5% per livello.')),
  // Base: utili per qualsiasi nave
  fissa('basi', 3426, 5, t('+5% di CPU della nave per livello.')),
  fissa('basi', 3413, 5, t('+5% di power grid della nave per livello.')),
  fissa('basi', 3418, 4, t('+5% di capacitore per livello.')),
  fissa('basi', 3417, 4, t('Capacitore che si ricarica più in fretta: −5% del tempo per livello.')),
  fissa('basi', 3449, 4, t('+5% di velocità massima per livello.')),
  fissa('basi', 3453, 4, t('Nave più agile (entri in warp prima): +5% per livello.')),
  fissa('basi', 3327, 4, t('Nave più agile: +2% per livello.')),
  fissa('basi', 3455, 4, t('Il warp consuma meno capacitore: −10% per livello.')),
  fissa('basi', 3419, 4, t('+5% di scudo per livello.')),
  fissa('basi', 3394, 4, t('+5% di corazza per livello.')),
  fissa('basi', 3392, 4, t('+5% di struttura per livello.')),
  fissa('basi', 3428, 3, t('+5% di distanza di aggancio per livello.')),
  fissa('basi', 3425, 3, t('Estensori e ricaricatori di scudo usano meno power grid: −5% per livello.')),
  fissa('basi', 3424, 3, t('I moduli di capacitore e potenza usano meno CPU: −5% per livello.')),
  fissa('basi', 3432, 3, t('I moduli elettronici usano meno CPU: −5% per livello.')),
  fissa('basi', 3452, 3, t('+5% di spinta di afterburner e microwarpdrive per livello.')),
  fissa('basi', 3451, 3, t('L’afterburner consuma meno capacitore: −10% per livello.')),
  fissa('basi', 28164, 1, t('Ti fa surriscaldare i moduli per farli rendere di più per poco tempo.')),
  fissa('basi', 20342, 1, t('Serve per pilotare le navi capitali e le navi da trasporto più grandi (Freighter).')),
]

interface OrdineAperto {
  order_id: number
}

export async function caricaPiano(characterId: number, attivita: Attivita, rileggi = false): Promise<Piano> {
  const [skill, attr, ordiniAperti, { transazioni, registro }, codaEsi] = await Promise.all([
    caricaSkill(characterId, rileggi),
    esiGet<Attributi>(`/characters/${characterId}/attributes`, true),
    esiGet<OrdineAperto[]>(`/characters/${characterId}/orders`, true),
    aggiornaStorico(characterId),
    haPermesso(PERMESSO_CODA) ? esiGet<CodaEsi[]>(`/characters/${characterId}/skillqueue`, true) : Promise.resolve(null),
  ])

  const daMese = new Date(Date.now() - 30 * GIORNO).toISOString()
  const incasso30 = transazioni
    .filter((x) => !x.is_buy && x.date >= daMese)
    .reduce((a, x) => a + x.quantity * x.unit_price, 0)
  const commissioni30 = 0 - registro
    .filter((v) => v.ref_type === 'brokers_fee' && v.date >= daMese)
    .reduce((a, v) => a + (v.amount ?? 0), 0)
  const ordini = { usati: ordiniAperti.length, massimo: ordiniMassimi(skill) }
  // Alpha: qualche skill allenata ma non usabile del tutto (stessa regola dell'Industria)
  const alpha = [...skill.values()].some((s) => s.allenato > s.attivo)

  const elenco = regole(skill, incasso30, commissioni30, ordini).filter((r) => r.attivita === attivita)
  const [infos, limiti] = await Promise.all([Promise.all(elenco.map((r) => infoSkill(r.id))), limitiAlpha()])
  const info = new Map(infos.map((i) => [i.id, i]))
  // Nomi dei requisiti che non sono già nell'elenco
  const altri = [...new Set([...info.values()].flatMap((i) => i.richiede.map((r) => r.id)).filter((id) => !info.has(id)))]
  const nomi = new Map([...info.values()].map((i) => [i.id, i.nome]))
  if (altri.length) (await esiPost<{ id: number; name: string }[]>('/universe/names', altri)).forEach((n) => nomi.set(n.id, n.name))

  const coda = codaEsi
    ? await nominaCoda(
        [...codaEsi].sort((a, b) => a.queue_position - b.queue_position).filter((c) => !c.finish_date || Date.parse(c.finish_date) > Date.now()),
        nomi,
      )
    : null

  const voci: VocePiano[] = elenco.map((r) => {
    const i = info.get(r.id)!
    const lv = livello(skill, r.id)
    const allenato = livelloAllenato(skill, r.id)
    const prossimo = allenato < 5 ? allenato + 1 : null
    const v = prossimo ? r.vantaggio(lv) : { testo: t('Al livello massimo.') }
    const mancano = i.richiede
      .filter((q) => livelloAllenato(skill, q.id) < q.livello)
      .map((q) => ({ nome: nomi.get(q.id) ?? String(q.id), livello: q.livello }))
    const spOra = Math.max(skill.get(r.id)?.sp ?? 0, spPerLivello(i.rank, allenato))
    const alMinuto = spAlMinuto(attr, i, alpha)
    const tempoMs = prossimo ? ((spPerLivello(i.rank, prossimo) - spOra) / alMinuto) * MINUTO : null
    const limiteAlpha = limiti ? (limiti.get(r.id) ?? 0) : i.soloOmega ? 0 : null
    const obiettivoPossibile = alpha && limiteAlpha !== null ? Math.min(r.obiettivo, limiteAlpha) : r.obiettivo
    const tempoObiettivoMs =
      allenato < obiettivoPossibile ? ((spPerLivello(i.rank, obiettivoPossibile) - spOra) / alMinuto) * MINUTO : 0
    const inCoda = coda?.filter((c) => c.id === r.id).reduce((m, c) => Math.max(m, c.livello), 0) || null
    return {
      info: i,
      livello: lv,
      obiettivo: r.obiettivo,
      allenato,
      prossimo,
      tempoMs,
      tempoObiettivoMs,
      mancano,
      vantaggio: v.testo,
      iskMese: v.iskMese ?? null,
      inCoda,
      limiteAlpha,
      obiettivoPossibile,
    }
  })

  // La consigliata: più ISK al mese per ogni giorno di allenamento, tra quelle che puoi già
  // allenare e che non hai già messo in coda
  const valore = (v: VocePiano) => (v.iskMese ?? 0) / Math.max(1 / 24, (v.tempoMs ?? Infinity) / GIORNO)
  // Con un account Alpha non consiglio un livello che non potresti allenare
  const permessa = (v: VocePiano) => !alpha || v.limiteAlpha === null || v.prossimo! <= v.limiteAlpha
  const allenabile = (v: VocePiano) =>
    v.prossimo !== null && !v.mancano.length && !((v.inCoda ?? 0) >= v.prossimo) && permessa(v)
  const perIsk = voci
    .filter((v) => allenabile(v) && (v.iskMese ?? 0) > 0)
    .reduce<VocePiano | null>((m, v) => (!m || valore(v) > valore(m) ? v : m), null)
  // Senza ISK da misurare: la prima della lista (sono in ordine di importanza) sotto l'obiettivo
  const perOrdine = voci.find((v) => allenabile(v) && v.allenato < v.obiettivoPossibile) ?? null
  const totaleMs = voci.reduce((a, v) => a + v.tempoObiettivoMs, 0)

  return {
    attivita,
    voci,
    consigliata: perIsk ?? perOrdine,
    perche: perIsk ? 'isk' : 'ordine',
    totaleMs,
    ordini,
    incasso30,
    commissioni30,
    alpha,
    coda,
  }
}

async function nominaCoda(coda: CodaEsi[], nomi: Map<number, string>): Promise<VoceCoda[]> {
  const mancanti = [...new Set(coda.map((c) => c.skill_id).filter((id) => !nomi.has(id)))]
  if (mancanti.length) (await esiPost<{ id: number; name: string }[]>('/universe/names', mancanti)).forEach((n) => nomi.set(n.id, n.name))
  return coda.map((c) => ({
    id: c.skill_id,
    nome: nomi.get(c.skill_id) ?? String(c.skill_id),
    livello: c.finished_level,
    inizio: c.start_date ?? null,
    fine: c.finish_date ?? null,
  }))
}
