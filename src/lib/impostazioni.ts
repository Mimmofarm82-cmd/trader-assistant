// Preferenze personali, salvate solo in questo browser.
import { useEffect, useState } from 'react'
import {
  AUTOMAZIONE,
  INDUSTRIA,
  MOTORE_INDUSTRIA,
  OBIETTIVI,
  RAFFINAZIONE,
  SCENARI_TRADING,
  SCENARIO_RIFERIMENTO,
  TRASPORTO,
  type NomeProfilo,
  type Obiettivo,
  type ScenarioTrading,
} from '../config'
import { esiGet, esiPost } from './esi'
import type { Lingua } from './lingua'
import { t } from './lingua'
import type { Attivita } from './pianoSkill'
import type { ModoVendita } from './trasporto'
import type { TestiFiltri } from '../FiltriOccasioni'
import { TEMPO_PREDEFINITO, tempoValido, type TempoDisponibile } from './tempoTrading'
import { segnalaScrittura } from './spazio'
import type { ProfiloRaffinazione } from './profiliRaffinazione'
import type { PianoCrescita } from './crescita'

import {
  migraMenu,
  type Gruppo,
  type Modalita,
  type PaginaIndustria,
  type PaginaMining,
  type PaginaOrdini,
  type PaginaPatrimonio,
  type PaginaPersonaggio,
  type PaginaRisultati,
  type PaginaTrading,
} from './navigazione'
export type { Gruppo } from './navigazione'

export interface Impostazioni {
  base: { sistemaId: number; nome: string; regioneId: number; regioneNome: string } | null
  hubIndice: number
  avvisoSonoro: boolean // suono degli altri avvisi (ordini superati, lavori finiti…)
  suonoVendite: boolean // suono proprio quando un tuo ordine di vendita vende
  suonoAcquisti: boolean // suono proprio quando un tuo ordine d'acquisto compra
  notifiche: boolean
  profilo: NomeProfilo
  scenarioTrading: ScenarioTrading // scenario dei volumi (provvisorio) usato per le occasioni
  fondiPersonali: Record<string, number> // per personaggio: ISK per ricomprare nave e fitting, mai investiti
  obiettivo: Obiettivo
  versioneObiettivo: number // 2 = già passato una volta a «Più scambiati» (10/12/2026)
  tempoTrading: TempoDisponibile // «Poco lavoro»: tempo di oggi, accessi, oggetti e cambi che accetti
  traguardoIsk: number | null // patrimonio da raggiungere (scheda «Traguardi»)
  lingua?: Lingua // la legge e la cambia src/lib/lingua.ts
  // Scheda «Trasporto»
  trasportoDa: number // indice in HUB
  trasportoA: number
  stiva: number // m³
  modoVendita: ModoVendita
  // Schede: il programma riapre dove eri rimasto
  modalita: Modalita // come sono ordinati i menù: trading (un menù per attività) o industria (il flusso della produzione)
  gruppo: Gruppo
  schedaTrading: PaginaTrading
  schedaOrdini: PaginaOrdini
  filtroOrdini: 'tutti' | 'acquisto' | 'vendita' // «I tuoi ordini»: quali mostrare
  schedaRisultati: PaginaRisultati
  schedaIndustria: PaginaIndustria
  schedaMining: PaginaMining
  schedaPatrimonio: PaginaPatrimonio
  schedaPersonaggio: PaginaPersonaggio
  attivitaSkill: Attivita // «Piano skill»: cosa vuoi fare nel gioco
  promemoriaOrari: boolean // avviso all'inizio delle ore in cui vendi di più
  avvisoOccasioni: boolean // cerca da solo le occasioni e avvisa quando ne compare una buona
  sogliaOccasioni: number // ISK al giorno di profitto atteso
  filtriOccasioni: TestiFiltri // filtri della ricerca delle occasioni, come li hai scritti
  // Dove raffini: resa base della stazione o struttura e tassa di raffinazione, in frazione
  resaBaseRaffinazione: number
  tassaRaffinazione: number
  // Valori di una stazione o struttura precisa (chiave: id del luogo); senza, valgono quelli sopra
  profiliRaffinazione: Record<string, ProfiloRaffinazione>
  pianiCrescita: Record<string, PianoCrescita> // per personaggio: Risultati → Piano di crescita
  // Scheda «Industria»
  me: number
  te: number
  venditaIndustria: 'subito' | 'ordine'
  soloConSkill: boolean
  soloMiei: boolean // classifica Industria: solo i blueprint che ho (o da cui posso inventare)
  livelloIndustria: 'T1' | 'T2' | 'tutti'
  decryptor: 'auto' | number // 0 = nessuno
  // Tassa della struttura dove costruisci: il valore che il giocatore legge nel gioco, con la data (dato
  // dichiarato). La chiave è l'ID della stazione o struttura scelta; le chiavi vecchie sono un sistema
  // (valgono solo finché non scegli la struttura). Senza, vale la tassa NPC PROVVISORIA di config.ts.
  struttureIndustria: Record<string, { tassa: number; data: string }>
  // La stazione o struttura esatta dove costruisci (nel sistema della base): materiali e blueprint
  // contano «sul posto» solo lì. null = non scelta: la disponibilità sul posto non è verificata.
  strutturaIndustria: { luogoId: number; nome: string; sistemaId: number } | null
  // Motore dei lotti: in quanti giorni, con quale obiettivo e su quante linee (null = dalle skill)
  orizzonteIndustria: number
  obiettivoIndustria: 'utile' | 'rendimento' | 'rientro' | 'pocoLavoro'
  lineeIndustria: number | null
  prodottoCalcolatore: number | null
  runCalcolatore: number | null // run proposti quando apri il calcolatore dalla classifica
  oggettoMappa: number | null // «Mappa economica»: l'oggetto al centro
}

