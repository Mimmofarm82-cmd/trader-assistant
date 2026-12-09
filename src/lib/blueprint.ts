// I blueprint del personaggio (originali e copie), letti da ESI: solo lettura.
// Il dato vero è l'elenco uno per uno (BlueprintIndividuale: dove sta, run rimasti, lavoro che lo
// usa); il riepilogo per tipo (MieiBlueprint) è solo una vista per i calcoli.
import { esiGet, esiGetTutte } from './esi'
import { haPermesso } from './eveAuth'
import { PERMESSO_LAVORI } from './lavori'

export const PERMESSO_BLUEPRINT = 'esi-characters.read_blueprints.v1'

export interface MioBlueprint {
  originale: boolean
  me: number
  te: number
  run: number // run disponibili: infiniti per l'originale, la somma delle copie migliori per le copie
  copie: number // quante copie con questi ME e TE
  originali?: number // quanti originali con questi ME e TE (senza: uno). Ogni originale fa un lavoro alla volta
  runCopie?: number[] // i run di ogni copia: ogni copia è un lavoro a sé (senza, una copia sola con `run`)
  idCopie?: number[] // l'ID dell'oggetto di ogni copia, nello stesso ordine di runCopie (se letto da CCP)
  occupati: number // di questi blueprint, quanti sono in un lavoro non ancora consegnato
}

/** Per id del blueprint: il migliore che hai (l'originale con più ME, altrimenti le copie con più ME). */
export type MieiBlueprint = Map<number, MioBlueprint>

/** Un blueprint come lo vede il gioco: un oggetto con il suo ID, il suo posto e i suoi run. */
export interface BlueprintIndividuale {
  itemId: number
  typeId: number
  luogoId: number // stazione, struttura o contenitore dove sta
  flag: string // dove dentro il luogo (hangar, contenitore…)
  originale: boolean
  quantita: number // originali impilati: più di uno; copie: sempre 1
  me: number
  te: number
  run: number | null // run rimasti della copia; null per l'originale (infiniti)
  lavoro: { id: number; attivita: number; fine: number } | null // il lavoro che lo sta usando, se c'è
}

export interface BlueprintEsi {
  item_id: number
  type_id: number
  location_id: number
  location_flag: string
  quantity: number // -1 originale, -2 copia, altrimenti originali impilati
  runs: number // -1 per l'originale
  material_efficiency: number
  time_efficiency: number
}

export interface LavoroBlueprintEsi {
  job_id: number
  activity_id: number
  blueprint_id: number // l'ID dell'oggetto blueprint usato
  status: string
  end_date: string
}

/** Dall'elenco di CCP ai blueprint uno per uno, con il lavoro (non consegnato) che li occupa. */
export function blueprintDaEsi(elenco: BlueprintEsi[], lavori: LavoroBlueprintEsi[] = []): BlueprintIndividuale[] {
  const aperti = new Map(
    lavori
      .filter((j) => j.status === 'active' || j.status === 'paused' || j.status === 'ready')
      .map((j) => [j.blueprint_id, { id: j.job_id, attivita: j.activity_id, fine: Date.parse(j.end_date) }]),
  )
  return elenco.map((b) => {
    const originale = b.quantity !== -2
    return {
      itemId: b.item_id,
      typeId: b.type_id,
      luogoId: b.location_id,
      flag: b.location_flag,
      originale,
      quantita: b.quantity > 0 ? b.quantity : 1,
      me: b.material_efficiency,
      te: b.time_efficiency,
      run: originale ? null : Math.max(0, b.runs),
      lavoro: aperti.get(b.item_id) ?? null,
    }
  })
}

const migliore = (a: { me: number; te: number }, b: { me: number; te: number }) =>
  b.me > a.me || (b.me === a.me && b.te > a.te)

/** Il riepilogo per tipo: l'originale vince sulle copie; tra le copie, quelle con ME e TE migliori. */
export function riepilogoBlueprint(elenco: BlueprintIndividuale[]): MieiBlueprint {
  const m: MieiBlueprint = new Map()
  for (const b of elenco) {
    const nuovo: MioBlueprint = {
      originale: b.originale,
      me: b.me,
      te: b.te,
      run: b.originale ? Infinity : (b.run ?? 0),
      copie: b.originale ? 0 : 1,
      ...(b.originale ? { originali: b.quantita } : {}),
      runCopie: b.originale ? [] : [b.run ?? 0],
      idCopie: b.originale ? [] : [b.itemId],
      occupati: b.lavoro ? 1 : 0,
    }
    const c = m.get(b.typeId)
    if (!c) m.set(b.typeId, nuovo)
    else if (c.originale !== b.originale) {
      if (b.originale) m.set(b.typeId, nuovo) // l'originale vince sulle copie
    } else if (migliore(c, nuovo)) m.set(b.typeId, nuovo)
    else if (c.me === nuovo.me && c.te === nuovo.te) {
      if (!b.originale) {
        c.run += nuovo.run
        c.copie += 1
        c.runCopie = [...(c.runCopie ?? []), b.run ?? 0]
        c.idCopie = [...(c.idCopie ?? []), b.itemId]
      } else c.originali = (c.originali ?? 1) + (nuovo.originali ?? 1)
      c.occupati += nuovo.occupati
    }
  }
  return m
}

const cache = new Map<number, Promise<{ elenco: BlueprintIndividuale[]; ora: number }>>()

/** I blueprint uno per uno; null se il login non ha ancora il permesso: va rifatto una volta. */
export function caricaBlueprintUnoPerUno(
  characterId: number,
  rileggi = false,
): Promise<{ elenco: BlueprintIndividuale[]; ora: number }> | null {
  if (!haPermesso(PERMESSO_BLUEPRINT)) return null
  let p = rileggi ? undefined : cache.get(characterId)
  if (!p) {
    p = Promise.all([
      esiGetTutte<BlueprintEsi>(`/characters/${characterId}/blueprints`, true),
      // Senza il permesso dei lavori non so quali sono occupati: restano come liberi
      haPermesso(PERMESSO_LAVORI)
        ? esiGet<LavoroBlueprintEsi[]>(`/characters/${characterId}/industry/jobs`, true).catch(() => [])
        : Promise.resolve([]),
    ]).then(([b, j]) => ({ elenco: blueprintDaEsi(b, j), ora: Date.now() }))
    p.catch(() => cache.delete(characterId))
    cache.set(characterId, p)
  }
  return p
}

/** Il riepilogo per tipo; null se il login non ha ancora il permesso. */
export function caricaMieiBlueprint(characterId: number, rileggi = false): Promise<MieiBlueprint> | null {
  return caricaBlueprintUnoPerUno(characterId, rileggi)?.then((x) => riepilogoBlueprint(x.elenco)) ?? null
}
