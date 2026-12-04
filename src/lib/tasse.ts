// Le tue tasse reali, calcolate dalle skill del personaggio.
import { SKILL, TASSE } from '../config'
import { esiGet } from './esi'

export interface Tasse {
  vendita: number // frazione, es. 0.0338
  broker: number
  accounting: number // livello 0-5
  brokerRelations: number
}

export function calcolaTasse(accounting: number, brokerRelations: number): Tasse {
  return {
    vendita: TASSE.venditaBase * (1 - TASSE.riduzioneAccounting * accounting),
    broker: Math.max(0, TASSE.brokerBase - TASSE.riduzioneBrokerRelations * brokerRelations),
    accounting,
    brokerRelations,
  }
}

export async function tasseDelPersonaggio(characterId: number): Promise<Tasse> {
  const r = await esiGet<{ skills: { skill_id: number; active_skill_level: number }[] }>(
    `/characters/${characterId}/skills`,
    true,
  )
  const livello = (id: number) => r.skills.find((s) => s.skill_id === id)?.active_skill_level ?? 0
  return calcolaTasse(livello(SKILL.accounting), livello(SKILL.brokerRelations))
}