const CHIAVE = 'ta.impostazioni' // localStorage
const PREDEFINITE: Impostazioni = {
  base: null,
  hubIndice: 0,
  avvisoSonoro: true,
  suonoVendite: true,
  suonoAcquisti: true,
  notifiche: false,
  profilo: 'equilibrato',
  scenarioTrading: SCENARIO_RIFERIMENTO,
  fondiPersonali: {},
  obiettivo: 'scambi', // dal 10/12/2026: prima i più scambiati, perché gli ordini non restino fermi
  versioneObiettivo: 2,
  tempoTrading: TEMPO_PREDEFINITO,
  traguardoIsk: null,
  trasportoDa: 0, // Jita
  trasportoA: 2, // Dodixie
  stiva: TRASPORTO.stivaPredefinita,
  modoVendita: 'subito',
  modalita: 'trading',
  gruppo: 'inizio', // chi arriva per la prima volta parte dalla pagina Inizio
  schedaTrading: 'stazione',
  schedaOrdini: 'ordini',
  filtroOrdini: 'tutti',
  schedaRisultati: 'profitti',
  schedaIndustria: 'classifica',
  schedaMining: 'minerale',
  schedaPatrimonio: 'capitale',
  schedaPersonaggio: 'profilo',
  attivitaSkill: 'trading',
  promemoriaOrari: false,
  avvisoOccasioni: false,
  sogliaOccasioni: AUTOMAZIONE.sogliaOccasioni,
  filtriOccasioni: { categoria: '', prezzoMin: '', prezzoMax: '', margineMin: '', pezziGiornoMin: '', compraMax: '', vendiMax: '' },
  resaBaseRaffinazione: RAFFINAZIONE.resaBaseStazione,
  tassaRaffinazione: RAFFINAZIONE.tassaPredefinita,
  profiliRaffinazione: {},
  pianiCrescita: {},
  me: INDUSTRIA.mePredefinito,
  te: INDUSTRIA.tePredefinito,
  venditaIndustria: 'ordine',
  soloConSkill: true,
  soloMiei: false,
  livelloIndustria: 'T1',
  decryptor: 'auto',
  struttureIndustria: {},
  strutturaIndustria: null,
  orizzonteIndustria: MOTORE_INDUSTRIA.orizzontePredefinito,
  obiettivoIndustria: 'utile',
  lineeIndustria: null,
  prodottoCalcolatore: null,
  runCalcolatore: null,
  oggettoMappa: null,
}

/**
 * Il 05/12/2026 i menu sono stati riorganizzati: «Affari» è diventato «Commercio», i contratti
 * sono passati in «Ordini», la guida in «Inizio» e il mining ha un menu suo. Chi aveva salvato
 * una scheda vecchia riapre la stessa funzione nel posto nuovo.
 */
