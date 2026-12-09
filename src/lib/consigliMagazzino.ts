// «Cosa conviene fare» con quello che hai in magazzino:
// - da vendere: la merce ferma, le rocce che rendono di più grezze e i materiali;
// - da raffinare: le rocce che rendono di più raffinate, con i materiali che otterrai;
// - da usare nell'industria: gli oggetti T1 che rendono più che vendere i materiali.
// Solo consigli: vendere, raffinare e costruire lo fai tu nel gioco.
import { parametriPer, type ProfiloRaffinazione } from './profiliRaffinazione'
import { INDUSTRIA, type Hub } from '../config'
import type { MieiBlueprint } from './blueprint'
import { analizza, caricaDepositi, cosaCostruire, type Costruzione, type Deposito } from './cosaFarne'
import { mediaSettimana } from './erroriPrezzo'
import { nomiOggetti } from './esporta'
import type { Magazzino } from './magazzino'
import { prezziFuzzwork } from './magazzino'
import { prezziMinerale, resa, type DatiMinerale, type Roccia } from './minerale'
import { prezzoSotto } from './prezzi'
import { contabilitaDi, costoResiduoMedio } from './contabilita'
import { transazioniSalvate } from './profitti'
import type { Skill } from './skill'
import type { Tasse } from './tasse'
import type { ModoVendita } from './industria'

const UGUALE = 0.02 // sotto il 2% di differenza le due strade valgono uguale: tengo la più semplice (vendere)
const DEPOSITI_PER_INDUSTRIA = 2 // per non aspettare troppo: i due depositi con più materiali
const PROPOSTE_PER_DEPOSITO = 3
const DA_VENDERE_MASSIMI = 30

export interface DaVendere {
  typeId: number
  nome: string
  quantita: number
  luogoId: number
  luogo: string
  nelHub: boolean
  prezzoConsigliato: number | null // appena sotto il venditore più economico dell'hub
  valore: number // al prezzo consigliato
  costoMedio: number | null // quanto l'hai pagato, dalle tue compravendite salvate
  tipo: 'merce' | 'roccia' | 'materiale'
  usatoPer: string[] // prodotti che potresti costruirci (vedi «Da usare nell'industria»)
}

export interface DaRaffinare {
  roccia: Roccia
  quantita: number
  luogoId: number
  luogo: string
  porzioni: number
  avanzo: number // pezzi che restano grezzi: meno di una porzione
  resa: number
  grezzo: number // ISK vendendo la roccia
  raffinato: number // ISK vendendo i materiali (tassa tolta)
  materiali: { id: number; nome: string; quantita: number; valore: number | null }[]
}

export interface DaCostruire {
  k: Costruzione
  luogoId: number
  luogo: string
  nomi: Record<number, string>
  prezzoBlueprint: number | null // per comprarlo, se non ce l'hai
  skillMancanti: { nome: string; lv: number; hai: number }[]
  dallaRaffinazione: boolean // servono materiali che avrai solo raffinando le rocce
}

export interface Consigli {
  vendere: DaVendere[]
  raffinare: DaRaffinare[]
  costruire: DaCostruire[]
  senzaPermesso: boolean
}

export interface ParametriConsigli {
  hub: Hub
  sistema: number
  me: number
  te: number
  modoVendita: ModoVendita
  resaBase: number
  tassaRaffinazione: number
  profili?: Record<string, ProfiloRaffinazione> // resa e tassa per luogo; senza, i valori generali
  tasse: Tasse
  skill: Skill | null
  miei: MieiBlueprint | null
}

