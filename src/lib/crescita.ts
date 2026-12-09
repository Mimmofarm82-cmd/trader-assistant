// Piano di crescita del patrimonio di trading: dove vuoi arrivare, a che ritmo, e se sei in linea.
// Funzioni pure (niente rete né localStorage): le provano i test in tests/crescita.test.ts.
// Il rendimento è un'IPOTESI che scegli tu (o che leggo dai tuoi risultati veri): la proiezione
// dice dove arrivi SE il ritmo regge, non promette niente.
import { CRESCITA, type FaseCrescita, type ParametriFase } from '../configCrescita.ts'

export interface PianoCrescita {
  rendimentoGiorno: number // frazione per giorno di trading (0,005 = 0,5%)
  giorniSettimana: number // giorni in cui segui gli ordini, 1–7
  speseSettimana: number // ISK che togli ogni settimana (navi, PLEX…), non reinvestiti
  calo: boolean // il rendimento in % scende quando il capitale passa alla fase successiva
  inizio: string | null // quando hai avviato il piano (ISO)
  capitaleIniziale: number | null // il patrimonio di trading in quel momento
}

export const PIANO_VUOTO: PianoCrescita = {
  rendimentoGiorno: CRESCITA.fasi.fondamenta.rendimentoGiorno,
  giorniSettimana: CRESCITA.giorniSettimana,
  speseSettimana: 0,
  calo: true,
  inizio: null,
  capitaleIniziale: null,
}

const SETTIMANA = 7 * 86_400_000
const ORDINE_FASI: FaseCrescita[] = ['fondamenta', 'crescita', 'scala']

export function faseDi(capitale: number): FaseCrescita {
  return ORDINE_FASI.find((f) => capitale < CRESCITA.fasi[f].fino) ?? 'scala'
}
export const parametriFase = (f: FaseCrescita): ParametriFase => CRESCITA.fasi[f]

/** Errori dei parametri, per evidenziare il campo «da correggere». Vuoto se va tutto bene. */
export function erroriPiano(p: PianoCrescita, obiettivo: number | null): ('obiettivo' | 'rendimento' | 'giorni' | 'spese')[] {
  const e: ('obiettivo' | 'rendimento' | 'giorni' | 'spese')[] = []
  if (obiettivo === null || !Number.isFinite(obiettivo) || obiettivo <= 0) e.push('obiettivo')
  if (!Number.isFinite(p.rendimentoGiorno) || p.rendimentoGiorno <= 0 || p.rendimentoGiorno > 0.05) e.push('rendimento')
  if (!Number.isInteger(p.giorniSettimana) || p.giorniSettimana < 1 || p.giorniSettimana > 7) e.push('giorni')
  if (!Number.isFinite(p.speseSettimana) || p.speseSettimana < 0) e.push('spese')
  return e
}

/**
 * Il rendimento con cui cresce un certo capitale. Con «calo» il tuo rendimento si scala come quelli
 * consigliati delle fasi: se passi da «fondamenta» (0,8%) a «crescita» (0,5%) il tuo scende negli
 * stessi rapporti. `base` è il capitale da cui parte il piano.
 */
export function rendimentoPer(p: PianoCrescita, capitale: number, base: number): number {
  if (!p.calo) return p.rendimentoGiorno
  return (p.rendimentoGiorno * parametriFase(faseDi(capitale)).rendimentoGiorno) / parametriFase(faseDi(base)).rendimentoGiorno
}

export interface Settimana {
  n: number // 1 = la prima settimana dopo la partenza
  data: number // ms, fine della settimana
  capitale: number // patrimonio atteso a fine settimana
  profitto: number // profitto della settimana (prima delle spese)
  fase: FaseCrescita
}

export interface Proiezione {
  settimane: Settimana[]
  arrivo: Settimana | null // la settimana in cui raggiungi l'obiettivo
  tappe: { quota: number; settimana: Settimana | null; giaFatta: boolean }[]
  // perché non arrivi: le spese mangiano il profitto, o servirebbero più di 5 anni
  problema: null | 'non-cresce' | 'troppo-lontano'
}

export function proietta(partenza: number, obiettivo: number, p: PianoCrescita, da: number): Proiezione {
  const settimane: Settimana[] = []
  let capitale = partenza
  let arrivo: Settimana | null = null
  let problema: Proiezione['problema'] = null
  if (partenza < obiettivo)
    for (let n = 1; n <= CRESCITA.settimaneMassime; n++) {
      const profitto = capitale * rendimentoPer(p, capitale, partenza) * p.giorniSettimana
      const nuovo = capitale + profitto - p.speseSettimana
      if (!(nuovo > capitale)) {
        problema = 'non-cresce'
        break
      }
      capitale = nuovo
      const s: Settimana = { n, data: da + n * SETTIMANA, capitale, profitto, fase: faseDi(capitale) }
      settimane.push(s)
      if (capitale >= obiettivo) {
        arrivo = s
        break
      }
    }
  if (partenza < obiettivo && !arrivo && !problema) problema = 'troppo-lontano'
  const tappe = [0.25, 0.5, 0.75, 1].map((quota) => {
    const soglia = obiettivo * quota
    return { quota, giaFatta: partenza >= soglia, settimana: settimane.find((s) => s.capitale >= soglia) ?? null }
  })
  return { settimane, arrivo, tappe, problema }
}

