// I miei contratti: scambi di oggetti, trasporti, aste e prestiti in cui il personaggio
// è chi li ha aperti, chi li deve accettare o chi li ha accettati. Solo lettura, permesso esi-contracts.
import type { Hub } from '../config'
import { esiGet, esiGetTutte } from './esi'
import { nomiOggetti } from './esporta'
import { haPermesso } from './eveAuth'
import { t } from './lingua'
import { nomeLuogo, prezziFuzzwork } from './magazzino'

export const PERMESSO_CONTRATTI = 'esi-contracts.read_character_contracts.v1'

type TipoEsi = 'unknown' | 'item_exchange' | 'auction' | 'courier' | 'loan'
type StatoEsi =
  | 'outstanding'
  | 'in_progress'
  | 'finished_issuer'
  | 'finished_contractor'
  | 'finished'
  | 'cancelled'
  | 'rejected'
  | 'failed'
  | 'deleted'
  | 'reversed'

interface ContrattoEsi {
  contract_id: number
  issuer_id: number
  assignee_id: number
  acceptor_id: number
  type: TipoEsi
  status: StatoEsi
  title?: string
  availability: 'public' | 'personal' | 'corporation' | 'alliance'
  date_issued: string
  date_expired: string
  date_accepted?: string
  date_completed?: string
  days_to_complete?: number
  price?: number
  reward?: number
  collateral?: number
  buyout?: number
  volume?: number
  start_location_id?: number
  end_location_id?: number
}

interface OggettoEsi {
  type_id: number
  quantity: number
  is_included: boolean
}

export type Situazione = 'aperto' | 'scaduto' | 'in-viaggio' | 'concluso' | 'annullato' | 'fallito'

export interface Contratto {
  id: number
  tipo: TipoEsi
  situazione: Situazione
  titolo: string
  mio: boolean // l'ho aperto io
  controparte: string | null // chi lo deve accettare o chi l'ha accettato
  pubblico: boolean
  prezzo: number
  ricompensa: number
  garanzia: number
  volume: number
  emesso: string
  scade: string
  concluso: string | null
  giorniPerConsegna: number | null
  partenza: string | null
  partenzaId: number | null
  arrivo: string | null // solo trasporti
  arrivoId: number | null
  // Merce che dai (scambi di oggetti) o che trasporti, valutata ai prezzi dell'hub
  oggetti: { nome: string; quantita: number }[] | null
  valoreSubito: number | null
  valoreOrdine: number | null
  chiedi: { nome: string; quantita: number }[] | null // oggetti richiesti in cambio
}

export interface Contratti {
  attivi: Contratto[]
  chiusi: Contratto[]
}

const OGGETTI_PER_CONTRATTO = 20 // contratti di cui leggo gli oggetti: quelli ancora aperti

function situazione(c: ContrattoEsi, adesso: number): Situazione {
  switch (c.status) {
    case 'outstanding':
      return Date.parse(c.date_expired) < adesso ? 'scaduto' : 'aperto'
    case 'in_progress':
      return 'in-viaggio'
    case 'finished':
    case 'finished_issuer':
    case 'finished_contractor':
      return 'concluso'
    case 'failed':
      return 'fallito'
    default:
      return 'annullato'
  }
}

