// Valore di liquidazione della merce rimasta: legge da CCP i compratori della regione di ogni
// stazione e usa liquida() (src/lib/capitale.ts). Ogni regione resta separata: un compratore di
// The Forge non compra la merce che sta ad Amarr. Solo lettura: non vende niente.
import { liquida, type Liquidazione, type OrdineBook, type Richiesta } from './capitale'
import { esiGet, esiGetTutte } from './esi'
import { salti } from './impostazioni'
import type { Lotto } from './lotti'
import { inParallelo } from './mercato'

const MASSIMO_OGGETTI = 40
const MASSIMO_SISTEMI_LONTANI = 30

interface Luogo {
  sistema: number
  regione: number
}

const luoghi = new Map<number, Promise<Luogo>>()

export function luogo(id: number): Promise<Luogo> {
  let p = luoghi.get(id)
  if (!p) {
    p = (async () => {
      const sistema =
        id >= 1_000_000_000_000
          ? (await esiGet<{ solar_system_id: number }>(`/universe/structures/${id}`, true)).solar_system_id
          : (await esiGet<{ system_id: number }>(`/universe/stations/${id}`)).system_id
      const s = await esiGet<{ constellation_id: number }>(`/universe/systems/${sistema}`)
      const c = await esiGet<{ region_id: number }>(`/universe/constellations/${s.constellation_id}`)
      return { sistema, regione: c.region_id }
    })()
    luoghi.set(id, p)
    p.catch(() => luoghi.delete(id))
  }
  return p
}

export interface RisultatoLiquidazione {
  righe: Liquidazione[]
  nonCalcolati: number[] // oggetti per cui CCP non ha risposto: copertura parziale
  oltreIlLimite: number // oggetti non calcolati perché troppi
  ora: Date
  /** Rifà il conto con gli stessi compratori letti (per esempio per vendere solo una parte). */
  rifai: (richieste: { typeId: number; luogo: number; pezzi: number }[]) => Liquidazione[]
}

/** Pezzi rimasti per oggetto e stazione, dai lotti di trading (luogo dell'acquisto). */
export function richiesteDaLotti(lotti: Lotto[], stazioneDiRiserva: number): { typeId: number; luogo: number; pezzi: number }[] {
  const m = new Map<string, { typeId: number; luogo: number; pezzi: number }>()
  for (const l of lotti)
    if (l.origine === 'trading' && l.quantitaResidua > 0) {
      const luogo = l.stazione ?? stazioneDiRiserva
      const k = `${l.typeId}:${luogo}`
      const r = m.get(k) ?? { typeId: l.typeId, luogo, pezzi: 0 }
      r.pezzi += l.quantitaResidua
      m.set(k, r)
    }
  return [...m.values()]
}

export async function calcolaLiquidazione(
  richieste: { typeId: number; luogo: number; pezzi: number }[],
  tassaVendita: number,
  propri: ReadonlySet<number>,
): Promise<RisultatoLiquidazione> {
  const tipi = [...new Set(richieste.map((r) => r.typeId))]
  const scelti = new Set(tipi.slice(0, MASSIMO_OGGETTI))
  const daFare = richieste.filter((r) => scelti.has(r.typeId))

  // Dove sta la merce: sistema e regione di ogni stazione
  const info = new Map<number, Luogo>()
  const nonCalcolati = new Set<number>()
  await inParallelo([...new Set(daFare.map((r) => r.luogo))], 4, async (id) => {
    try {
      info.set(id, await luogo(id))
    } catch {
      daFare.filter((r) => r.luogo === id).forEach((r) => nonCalcolati.add(r.typeId))
    }
  })

  // Compratori di ogni oggetto nella regione di ogni luogo
  const book: OrdineBook[] = []
  const coppie = [...new Set(daFare.filter((r) => info.has(r.luogo)).map((r) => `${info.get(r.luogo)!.regione}:${r.typeId}`))]
  await inParallelo(coppie, 4, async (k) => {
    const [regione, typeId] = k.split(':').map(Number)
    try {
      // Ogni ordine ricorda la regione da cui viene: liquida() non lo usa per merce di un'altra regione
      const ordini = await esiGetTutte<OrdineBook>(`/markets/${regione}/orders/?order_type=buy&type_id=${typeId}`)
      book.push(...ordini.map((o) => ({ ...o, regione })))
    } catch {
      nonCalcolati.add(typeId)
    }
  })

  // Distanze per i compratori con un raggio in salti, da sistemi diversi
  const distanze = new Map<string, number>()
  const sistemiMiei = new Set([...info.values()].map((x) => x.sistema))
  const lontani = [
    ...new Set(book.filter((o) => o.system_id !== undefined && /^\d+$/.test(o.range ?? '') && !sistemiMiei.has(o.system_id)).map((o) => o.system_id!)),
  ].slice(0, MASSIMO_SISTEMI_LONTANI)
  const coppieSalti = lontani.flatMap((da) => [...sistemiMiei].map((a) => [da, a] as const))
  await inParallelo(coppieSalti, 4, async ([da, a]) => {
    try {
      distanze.set(`${da}:${a}`, await salti(da, a))
    } catch {
      /* distanza non nota: quel compratore non viene contato */
    }
  })

  const valide = (rr: { typeId: number; luogo: number; pezzi: number }[]): Richiesta[] =>
    rr
      .filter((r) => info.has(r.luogo) && !nonCalcolati.has(r.typeId))
      .map((r) => ({ ...r, sistema: info.get(r.luogo)!.sistema, regione: info.get(r.luogo)!.regione }))
  const conto = (rr: { typeId: number; luogo: number; pezzi: number }[]) =>
    liquida(valide(rr), book, tassaVendita, propri, (da, a) => distanze.get(`${da}:${a}`))
  return {
    righe: conto(daFare),
    nonCalcolati: [...nonCalcolati],
    oltreIlLimite: Math.max(0, tipi.length - MASSIMO_OGGETTI),
    ora: new Date(),
    rifai: conto,
  }
}