/** Primo giro (veloce): cosa vendere e cosa raffinare. */
export async function consigliBase(
  magazzino: Magazzino,
  characterId: number,
  par: ParametriConsigli,
): Promise<{ consigli: Consigli; depositi: Deposito[]; dati: DatiMinerale | null; prezzi: Map<number, number> }> {
  // Costo storico delle scorte: FIFO dei pezzi comprati e non ancora venduti
  const costi = costoResiduoMedio(contabilitaDi(transazioniSalvate()))
  const dep = await caricaDepositi(characterId)
  const dati = dep?.dati ?? null
  const depositi = dep?.depositi ?? []
  const diMinerale = new Set<number>(
    dati ? [...dati.rocce.map((r) => r.id), ...dati.rocce.flatMap((r) => r.materiali.map((m) => m.id))] : [],
  )

  // Merce normale ferma (rocce e materiali li guardo a parte)
  const vendere: DaVendere[] = magazzino.fermaTutta
    .filter((f) => !diMinerale.has(f.typeId) && f.ordine > 0)
    .map((f) => {
      const prezzo = prezzoSotto(f.ordine / f.quantita)
      return {
        typeId: f.typeId,
        nome: f.nome,
        quantita: f.quantita,
        luogoId: f.luogoId,
        luogo: f.luogo,
        nelHub: f.nelHub,
        prezzoConsigliato: prezzo,
        valore: prezzo * f.quantita,
        costoMedio: costi.get(f.typeId) ?? null,
        tipo: 'merce' as const,
        usatoPer: [],
      }
    })

  // Rocce e materiali: prezzi con un ordine di vendita nell'hub
  const raffinare: DaRaffinare[] = []
  let prezzi = new Map<number, number>()
  if (dati && depositi.length) {
    const perId = new Map(dati.rocce.map((r) => [r.id, r]))
    const ids = new Set<number>()
    depositi.forEach((d) => {
      d.rocce.forEach((p) => {
        ids.add(p.typeId)
        perId.get(p.typeId)?.materiali.forEach((m) => ids.add(m.id))
      })
      d.materiali.forEach((p) => ids.add(p.typeId))
    })
    prezzi = await prezziMinerale(par.hub, [...ids], 'ordine')
    for (const d of depositi) {
      const nelHub = d.id === par.hub.stazione
      const raff = parametriPer(d.id, par.profili, { resa: par.resaBase, tassa: par.tassaRaffinazione })
      const a = analizza(d, dati, par.skill, prezzi, raff.resa, raff.tassa)
      for (const r of a.rocce) {
        const diff = r.confronto.differenza
        if (diff !== null && diff > UGUALE && r.raffinato !== null && r.grezzo !== null) {
          const q = resa(par.skill, r.roccia, raff.resa)
          const porzioni = Math.floor(r.pila.quantita / r.roccia.porzione)
          if (porzioni < 1) continue
          raffinare.push({
            roccia: r.roccia,
            quantita: r.pila.quantita,
            luogoId: d.id,
            luogo: d.nome,
            porzioni,
            avanzo: r.pila.quantita - porzioni * r.roccia.porzione,
            resa: q,
            grezzo: r.grezzo,
            raffinato: r.raffinato,
            materiali: r.roccia.materiali.map((m) => {
              const quantita = Math.floor(porzioni * m.q * q * (1 - raff.tassa))
              const p = prezzi.get(m.id)
              return { id: m.id, nome: dati.nomi[m.id] ?? String(m.id), quantita, valore: p ? p * quantita : null }
            }),
          })
        } else {
          const p = prezzi.get(r.pila.typeId)
          if (!p) continue
          const prezzo = prezzoSotto(p)
          vendere.push({
            typeId: r.pila.typeId,
            nome: r.pila.nome,
            quantita: r.pila.quantita,
            luogoId: d.id,
            luogo: d.nome,
            nelHub,
            prezzoConsigliato: prezzo,
            valore: prezzo * r.pila.quantita,
            costoMedio: costi.get(r.pila.typeId) ?? null,
            tipo: 'roccia',
            usatoPer: [],
          })
        }
      }
      for (const m of d.materiali) {
        const p = prezzi.get(m.typeId)
        if (!p) continue
        const prezzo = prezzoSotto(p)
        vendere.push({
          typeId: m.typeId,
          nome: m.nome,
          quantita: m.quantita,
          luogoId: d.id,
          luogo: d.nome,
          nelHub,
          prezzoConsigliato: prezzo,
          valore: prezzo * m.quantita,
          costoMedio: costi.get(m.typeId) ?? null,
          tipo: 'materiale',
          usatoPer: [],
        })
      }
    }
  }

  return {
    consigli: {
      vendere: vendere.sort((a, b) => b.valore - a.valore).slice(0, DA_VENDERE_MASSIMI),
      raffinare: raffinare.sort((a, b) => b.raffinato - b.grezzo - (a.raffinato - a.grezzo)),
      costruire: [],
      senzaPermesso: dep === null,
    },
    depositi,
    dati,
    prezzi,
  }
}

