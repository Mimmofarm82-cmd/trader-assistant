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
      }
    })
    p.catch(() => cacheInfo.delete(id))
    cacheInfo.set(id, p)
  }
  return p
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

export type GruppoSkill = 'trading' | 'industria'

export interface VocePiano {
  info: InfoSkill
  gruppo: GruppoSkill
  livello: number // quello che il gioco ti fa usare
  allenato: number
  prossimo: number | null // null se è già al 5
  tempoMs: number | null // per allenare il prossimo livello
  mancano: { nome: string; livello: number }[] // requisiti che non hai
  vantaggio: string
  iskMese: number | null // quanto risparmi in un mese, se si può misurare
  inCoda: number | null // livello più alto già in coda
}

export interface Piano {
  voci: VocePiano[]
  consigliata: VocePiano | null
  ordini: { usati: number; massimo: number }
  incasso30: number
  commissioni30: number
  alpha: boolean
  coda: VoceCoda[] | null // null se il login non ha il permesso
}

interface Regola {
  id: number
  gruppo: GruppoSkill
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
    gruppo: 'trading',
    vantaggio: (lv) => ({ testo: t('{cosa}: da «{da}» a «{a}».', { cosa, da: descriviRaggio(lv), a: descriviRaggio(lv + 1) }) }),
  })
  const ordiniIn = (id: number, n: number): Regola => ({
    id,
    gruppo: 'trading',
    vantaggio: () => ({ testo: t('+{n} ordini (ne usi {usati} su {massimo}).', { n, ...ordini }) }),
  })
  const linee = (n: number) => ({ testo: t('+1 lavoro in contemporanea (oggi {n}).', { n }) })
  const produzione = 1 + livello(s, SKILL.massProduction) + livello(s, SKILL.advancedMassProduction)
  const ricerca = 1 + livello(s, SKILL.laboratoryOperation) + livello(s, SKILL.advancedLaboratoryOperation)

  return [
    {
      id: SKILL.accounting,
      gruppo: 'trading',
      vantaggio: (lv) => {
        const da = TASSE.venditaBase * (1 - TASSE.riduzioneAccounting * lv)
        const a = TASSE.venditaBase * (1 - TASSE.riduzioneAccounting * (lv + 1))
        return { testo: t('Tassa di vendita da {da} a {a}.', { da: percento(da), a: percento(a) }), iskMese: incasso30 * (da - a) }
      },
    },
    {
      id: SKILL.brokerRelations,
      gruppo: 'trading',
      vantaggio: (lv) => {
        const da = Math.max(0, TASSE.brokerBase - TASSE.riduzioneBrokerRelations * lv)
        const a = Math.max(0, TASSE.brokerBase - TASSE.riduzioneBrokerRelations * (lv + 1))
        return { testo: t('Commissione broker da {da} a {a}.', { da: percento(da), a: percento(a) }), iskMese: ordinato * (da - a) }
      },
    },
    {
      id: SKILL.advancedBrokerRelations,
      gruppo: 'trading',
      vantaggio: (lv) => ({
        testo: t('Sconto sulla commissione quando cambi il prezzo di un ordine: da {da}% a {a}%.', {
          da: 50 + 6 * lv,
          a: 50 + 6 * (lv + 1),
        }),
      }),
    },
    ordiniIn(SKILL.trade, 4),
    ordiniIn(SKILL.retail, 8),
    ordiniIn(SKILL.wholesale, 16),
    ordiniIn(SKILL.tycoon, 32),
    raggio(SKILL.procurement, t('Ordini di acquisto a distanza')),
    raggio(SKILL.marketing, t('Ordini di vendita a distanza')),
    raggio(SKILL.daytrading, t('Modifiche di prezzo a distanza')),
    {
      id: SKILL.industry,
      gruppo: 'industria',
      vantaggio: () => ({ testo: t('Produzione più veloce del {n}%.', { n: 4 }) }),
    },
    {
      id: SKILL.advancedIndustry,
      gruppo: 'industria',
      vantaggio: () => ({ testo: t('Produzione più veloce del {n}%.', { n: 3 }) }),
    },
    { id: SKILL.massProduction, gruppo: 'industria', vantaggio: () => linee(produzione) },
    { id: SKILL.advancedMassProduction, gruppo: 'industria', vantaggio: () => linee(produzione) },
    { id: SKILL.science, gruppo: 'industria', vantaggio: () => ({ testo: t('Serve per la ricerca dei blueprint e per l’invenzione.') }) },
    { id: SKILL.laboratoryOperation, gruppo: 'industria', vantaggio: () => linee(ricerca) },
    { id: SKILL.advancedLaboratoryOperation, gruppo: 'industria', vantaggio: () => linee(ricerca) },
  ]
}

interface OrdineAperto {
  order_id: number
}

export async function caricaPiano(characterId: number, rileggi = false): Promise<Piano> {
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
  const commissioni30 = -registro
    .filter((v) => v.ref_type === 'brokers_fee' && v.date >= daMese)
    .reduce((a, v) => a + (v.amount ?? 0), 0)
  const ordini = { usati: ordiniAperti.length, massimo: ordiniMassimi(skill) }
  // Alpha: qualche skill allenata ma non usabile del tutto (stessa regola dell'Industria)
  const alpha = [...skill.values()].some((s) => s.allenato > s.attivo)

  const elenco = regole(skill, incasso30, commissioni30, ordini)
  const info = new Map((await Promise.all(elenco.map((r) => infoSkill(r.id)))).map((i) => [i.id, i]))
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
    const tempoMs = prossimo ? ((spPerLivello(i.rank, prossimo) - spOra) / spAlMinuto(attr, i, alpha)) * MINUTO : null
    const inCoda = coda?.filter((c) => c.id === r.id).reduce((m, c) => Math.max(m, c.livello), 0) || null
    return { info: i, gruppo: r.gruppo, livello: lv, allenato, prossimo, tempoMs, mancano, vantaggio: v.testo, iskMese: v.iskMese ?? null, inCoda }
  })

  // La consigliata: più ISK al mese per ogni giorno di allenamento, tra quelle che puoi già
  // allenare e che non hai già messo in coda
  const valore = (v: VocePiano) => (v.iskMese ?? 0) / Math.max(1 / 24, (v.tempoMs ?? Infinity) / GIORNO)
  const consigliata =
    voci
      .filter((v) => v.prossimo && !v.mancano.length && (v.iskMese ?? 0) > 0 && !((v.inCoda ?? 0) >= v.prossimo))
      .reduce<VocePiano | null>((m, v) => (!m || valore(v) > valore(m) ? v : m), null) ?? null

  return { voci, consigliata, ordini, incasso30, commissioni30, alpha, coda }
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
