// Consuntivo dei lotti industriali: i lavori di industria del personaggio, salvati nel suo browser
// (chiave ta.lavori-industria, una per personaggio, nella copia di sicurezza), diventano lavori per la
// contabilità FIFO di lotti.ts: materiali consumati all'avvio, prodotti alla consegna, invenzioni nei fondi.
// CCP tiene i lavori finiti solo per circa 90 giorni e non dice l'ME del blueprint usato: lo leggo dai
// tuoi blueprint mentre il lavoro è in corso e lo salvo, così il conto resta anche dopo.
// Le funzioni senza rete né localStorage (unisciLavori, produzioniContabili, lavoriValidi) si provano con node --test.
import { caricaBlueprintUnoPerUno } from './blueprint'
import { esiGet } from './esi'
import { haPermesso } from './eveAuth'
import { quantitaMateriale, type Ricetta } from './industria'
import { PERMESSO_LAVORI } from './lavori'
import { t } from './lingua'
import type { ProduzioneContabile } from './lotti'

export const CHIAVE_LAVORI_INDUSTRIA = 'ta.lavori-industria'
const MASSIMO = 5000 // lavori salvati: i più vecchi escono per primi

/** Un lavoro di industria come lo salvo: i dati di CCP più l'ME del blueprint letto mentre era nel lavoro. */
export interface LavoroRegistrato {
  id: number
  attivita: number // 1 produzione, 5 copia, 8 invenzione (gli altri non entrano nel consuntivo)
  blueprintTipo: number
  blueprintId: number
  prodotto: number | null // produzione: l'oggetto; invenzione: il blueprint T2
  run: number
  riusciti: number | null // successful_runs: noto alla consegna
  costo: number | null // tassa del lavoro pagata a CCP
  inizio: string // ISO
  fine: string // ISO: fine prevista
  consegna: string | null // ISO: quando l'hai consegnato
  stato: string // active, paused, ready, delivered, cancelled, reverted
  luogo: number // stazione o struttura
  me: number | null // ME del blueprint usato (null se non l'ho mai visto)
  meDopo: boolean // ME letto dopo la fine del lavoro: un'eventuale ricerca fatta poi lo cambia
  visto: string // ISO: la prima volta che l'ho letto
}

/** Un lavoro come lo dà CCP con include_completed. */
export interface LavoroEsiConsuntivo {
  job_id: number
  activity_id: number
  blueprint_type_id: number
  blueprint_id: number
  product_type_id?: number
  runs: number
  successful_runs?: number
  cost?: number
  start_date: string
  end_date: string
  completed_date?: string
  status: string
  facility_id: number
  station_id?: number
}

const ATTIVITA_CONTATE = new Set([1, 5, 8])
const IN_CORSO = new Set(['active', 'paused', 'ready'])

/**
 * Unisce i lavori letti adesso con quelli salvati: un lavoro si salva una volta sola (per ID) e si aggiorna
 * (stato, consegna, riusciti, costo); l'ME si prende dai blueprint (`meDi`: ID del blueprint → ME) la prima
 * volta che lo vedo, segnando se il lavoro era già finito. Pura.
 */
export function unisciLavori(
  prima: LavoroRegistrato[],
  letti: LavoroEsiConsuntivo[],
  meDi: Map<number, number>,
  ora: string,
): LavoroRegistrato[] {
  const m = new Map(prima.map((x) => [x.id, x]))
  for (const j of letti) {
    if (!ATTIVITA_CONTATE.has(j.activity_id)) continue
    const c = m.get(j.job_id)
    const me = meDi.get(j.blueprint_id)
    const aggiornato: LavoroRegistrato = {
      id: j.job_id,
      attivita: j.activity_id,
      blueprintTipo: j.blueprint_type_id,
      blueprintId: j.blueprint_id,
      prodotto: j.product_type_id ?? null,
      run: j.runs,
      riusciti: j.successful_runs ?? c?.riusciti ?? null,
      costo: j.cost ?? c?.costo ?? null,
      inizio: j.start_date,
      fine: j.end_date,
      consegna: j.completed_date ?? c?.consegna ?? null,
      stato: j.status,
      luogo: j.station_id ?? j.facility_id,
      me: c?.me ?? me ?? null,
      meDopo: c?.me !== undefined && c.me !== null ? c.meDopo : me !== undefined && !IN_CORSO.has(j.status),
      visto: c?.visto ?? ora,
    }
    m.set(j.job_id, aggiornato)
  }
  return [...m.values()].sort((a, b) => b.inizio.localeCompare(a.inizio) || b.id - a.id).slice(0, MASSIMO)
}

const intero = (x: unknown) => Number.isInteger(x)
const numeroONull = (x: unknown) => x === null || (typeof x === 'number' && Number.isFinite(x))
const testo = (x: unknown) => typeof x === 'string'

