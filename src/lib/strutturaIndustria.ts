// La struttura esatta dove costruisci e dove stanno materiali e blueprint rispetto a lei.
// Il gioco lavora per stazione o struttura, non per sistema: un materiale nell'hangar di un'altra
// stazione dello stesso sistema va portato, e la tassa della struttura è di quella struttura.
// Senza la struttura scelta (o senza il permesso degli asset) la disponibilità sul posto non è verificata.
import { MOTORE_INDUSTRIA } from '../config'
import type { BlueprintIndividuale } from './blueprint'
import { esiGet } from './esi'
import { caricaLavori } from './lavori'
import { luogo } from './liquidazione'
import { nomeLuogo, scorteConLuogo } from './magazzino'

/** Stazioni NPC (60.000.000–63.999.999) e strutture dei giocatori (oltre 10^12): i posti dove si costruisce. */
export const eLuogoDiLavoro = (id: number) => (id >= 60_000_000 && id < 64_000_000) || id > 1_000_000_000_000

/** Dove sta un oggetto rispetto alla struttura dove costruisci. */
export interface Posizione {
  fuori: number | null // il luogo da cui portarlo; null se è già sul posto (o se non lo so)
  ore: number // ore dello spostamento (0 se è sul posto)
  verificata: boolean // false se non so dove sta, o se non hai scelto la struttura esatta
}

/**
 * Dove sta un oggetto (la sua stazione o struttura `radice`, nel sistema `sistemaRadice`) rispetto a dove
 * costruisci (`sistema`, e la struttura `scelta` se c'è). Con la struttura: sul posto solo se è lì, in
 * un'altra dello stesso sistema uno spostamento, altrove un trasporto. Senza: conta il sistema, ma non è
 * verificato. Senza la radice (asset non letti): lo considero sul posto, non verificato.
 */
export function posizione(radice: number | null, sistemaRadice: number | null, sistema: number, scelta: number | null): Posizione {
  if (radice === null) return { fuori: null, ore: 0, verificata: false }
  if (scelta !== null) {
    if (radice === scelta) return { fuori: null, ore: 0, verificata: true }
    if (sistemaRadice === null) return { fuori: radice, ore: MOTORE_INDUSTRIA.oreTrasporto, verificata: false }
    const ore = sistemaRadice === sistema ? MOTORE_INDUSTRIA.oreSpostamento : MOTORE_INDUSTRIA.oreTrasporto
    return { fuori: radice, ore, verificata: true }
  }
  if (sistemaRadice === sistema) return { fuori: null, ore: 0, verificata: false }
  if (sistemaRadice === null) return { fuori: null, ore: 0, verificata: false }
  return { fuori: radice, ore: MOTORE_INDUSTRIA.oreTrasporto, verificata: false }
}

/** La stazione o struttura di un blueprint: dalla mappa degli asset; senza, il suo luogo se è già una stazione o struttura. */
export function radiceDi(bp: Pick<BlueprintIndividuale, 'itemId' | 'luogoId'>, radici: Map<number, number> | null): number | null {
  const r = radici?.get(bp.itemId)
  if (r !== undefined && eLuogoDiLavoro(r)) return r
  return eLuogoDiLavoro(bp.luogoId) ? bp.luogoId : null
}

/** Il sistema di tanti luoghi insieme (null se CCP non risponde, per esempio una struttura senza accesso). */
export async function sistemiDi(luoghi: number[]): Promise<Map<number, number | null>> {
  const unici = [...new Set(luoghi)]
  const s = await Promise.all(unici.map((l) => luogo(l).then((x) => x.sistema, () => null)))
  return new Map(unici.map((l, i) => [l, s[i]]))
}

export type MotivoLuogo = 'stazione' | 'asset' | 'lavori'

export interface LuogoCandidato {
  luogoId: number
  nome: string
  motivi: MotivoLuogo[] // perché lo propongo: stazione NPC del sistema, ci hai roba, ci hai lavori
}

/**
 * I posti del sistema dove puoi costruire: le stazioni NPC (dati pubblici di CCP) e le stazioni o strutture
 * dove hai oggetti o lavori di industria. Le strutture dei giocatori che non usi non si possono elencare.
 */
export async function luoghiDelSistema(characterId: number, sistema: number): Promise<LuogoCandidato[]> {
  const motivi = new Map<number, Set<MotivoLuogo>>()
  const aggiungi = (id: number, m: MotivoLuogo) => {
    if (!eLuogoDiLavoro(id)) return
    const s = motivi.get(id) ?? new Set()
    s.add(m)
    motivi.set(id, s)
  }
  const [sis, asset, lavori] = await Promise.all([
    esiGet<{ stations?: number[] }>(`/universe/systems/${sistema}`).catch(() => null),
    scorteConLuogo(characterId)?.catch(() => null) ?? Promise.resolve(null),
    caricaLavori(characterId).catch(() => null),
  ])
  for (const id of sis?.stations ?? []) aggiungi(id, 'stazione')
  // Dove hai roba o lavori: solo quelli del sistema
  const tuoi = new Map<number, MotivoLuogo>()
  for (const r of new Set(asset?.radici.values() ?? [])) tuoi.set(r, 'asset')
  for (const l of lavori?.lavori ?? []) tuoi.set(l.luogoId, 'lavori')
  const sistemi = await sistemiDi([...tuoi.keys()].filter(eLuogoDiLavoro))
  for (const [id, m] of tuoi) if (sistemi.get(id) === sistema) aggiungi(id, m)
  for (const l of lavori?.lavori ?? []) if (motivi.has(l.luogoId)) motivi.get(l.luogoId)!.add('lavori')
  const ids = [...motivi.keys()]
  const nomi = await Promise.all(ids.map((id) => nomeLuogo(id)))
  return ids
    .map((id, i) => ({ luogoId: id, nome: nomi[i], motivi: [...motivi.get(id)!].sort() }))
    .sort((a, b) => Number(b.motivi.includes('lavori')) - Number(a.motivi.includes('lavori')) || b.motivi.length - a.motivi.length || a.nome.localeCompare(b.nome))
}
