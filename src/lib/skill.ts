// Le skill del personaggio, lette una volta sola per sessione.
import { ORDINI_BASE, RAGGIO_PER_LIVELLO, SKILL } from '../config'
import { esiGet } from './esi'

const cache = new Map<number, Promise<Map<number, number>>>()

export function caricaSkill(characterId: number): Promise<Map<number, number>> {
  let p = cache.get(characterId)
  if (!p) {
    p = esiGet<{ skills: { skill_id: number; active_skill_level: number }[] }>(
      `/characters/${characterId}/skills`,
      true,
    ).then((r) => new Map(r.skills.map((s) => [s.skill_id, s.active_skill_level])))
    p.catch(() => cache.delete(characterId))
    cache.set(characterId, p)
  }
  return p
}

export const livello = (skill: Map<number, number>, id: number) => skill.get(id) ?? 0

/** Salti massimi per un'operazione a distanza: -1 = devi essere in stazione. */
export const raggio = (lv: number) => RAGGIO_PER_LIVELLO[Math.max(0, Math.min(5, lv))]

export function ordiniMassimi(skill: Map<number, number>): number {
  return (
    ORDINI_BASE +
    4 * livello(skill, SKILL.trade) +
    8 * livello(skill, SKILL.retail) +
    16 * livello(skill, SKILL.wholesale) +
    32 * livello(skill, SKILL.tycoon)
  )
}

/** Può operare a una certa distanza? (salti; la regione intera conta solo se stessa regione) */
export function arriva(lv: number, salti: number, stessaRegione: boolean): boolean {
  const r = raggio(lv)
  if (r === Infinity) return stessaRegione
  if (r < 0) return false // livello 0: solo stando attraccato nella stazione stessa
  return salti <= r
}
