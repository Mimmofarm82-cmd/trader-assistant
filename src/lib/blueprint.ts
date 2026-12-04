// I blueprint del personaggio (originali e copie), letti da ESI: solo lettura.
import { esiGetTutte } from './esi'
import { haPermesso } from './eveAuth'

export const PERMESSO_BLUEPRINT = 'esi-characters.read_blueprints.v1'

export interface MioBlueprint {
  originale: boolean
  me: number
  te: number
  run: number // run disponibili: infiniti per l'originale, la somma delle copie migliori per le copie
  copie: number // quante copie con questi ME e TE
}

/** Per id del blueprint: il migliore che hai (l'originale con più ME, altrimenti le copie con più ME). */
export type MieiBlueprint = Map<number, MioBlueprint>

interface BlueprintEsi {
  type_id: number
  quantity: number // -1 originale, -2 copia, altrimenti originali impilati
  runs: number // -1 per l'originale
  material_efficiency: number
  time_efficiency: number
}

const cache = new Map<number, Promise<MieiBlueprint>>()

/** null se il login non ha ancora il permesso: va rifatto una volta. */
export function caricaMieiBlueprint(characterId: number, rileggi = false): Promise<MieiBlueprint> | null {
  if (!haPermesso(PERMESSO_BLUEPRINT)) return null
  let p = rileggi ? undefined : cache.get(characterId)
  if (!p) {
    p = esiGetTutte<BlueprintEsi>(`/characters/${characterId}/blueprints`, true).then(raggruppa)
    p.catch(() => cache.delete(characterId))
    cache.set(characterId, p)
  }
  return p
}

const migliore = (a: { me: number; te: number }, b: { me: number; te: number }) =>
  b.me > a.me || (b.me === a.me && b.te > a.te)

function raggruppa(elenco: BlueprintEsi[]): MieiBlueprint {
  const m: MieiBlueprint = new Map()
  for (const b of elenco) {
    const originale = b.quantity !== -2
    const nuovo: MioBlueprint = {
      originale,
      me: b.material_efficiency,
      te: b.time_efficiency,
      run: originale ? Infinity : b.runs,
      copie: originale ? 0 : 1,
    }
    const c = m.get(b.type_id)
    if (!c) m.set(b.type_id, nuovo)
    else if (c.originale !== originale) {
      if (originale) m.set(b.type_id, nuovo) // l'originale vince sulle copie
    } else if (migliore(c, nuovo)) m.set(b.type_id, nuovo)
    else if (!originale && c.me === nuovo.me && c.te === nuovo.te) {
      c.run += nuovo.run
      c.copie += 1
    }
  }
  return m
}