/** Un elenco salvato (o da una copia di sicurezza) è valido? */
export function lavoriValidi(v: unknown): v is LavoroRegistrato[] {
  return (
    Array.isArray(v) &&
    v.length <= MASSIMO &&
    v.every((x) => {
      if (!x || typeof x !== 'object') return false
      const o = x as Record<string, unknown>
      return (
        intero(o.id) && intero(o.attivita) && intero(o.blueprintTipo) && intero(o.blueprintId) && intero(o.run) && intero(o.luogo) &&
        (o.prodotto === null || intero(o.prodotto)) && numeroONull(o.riusciti) && numeroONull(o.costo) && numeroONull(o.me) &&
        testo(o.inizio) && testo(o.fine) && testo(o.stato) && testo(o.visto) && (o.consegna === null || testo(o.consegna)) &&
        typeof o.meDopo === 'boolean'
      )
    })
  )
}

export function leggiLavoriRegistrati(): LavoroRegistrato[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE_LAVORI_INDUSTRIA) ?? '[]') as unknown
    return lavoriValidi(v) ? v : []
  } catch {
    return []
  }
}

/**
 * Legge da CCP i lavori (anche finiti) e i blueprint, e aggiorna i lavori salvati. null senza il permesso
 * dei lavori. Va chiamata spesso (Oggi, piano, lotti): l'ME si legge solo finché il blueprint esiste.
 */
export async function aggiornaLavoriRegistrati(characterId: number): Promise<LavoroRegistrato[] | null> {
  if (!haPermesso(PERMESSO_LAVORI)) return null
  const letti = await esiGet<LavoroEsiConsuntivo[]>(`/characters/${characterId}/industry/jobs?include_completed=true`, true)
  return registraLavori(characterId, letti)
}

/** Salva i lavori appena letti da CCP (da qualunque pagina), con l'ME dei blueprint che li stanno usando. */
export async function registraLavori(characterId: number, letti: LavoroEsiConsuntivo[]): Promise<LavoroRegistrato[]> {
  const bp = await (caricaBlueprintUnoPerUno(characterId)?.catch(() => null) ?? Promise.resolve(null))
  const meDi = new Map((bp?.elenco ?? []).map((x) => [x.itemId, x.me]))
  const tutti = unisciLavori(leggiLavoriRegistrati(), letti, meDi, new Date().toISOString())
  try {
    localStorage.setItem(CHIAVE_LAVORI_INDUSTRIA, JSON.stringify(tutti))
  } catch {
    // spazio pieno: il consuntivo usa quelli letti adesso
  }
  return tutti
}

const strutturaDeiGiocatori = (luogo: number) => luogo > 1_000_000_000_000

/**
 * I lavori salvati come lavori per la contabilità. Produzione: materiali della ricetta con l'ME del
 * blueprint (senza i bonus di una struttura dei giocatori, che CCP non dice: stima), pezzi alla consegna;
 * con un blueprint T2 il costo dell'invenzione viene dal fondo. Invenzione: datacore della ricetta per
 * tentativo, copie uscite = riusciti × run per copia (senza decryptor: stima). I lavori di copia non
 * entrano (la loro tassa è piccola e non si sa per quale invenzione è). Annullati e annullati da CCP no. Pura.
 */
export function produzioniContabili(lavori: LavoroRegistrato[], ricette: Ricetta[]): ProduzioneContabile[] {
  const perBlueprint = new Map(ricette.map((r) => [r.blueprint, r]))
  const fuori: ProduzioneContabile[] = []
  for (const j of lavori) {
    if (j.stato === 'cancelled' || j.stato === 'reverted') continue
    const consegnato = j.stato === 'delivered'
    const fine = consegnato ? (j.consegna ?? j.fine) : null
    const stima: string[] = []
    if (strutturaDeiGiocatori(j.luogo)) stima.push(t('struttura dei giocatori: i bonus ai materiali non sono noti, li conto senza bonus'))
    if (j.attivita === 1) {
      const r = perBlueprint.get(j.blueprintTipo)
      if (j.meDopo) stima.push(t('ME del blueprint letto dopo il lavoro'))
      fuori.push({
        lavoro: j.id,
        tipo: 'produzione',
        inizio: j.inizio,
        fine,
        prodotto: r?.prodotto ?? j.prodotto ?? j.blueprintTipo,
        run: j.run,
        pezzi: r ? j.run * r.quantita : 0,
        materiali: r && j.me !== null ? r.materiali.map((m) => ({ id: m.id, q: quantitaMateriale(m.q, j.run, j.me!) })) : null,
        costoLavoro: j.costo,
        costoScienza: r?.tech === 2 ? null : 0,
        ...(r?.tech === 2 ? { daFondo: j.blueprintTipo } : {}),
        stazione: j.luogo,
        stima,
      })
    } else if (j.attivita === 8 && j.prodotto !== null) {
      const r = perBlueprint.get(j.prodotto)
      const inv = r?.invenzione?.blueprintT1 === j.blueprintTipo ? r.invenzione : null
      stima.push(t('decryptor non noto: se ne hai usato uno, il suo costo e i run in più non ci sono'))
      fuori.push({
        lavoro: j.id,
        tipo: 'invenzione',
        inizio: j.inizio,
        fine,
        prodotto: j.prodotto,
        run: j.run,
        pezzi: 0,
        materiali: inv ? inv.materiali.map((m) => ({ id: m.id, q: m.q * j.run })) : null,
        costoLavoro: j.costo,
        costoScienza: 0,
        runOttenuti: consegnato && j.riusciti !== null && inv ? j.riusciti * inv.run : null,
        stazione: j.luogo,
        stima,
      })
    }
  }
  return fuori
}
