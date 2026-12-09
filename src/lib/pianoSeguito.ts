// Il piano di produzione che il giocatore ha scelto di seguire: uno per personaggio, nel suo browser
// (chiave ta.piano-industria, compresa nella copia di sicurezza), e i lavori letti da CCP per confrontarlo.
// Leggere il piano non spende né avvia niente.
import { caricaBlueprintUnoPerUno } from './blueprint'
import { registraLavori, type LavoroEsiConsuntivo } from './consuntivoIndustria'
import { esiGet } from './esi'
import { haPermesso } from './eveAuth'
import { PERMESSO_LAVORI } from './lavori'
import { leggiPianoSalvato, type LavoroGioco, type PianoSalvato } from './piano'

export const CHIAVE_PIANO = 'ta.piano-industria'
const EVENTO = 'ta-piano-industria' // un'altra pagina ha cambiato il piano seguito

function tuttiIPiani(): Record<string, unknown> {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE_PIANO) ?? '{}') as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** Il piano seguito dal personaggio, se c'è ed è leggibile. */
export function leggiPiano(characterId: number): PianoSalvato | null {
  const v = tuttiIPiani()[String(characterId)]
  const p = leggiPianoSalvato(v === undefined ? null : JSON.stringify(v))
  return p && p.characterId === characterId ? p : null
}

/** Salva (o con null toglie) il piano seguito dal personaggio; gli altri personaggi restano com'erano. */
export function scriviPiano(characterId: number, p: PianoSalvato | null): void {
  const tutti = tuttiIPiani()
  if (p) tutti[String(characterId)] = p
  else delete tutti[String(characterId)]
  localStorage.setItem(CHIAVE_PIANO, JSON.stringify(tutti))
  window.dispatchEvent(new Event(EVENTO))
}

/** Chiama f quando il piano seguito cambia (da un'altra pagina o da un ripristino). Restituisce come smettere. */
export function ascoltaPiano(f: () => void): () => void {
  const daAltraScheda = (e: StorageEvent) => e.key === CHIAVE_PIANO && f()
  window.addEventListener(EVENTO, f)
  window.addEventListener('storage', daAltraScheda)
  return () => {
    window.removeEventListener(EVENTO, f)
    window.removeEventListener('storage', daAltraScheda)
  }
}

interface LavoroEsiCompleto {
  job_id: number
  activity_id: number
  blueprint_type_id: number
  runs: number
  start_date: string
  end_date: string
  status: string
  product_type_id?: number
  successful_runs?: number
}

/**
 * I run delle copie di blueprint libere (non in un lavoro), per tipo: servono a verificare che le copie T2
 * inventate ci siano davvero. null senza il permesso dei blueprint. CCP aggiorna l'elenco fino a ogni ora.
 */
export async function copieLibere(characterId: number): Promise<Map<number, number> | null> {
  const p = caricaBlueprintUnoPerUno(characterId)
  if (!p) return null
  const { elenco } = await p
  const m = new Map<number, number>()
  for (const x of elenco) if (!x.originale && !x.lavoro) m.set(x.typeId, (m.get(x.typeId) ?? 0) + (x.run ?? 0))
  return m
}

/** I lavori del personaggio, anche quelli consegnati (per il confronto con il piano); null senza permesso. */
export async function lavoriDelGioco(characterId: number): Promise<LavoroGioco[] | null> {
  if (!haPermesso(PERMESSO_LAVORI)) return null
  const j = await esiGet<(LavoroEsiCompleto & LavoroEsiConsuntivo)[]>(`/characters/${characterId}/industry/jobs?include_completed=true`, true)
  // Gli stessi lavori vanno nel consuntivo industriale (con l'ME dei blueprint letto adesso)
  void registraLavori(characterId, j).catch(() => {})
  return j.map((x) => ({
    id: x.job_id,
    attivita: x.activity_id,
    blueprintTipo: x.blueprint_type_id,
    run: x.runs,
    inizio: Date.parse(x.start_date),
    fine: Date.parse(x.end_date),
    stato: x.status,
    prodottoTipo: x.product_type_id ?? null,
    riusciti: x.successful_runs ?? null,
  }))
}