function migra(v: Record<string, unknown>): Partial<Impostazioni> {
  const x = { ...v } as Record<string, unknown>
  const affari = x.schedaAffari as string | undefined
  if (x.gruppo === 'affari') {
    if (affari === 'contratti') Object.assign(x, { gruppo: 'ordini', schedaOrdini: 'contratti' })
    else if (affari === 'guida') x.gruppo = 'inizio'
    else x.gruppo = 'commercio'
  }
  if (affari && ['stazione', 'trasporto', 'preferiti', 'calcolatore'].includes(affari) && !x.schedaTrading) x.schedaTrading = affari
  delete x.schedaAffari
  const ind = x.schedaIndustria as string | undefined
  if (ind && ['minerale', 'mining', 'cosafarne'].includes(ind)) {
    if (x.gruppo === 'industria') x.gruppo = 'mining'
    x.schedaMining = ind
    x.schedaIndustria = 'classifica'
  }
  // 06/12/2026: menù Trading, Patrimonio, Personaggio e Impostazioni in alto (vedi navigazione.ts)
  migraMenu(x)
  // 10/12/2026: nuovo obiettivo «Più scambiati», il predefinito. Chi aveva il vecchio predefinito (rendimento)
  // passa una volta sola al nuovo; chi aveva scelto un altro obiettivo lo tiene, e può sempre cambiarlo.
  if (x.versioneObiettivo !== 2) {
    if (x.obiettivo === undefined || x.obiettivo === 'rendimento') x.obiettivo = 'scambi'
    x.versioneObiettivo = 2
  }
  if (x.obiettivo !== undefined && !Object.hasOwn(OBIETTIVI, String(x.obiettivo))) delete x.obiettivo
  if (x.oggettoMappa !== undefined && !(Number.isInteger(x.oggettoMappa) && (x.oggettoMappa as number) > 0)) delete x.oggettoMappa
  if (x.scenarioTrading !== undefined && !(String(x.scenarioTrading) in SCENARI_TRADING)) delete x.scenarioTrading
  if (x.tempoTrading !== undefined) x.tempoTrading = tempoValido(x.tempoTrading)
  if (x.fondiPersonali !== undefined) {
    const f = x.fondiPersonali
    x.fondiPersonali =
      f && typeof f === 'object' && !Array.isArray(f)
        ? Object.fromEntries(Object.entries(f).filter(([k, v]) => /^\d+$/.test(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0))
        : {}
  }
  if (x.orizzonteIndustria !== undefined && !MOTORE_INDUSTRIA.orizzonti.includes(x.orizzonteIndustria as number)) delete x.orizzonteIndustria
  if (x.obiettivoIndustria !== undefined && !['utile', 'rendimento', 'rientro', 'pocoLavoro'].includes(String(x.obiettivoIndustria)))
    delete x.obiettivoIndustria
  if (x.lineeIndustria !== undefined && x.lineeIndustria !== null && !(Number.isInteger(x.lineeIndustria) && (x.lineeIndustria as number) >= 1))
    delete x.lineeIndustria
  if (x.strutturaIndustria !== undefined && x.strutturaIndustria !== null) {
    const s = x.strutturaIndustria as Record<string, unknown>
    const valida = typeof s === 'object' && Number.isInteger(s.luogoId) && Number.isInteger(s.sistemaId) && typeof s.nome === 'string'
    if (!valida) x.strutturaIndustria = null
  }
  if (x.pianiCrescita !== undefined && !(x.pianiCrescita && typeof x.pianiCrescita === 'object' && !Array.isArray(x.pianiCrescita)))
    x.pianiCrescita = {}
  return x as Partial<Impostazioni>
}

function leggi(): Impostazioni {
  try {
    return { ...PREDEFINITE, ...migra(JSON.parse(localStorage.getItem(CHIAVE) ?? '{}')) }
  } catch {
    return PREDEFINITE
  }
}

// Un solo stato condiviso fra tutte le parti della pagina.
let attuali = leggi()
const ascoltatori = new Set<(i: Impostazioni) => void>()

export const leggiImpostazioni = () => attuali

export function cambiaImpostazioni(modifica: Partial<Impostazioni>) {
  attuali = { ...attuali, ...modifica }
  try {
    localStorage.setItem(CHIAVE, JSON.stringify(attuali))
  } catch (e) {
    segnalaScrittura(CHIAVE, e)
  }
  ascoltatori.forEach((f) => f(attuali))
}

export function useImpostazioni(): Impostazioni {
  const [i, setI] = useState(attuali)
  useEffect(() => {
    ascoltatori.add(setI)
    return () => {
      ascoltatori.delete(setI)
    }
  }, [])
  return i
}

// ---------- luoghi ----------

/** Trova un sistema solare dal nome (es. «Perimeter») e la sua regione. */
export async function cercaSistema(nome: string): Promise<NonNullable<Impostazioni['base']>> {
  const r = await esiPost<{ systems?: { id: number; name: string }[] }>('/universe/ids', [nome.trim()])
  const s = r?.systems?.[0]
  if (!s) throw new Error(t('Non trovo il sistema «{nome}». Scrivi il nome esatto, es. Perimeter.', { nome }))
  const sistema = await esiGet<{ constellation_id: number }>(`/universe/systems/${s.id}`)
  const cost = await esiGet<{ region_id: number }>(`/universe/constellations/${sistema.constellation_id}`)
  const reg = await esiGet<{ name: string }>(`/universe/regions/${cost.region_id}`)
  return { sistemaId: s.id, nome: s.name, regioneId: cost.region_id, regioneNome: reg.name }
}

const saltiCache = new Map<string, Promise<number>>()

/** Numero di salti tra due sistemi (rotta più breve). */
export function salti(da: number, a: number): Promise<number> {
  if (da === a) return Promise.resolve(0)
  const k = `${da}:${a}`
  let p = saltiCache.get(k)
  if (!p) {
    p = esiGet<number[]>(`/route/${da}/${a}?flag=shortest`).then((r) => r.length - 1)
    saltiCache.set(k, p)
  }
  return p
}