/** Il patrimonio atteso dopo un certo tempo dalla partenza (interpolato dentro la settimana). */
export function attesoDopo(partenza: number, p: PianoCrescita, ms: number): number {
  if (ms <= 0) return partenza
  const settimane = ms / SETTIMANA
  const intere = Math.floor(settimane)
  let capitale = partenza
  for (let n = 0; n < intere && n < CRESCITA.settimaneMassime; n++)
    capitale = Math.max(0, capitale + capitale * rendimentoPer(p, capitale, partenza) * p.giorniSettimana - p.speseSettimana)
  const parte = settimane - intere
  const prossimo = capitale + capitale * rendimentoPer(p, capitale, partenza) * p.giorniSettimana - p.speseSettimana
  return Math.max(0, capitale + (prossimo - capitale) * parte)
}

export type StatoPiano = 'avanti' | 'in-linea' | 'indietro'

/** Sei in linea con il piano? Confronta il patrimonio di oggi con quello atteso dalla partenza. */
export function confronta(p: PianoCrescita, oggi: number, patrimonio: number) {
  if (p.inizio === null || p.capitaleIniziale === null) return null
  const trascorso = oggi - Date.parse(p.inizio)
  if (!Number.isFinite(trascorso) || trascorso < 0) return null
  const atteso = attesoDopo(p.capitaleIniziale, p, trascorso)
  const scarto = atteso > 0 ? (patrimonio - atteso) / atteso : 0
  const stato: StatoPiano = scarto > CRESCITA.tolleranza ? 'avanti' : scarto < -CRESCITA.tolleranza ? 'indietro' : 'in-linea'
  return { atteso, scarto, stato, giorni: trascorso / 86_400_000 }
}

/**
 * Il rendimento che hai avuto davvero: profitto netto di trading (registro FIFO, senza depositi, doni,
 * trasferimenti o PLEX) diviso per i giorni in cui hai venduto e per il patrimonio. null se i dati sono
 * pochi: allora la stima non è disponibile.
 */
export function rendimentoReale(x: { profitto: number; giorniAttivi: number; giorniCoperti: number; vendite: number }, capitale: number): number | null {
  if (!(capitale > 0) || x.giorniCoperti < CRESCITA.giorniDatiMinimi || x.vendite < CRESCITA.venditeMinime || x.giorniAttivi < 3) return null
  const r = x.profitto / x.giorniAttivi / capitale
  return Number.isFinite(r) ? r : null
}

export type RendimentoConsigliato =
  | { fonte: 'dati'; valore: number } // il tuo rendimento reale positivo, usato con prudenza
  | { fonte: 'perdita'; valore: number } // il tuo rendimento reale è zero o negativo: resta il segnale, niente ipotesi positive
  | { fonte: 'non-disponibile'; valore: null; scenarioFase: number } // dati insufficienti: nessuna stima

/**
 * Il rendimento consigliato viene SOLO dai tuoi dati. Zero o una perdita osservata non riattivano il
 * rendimento positivo della fase; senza dati sufficienti la stima non è disponibile e il valore della
 * fase resta soltanto uno scenario manuale, da scegliere e dichiarare.
 */
export function rendimentoConsigliato(capitale: number, reale: number | null): RendimentoConsigliato {
  if (reale !== null && Number.isFinite(reale)) {
    if (reale > 0) return { valore: Math.min(0.05, reale * CRESCITA.prudenzaDati), fonte: 'dati' }
    return { valore: reale, fonte: 'perdita' }
  }
  return { valore: null, fonte: 'non-disponibile', scenarioFase: parametriFase(faseDi(capitale)).rendimentoGiorno }
}

export type ChiaveSkill = ParametriFase['skill'][number]['chiave']

/** Che cosa fare in questa fase: oggetti, profilo, reinvestimento e skill che ti mancano. */
export function consigliFase(capitale: number, livelli: Partial<Record<ChiaveSkill, number>> | null) {
  const fase = faseDi(capitale)
  const par = parametriFase(fase)
  const skill = par.skill.map((s) => ({ ...s, attuale: livelli ? (livelli[s.chiave] ?? 0) : null }))
  return { fase, parametri: par, skillMancanti: skill.filter((s) => s.attuale === null || s.attuale < s.livello), skill }
}
