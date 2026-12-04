// Standing del personaggio con corporazioni e fazioni NPC: solo lettura.
// Servono a calcolare la commissione broker vera nelle stazioni NPC.
import { esiGet } from './esi'
import { haPermesso } from './eveAuth'

export const PERMESSO_STANDING = 'esi-characters.read_standings.v1'

export interface Standing {
  corp: number // da -10 a 10
  fazione: number
}

interface StandingEsi {
  from_id: number
  from_type: 'agent' | 'npc_corp' | 'faction'
  standing: number
}

const cache = new Map<number, Promise<Map<number, number>>>()

/** null se il login non ha ancora il permesso degli standing. */
export function caricaStanding(characterId: number, rileggi = false): Promise<Map<number, number> | null> {
  if (!haPermesso(PERMESSO_STANDING)) return Promise.resolve(null)
  let p = rileggi ? undefined : cache.get(characterId)
  if (!p) {
    p = esiGet<StandingEsi[]>(`/characters/${characterId}/standings`, true).then(
      (l) => new Map(l.filter((x) => x.from_type !== 'agent').map((x) => [x.from_id, x.standing])),
    )
    p.catch(() => cache.delete(characterId))
    cache.set(characterId, p)
  }
  return p
}
