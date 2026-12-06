import { useEffect, useState } from 'react'
// Lavori di industria in corso: produzione, ricerca, copie, invenzione e reazioni.
// Solo lettura, permesso esi-industry. Consegnare il lavoro lo fa il giocatore nel gioco.
import { esiGet } from './esi'
import { nomiOggetti } from './esporta'
import { haPermesso } from './eveAuth'
import { t } from './lingua'
import { nomeLuogo } from './magazzino'
import { caricaSkill, livello } from './skill'

export const PERMESSO_LAVORI = 'esi-industry.read_character_jobs.v1'

interface LavoroEsi {
  job_id: number
  activity_id: number
  blueprint_type_id: number
  product_type_id?: number
  runs: number
  status: 'active' | 'paused' | 'ready' | 'delivered' | 'cancelled' | 'reverted'
  start_date: string
  end_date: string
  station_id?: number
  facility_id: number
  cost?: number
  probability?: number
}

export type Linea = 'produzione' | 'ricerca' | 'reazioni'

export interface Lavoro {
  id: number
  attivita: number
  linea: Linea
  tipoId: number // il prodotto, o il blueprint se il lavoro non ne crea uno
  nome: string
  blueprint: string
  runs: number
  inizio: number // ms
  fine: number // ms
  inPausa: boolean
  luogo: string
  luogoId: number
  costo: number
  probabilita: number | null // solo invenzione
}

export interface Lavori {
  lavori: Lavoro[]
  linee: Record<Linea, { usate: number; massimo: number | null }>
}

const LINEA: Record<number, Linea> = { 1: 'produzione', 3: 'ricerca', 4: 'ricerca', 5: 'ricerca', 7: 'ricerca', 8: 'ricerca', 9: 'reazioni', 11: 'reazioni' }

/** Il nome dell'attività, come nella finestra Industria del gioco. */
export function nomeAttivita(id: number): string {
  switch (id) {
    case 1:
      return t('Produzione')
    case 3:
      return t('Ricerca sul tempo (TE)')
    case 4:
      return t('Ricerca sui materiali (ME)')
    case 5:
      return t('Copia')
    case 7:
      return t('Reverse engineering')
    case 8:
      return t('Invenzione')
    case 9:
    case 11:
      return t('Reazione')
    default:
      return t('Altro')
  }
}

// Skill che danno linee in più: una di base, più una per livello di ciascuna
const SKILL_LINEE: Record<Linea, number[]> = {
  produzione: [3387, 24625], // Mass Production, Advanced Mass Production
  ricerca: [3406, 24624], // Laboratory Operation, Advanced Laboratory Operation
  reazioni: [45748, 45749], // Mass Reactions, Advanced Mass Reactions
}

/** I lavori non ancora consegnati; null se il login non ha il permesso. */
export async function caricaLavori(characterId: number): Promise<Lavori | null> {
  if (!haPermesso(PERMESSO_LAVORI)) return null
  const [grezzi, skill] = await Promise.all([
    esiGet<LavoroEsi[]>(`/characters/${characterId}/industry/jobs`, true),
    caricaSkill(characterId).catch(() => null),
  ])
  const aperti = grezzi.filter((j) => j.status === 'active' || j.status === 'paused' || j.status === 'ready')
  const tipi = aperti.flatMap((j) => [j.blueprint_type_id, j.product_type_id ?? j.blueprint_type_id])
  const luoghiId = [...new Set(aperti.map((j) => j.station_id ?? j.facility_id))]
  const [nomi, nomiL] = await Promise.all([
    tipi.length ? nomiOggetti(tipi) : Promise.resolve(new Map<number, string>()),
    Promise.all(luoghiId.map(nomeLuogo)).then((n) => new Map(luoghiId.map((id, i) => [id, n[i]]))),
  ])

  const lavori: Lavoro[] = aperti
    .map((j) => {
      const tipoId = j.product_type_id ?? j.blueprint_type_id
      const luogoId = j.station_id ?? j.facility_id
      return {
        id: j.job_id,
        attivita: j.activity_id,
        linea: LINEA[j.activity_id] ?? 'ricerca',
        tipoId,
        nome: nomi.get(tipoId) ?? String(tipoId),
        blueprint: nomi.get(j.blueprint_type_id) ?? String(j.blueprint_type_id),
        runs: j.runs,
        inizio: Date.parse(j.start_date),
        fine: Date.parse(j.end_date),
        inPausa: j.status === 'paused',
        luogo: nomiL.get(luogoId) ?? String(luogoId),
        luogoId,
        costo: j.cost ?? 0,
        probabilita: j.activity_id === 8 && j.probability !== undefined ? j.probability : null,
      }
    })
    .sort((a, b) => a.fine - b.fine)

  const linea = (l: Linea) => ({
    usate: lavori.filter((x) => x.linea === l).length,
    massimo: skill ? 1 + SKILL_LINEE[l].reduce((s, id) => s + livello(skill, id), 0) : null,
  })
  return { lavori, linee: { produzione: linea('produzione'), ricerca: linea('ricerca'), reazioni: linea('reazioni') } }
}

/** Quanto manca, in parole brevi: «2 g 4 h», «3 h 12 min», «8 min». */
export function mancano(ms: number): string {
  const min = Math.max(0, Math.ceil(ms / 60_000))
  const g = Math.floor(min / 1440)
  const h = Math.floor((min % 1440) / 60)
  const m = min % 60
  if (g > 0) return h ? t('{g} g {h} h', { g, h }) : t('{g} g', { g })
  if (h > 0) return m ? t('{h} h {m} min', { h, m }) : t('{h} h', { h })
  return t('{m} min', { m: Math.max(1, m) })
}

// Gli ultimi lavori letti, condivisi: lo spazio di lavoro li mostra senza chiederli di nuovo a CCP.
let ultimiLavori: { dati: Lavori | null; ora: Date } | null = null
const ascoltatoriLavori = new Set<() => void>()

export function pubblicaLavori(dati: Lavori | null): void {
  ultimiLavori = { dati, ora: new Date() }
  ascoltatoriLavori.forEach((f) => f())
}

export function useUltimiLavori() {
  const [v, setV] = useState(ultimiLavori)
  useEffect(() => {
    const f = () => setV(ultimiLavori)
    ascoltatoriLavori.add(f)
    f()
    return () => {
      ascoltatoriLavori.delete(f)
    }
  }, [])
  return v
}
