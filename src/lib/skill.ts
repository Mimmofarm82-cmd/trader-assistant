// Le skill del personaggio.
// CCP dà due livelli: «allenato» (quello che vedi nella coda) e «attivo» (quello che
// il gioco ti lascia usare davvero). Sono diversi quando il personaggio è Alpha e la
// skill, o quel livello, richiede Omega: in quel caso conta il livello attivo.
import { ORDINI_BASE, RAGGIO_PER_LIVELLO, SKILL } from '../config'
import { esiGet } from './esi'

export interface LivelliSkill {
  attivo: number
  allenato: number
}

export type Skill = Map<number, LivelliSkill>

const cache = new Map<number, Promise<Skill>>()

export function caricaSkill(characterId: number, rileggi = false): Promise<Skill> {
  let p = rileggi ? undefined : cache.get(characterId)
  if (!p) {
    p = esiGet<{
      skills: { skill_id: number; active_skill_level: number; trained_skill_level: number }[]
    }>(`/characters/${characterId}/skills`, true).then(
      (r) =>
        new Map(
          r.skills.map((s) => [
            s.skill_id,
            { attivo: s.active_skill_level, allenato: s.trained_skill_level },
          ]),
        ),
    )
    p.catch(() => cache.delete(characterId))
    cache.set(characterId, p)
  }
  return p
}

/** Il livello che il gioco ti lascia usare. */
export const livello = (skill: Skill, id: number) => skill.get(id)?.attivo ?? 0
/** Il livello che hai allenato (può essere più alto se sei Alpha). */
export const livelloAllenato = (skill: Skill, id: number) => skill.get(id)?.allenato ?? 0

/** Salti massimi per un'operazione a distanza: -1 = devi essere in stazione. */
export const raggio = (lv: number) => RAGGIO_PER_LIVELLO[Math.max(0, Math.min(5, lv))]

export function ordiniMassimi(skill: Skill): number {
  return (
    ORDINI_BASE +
    4 * livello(skill, SKILL.trade) +
    8 * livello(skill, SKILL.retail) +
    16 * livello(skill, SKILL.wholesale) +
    32 * livello(skill, SKILL.tycoon)
  )
}

/** Può operare a una certa distanza? (la regione intera conta solo se stessa regione) */
export function arriva(lv: number, salti: number, stessaRegione: boolean): boolean {
  const r = raggio(lv)
  if (r === Infinity) return stessaRegione
  if (r < 0) return false // livello 0: solo stando attraccato nella stazione stessa
  return salti <= r
}