/** Secondo giro (più lento): cosa costruire con i materiali dei depositi più ricchi. */
export async function consigliIndustria(
  depositi: Deposito[],
  dati: DatiMinerale,
  prezzi: Map<number, number>,
  par: ParametriConsigli,
  avanza: (testo: string) => void,
): Promise<DaCostruire[]> {
  // I depositi con più valore in materiali (quelli in hangar più quelli dalla raffinazione)
  const analizzati = depositi
    .map((d) => {
      const raff = parametriPer(d.id, par.profili, { resa: par.resaBase, tassa: par.tassaRaffinazione })
      return { d, a: analizza(d, dati, par.skill, prezzi, raff.resa, raff.tassa) }
    })
    .filter((x) => x.a.materiali.length > 0)
    .sort((x, y) => y.a.totaleMigliore - x.a.totaleMigliore)
    .slice(0, DEPOSITI_PER_INDUSTRIA)

  const risultato: DaCostruire[] = []
  for (const { d, a } of analizzati) {
    avanza(d.nome)
    const scorta = new Map(a.materiali.map((m) => [m.id, m.hangar + m.daRaffinare]))
    const inHangar = new Map(a.materiali.map((m) => [m.id, m.hangar]))
    const alpha = par.skill ? [...par.skill.values()].some((s) => s.allenato > s.attivo) : false
    const { proposte, nomi } = await cosaCostruire(
      scorta,
      {
        hub: par.hub,
        sistema: par.sistema,
        me: par.me,
        te: par.te,
        alpha,
        modoVendita: par.modoVendita,
        tasse: par.tasse,
        skill: par.skill,
        miei: par.miei,
      },
      () => {},
    )
    // Scarto i prodotti con un prezzo di vendita fuori mercato rispetto alla media di 7 giorni
    const scelte: Costruzione[] = []
    for (const k of proposte) {
      if (scelte.length >= PROPOSTE_PER_DEPOSITO) break
      const media = await mediaSettimana(par.hub.regione, k.calcolo.ricetta.prodotto).catch(() => null)
      if (media !== null && k.calcolo.prezzoVendita <= media * INDUSTRIA.prezzoMassimoSuMedia) scelte.push(k)
    }
    if (!scelte.length) continue
    // Prezzo del blueprint (per chi non ce l'ha) e nomi delle skill mancanti
    const blueprint = scelte.filter((k) => !k.calcolo.mio).map((k) => k.calcolo.ricetta.blueprint)
    const skillIds = scelte.flatMap((k) => k.calcolo.skillMancanti.map((s) => s.id))
    const [prezziBp, nomiSkill] = await Promise.all([
      blueprint.length ? prezziFuzzwork(par.hub.stazione, blueprint).catch(() => ({})) : Promise.resolve({}),
      skillIds.length ? nomiOggetti(skillIds).catch(() => new Map<number, string>()) : Promise.resolve(new Map<number, string>()),
    ])
    for (const k of scelte) {
      const bp = (prezziBp as Record<string, { sell: { min: string } }>)[k.calcolo.ricetta.blueprint]
      risultato.push({
        k,
        luogoId: d.id,
        luogo: d.nome,
        nomi: { ...dati.nomi, ...nomi },
        prezzoBlueprint: k.calcolo.mio ? null : Number(bp?.sell.min) || null,
        skillMancanti: k.calcolo.skillMancanti.map((s) => ({ nome: nomiSkill.get(s.id) ?? String(s.id), lv: s.lv, hai: s.hai })),
        dallaRaffinazione: k.usati.some((u) => u.quantita > (inHangar.get(u.id) ?? 0)),
      })
    }
  }
  return risultato.sort((a, b) => b.k.calcolo.profitto - a.k.calcolo.profitto)
}

/** Segna sui materiali da vendere per cosa potresti usarli invece. */
export function segnaUsi(vendere: DaVendere[], costruire: DaCostruire[]): DaVendere[] {
  return vendere.map((v) => {
    if (v.tipo === 'merce') return v
    const prodotti = costruire
      .filter((c) => c.luogoId === v.luogoId && c.k.usati.some((u) => u.id === v.typeId))
      .map((c) => c.nomi[c.k.calcolo.ricetta.prodotto] ?? String(c.k.calcolo.ricetta.prodotto))
    return { ...v, usatoPer: [...new Set(prodotti)] }
  })
}
