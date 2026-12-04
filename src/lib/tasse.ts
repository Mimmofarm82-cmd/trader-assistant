// Le tue tasse reali, calcolate dalle skill del personaggio e, se c'è il permesso,
// dagli standing con chi possiede la stazione.
import { HUB, SKILL, TASSE } from '../config'
import { caricaSkill, livello } from './skill'
import { caricaStanding, type Standing } from './standing'

export interface Tasse {
  vendita: number // frazione, es. 0.0338
  broker: number
  accounting: number // livello 0-5
  brokerRelations: number
  standing: Standing | null // con la corporazione e la fazione della stazione, se letti
}

export function calcolaTasse(accounting: number, brokerRelations: number, standing: Standing | null = null): Tasse {
  const senzaStanding = TASSE.brokerBase - TASSE.riduzioneBrokerRelations * brokerRelations
  const broker = standing
    ? Math.max(
        TASSE.brokerMinimo,
        senzaStanding - TASSE.riduzioneStandingFazione * standing.fazione - TASSE.riduzioneStandingCorp * standing.corp,
      )
    : Math.max(0, senzaStanding)
  return {
    vendita: TASSE.venditaBase * (1 - TASSE.riduzioneAccounting * accounting),
    broker,
    accounting,
    brokerRelations,
    standing,
  }
}

/** Con la stazione (e il permesso degli standing) la commissione tiene conto degli standing. */
export async function tasseDelPersonaggio(characterId: number, stazione?: number): Promise<Tasse> {
  const hub = HUB.find((h) => h.stazione === stazione)
  const [s, standing] = await Promise.all([
    caricaSkill(characterId),
    hub ? caricaStanding(characterId).catch(() => null).then((m) => (m ? { corp: m.get(hub.corp.id) ?? 0, fazione: m.get(hub.fazione.id) ?? 0 } : null)) : null,
  ])
  return calcolaTasse(livello(s, SKILL.accounting), livello(s, SKILL.brokerRelations), standing)
}