/** Contratti degli ultimi 30 giorni; null se il login non ha il permesso. */
export async function caricaContratti(characterId: number, hub: Hub): Promise<Contratti | null> {
  if (!haPermesso(PERMESSO_CONTRATTI)) return null
  const adesso = Date.now()
  const tutti = (await esiGetTutte<ContrattoEsi>(`/characters/${characterId}/contracts`, true)).filter(
    (c) => c.status !== 'deleted' && adesso - Date.parse(c.date_issued) < 30 * 86_400_000,
  )

  // Gli oggetti, solo per i contratti ancora aperti o in viaggio
  const daLeggere = tutti
    .filter((c) => ['outstanding', 'in_progress'].includes(c.status) && c.type !== 'loan')
    .slice(0, OGGETTI_PER_CONTRATTO)
  const oggetti = new Map<number, OggettoEsi[]>()
  await Promise.all(
    daLeggere.map((c) =>
      esiGet<OggettoEsi[]>(`/characters/${characterId}/contracts/${c.contract_id}/items`, true)
        .then((o) => oggetti.set(c.contract_id, o))
        .catch(() => {}),
    ),
  )

  const tipi = [...new Set([...oggetti.values()].flat().map((o) => o.type_id))]
  const persone = [
    ...new Set(tutti.flatMap((c) => [c.issuer_id, c.assignee_id, c.acceptor_id]).filter((id) => id && id !== characterId)),
  ]
  const luoghiId = [
    ...new Set(tutti.flatMap((c) => [c.start_location_id, c.end_location_id]).filter((id): id is number => !!id)),
  ]
  const [nomi, prezzi, nomiL] = await Promise.all([
    nomiOggetti([...tipi, ...persone]).catch(() => new Map<number, string>()),
    tipi.length ? prezziFuzzwork(hub.stazione, tipi).catch(() => null) : Promise.resolve(null),
    Promise.all(luoghiId.map(nomeLuogo)).then((n) => new Map(luoghiId.map((id, i) => [id, n[i]]))),
  ])

  const contratti: Contratto[] = tutti.map((c) => {
    const mio = c.issuer_id === characterId
    const altro = mio ? c.acceptor_id || c.assignee_id : c.issuer_id
    const o = oggetti.get(c.contract_id)
    const dati = o?.filter((x) => x.is_included) ?? null
    const valuta = (lato: 'buy' | 'sell') =>
      dati && prezzi
        ? dati.reduce((s, x) => {
            const p = prezzi[x.type_id]
            return s + x.quantity * (Number(lato === 'buy' ? p?.buy.max : p?.sell.min) || 0)
          }, 0)
        : null
    const elenco = (l: OggettoEsi[] | null | undefined) =>
      l ? l.map((x) => ({ nome: nomi.get(x.type_id) ?? String(x.type_id), quantita: x.quantity })) : null
    return {
      id: c.contract_id,
      tipo: c.type,
      situazione: situazione(c, adesso),
      titolo: c.title?.trim() ?? '',
      mio,
      controparte: altro && altro !== characterId ? (nomi.get(altro) ?? null) : null,
      pubblico: c.availability === 'public',
      prezzo: c.price ?? 0,
      ricompensa: c.reward ?? 0,
      garanzia: c.collateral ?? 0,
      volume: c.volume ?? 0,
      emesso: c.date_issued,
      scade: c.date_expired,
      concluso: c.date_completed ?? null,
      giorniPerConsegna: c.type === 'courier' ? (c.days_to_complete ?? null) : null,
      partenza: c.start_location_id ? (nomiL.get(c.start_location_id) ?? null) : null,
      partenzaId: c.start_location_id ?? null,
      arrivo: c.type === 'courier' && c.end_location_id ? (nomiL.get(c.end_location_id) ?? null) : null,
      arrivoId: c.type === 'courier' ? (c.end_location_id ?? null) : null,
      oggetti: elenco(dati),
      valoreSubito: valuta('buy'),
      valoreOrdine: valuta('sell'),
      chiedi: elenco(o?.filter((x) => !x.is_included)),
    }
  })

  const attivo = (c: Contratto) => c.situazione === 'aperto' || c.situazione === 'scaduto' || c.situazione === 'in-viaggio'
  return {
    attivi: contratti.filter(attivo).sort((a, b) => a.scade.localeCompare(b.scade)),
    chiusi: contratti
      .filter((c) => !attivo(c))
      .sort((a, b) => (b.concluso ?? b.emesso).localeCompare(a.concluso ?? a.emesso))
      .slice(0, 20),
  }
}

/** Il tipo del contratto a parole. */
export function nomeTipo(tipo: TipoEsi): string {
  switch (tipo) {
    case 'item_exchange':
      return t('Scambio di oggetti')
    case 'courier':
      return t('Trasporto')
    case 'auction':
      return t('Asta')
    case 'loan':
      return t('Prestito')
    default:
      return t('Altro')
  }
}

/**
 * Il consiglio sul prezzo: se vendi merce per meno di quanto la pagherebbero
 * subito gli ordini di acquisto dell'hub, o se compri pagando più del prezzo di vendita.
 */
export function confrontoPrezzo(c: Contratto): 'sotto' | 'sopra' | null {
  if (c.tipo !== 'item_exchange' || c.valoreSubito === null || c.valoreOrdine === null) return null
  const daiMerce = (c.oggetti?.length ?? 0) > 0
  if (!daiMerce || c.chiedi?.length) return null
  // Chi apre il contratto dà la merce e riceve il prezzo
  if (c.mio && c.valoreSubito > 0 && c.prezzo < c.valoreSubito * 0.95) return 'sotto'
  if (!c.mio && c.valoreOrdine > 0 && c.prezzo > c.valoreOrdine * 1.05) return 'sopra'
  return null
}
