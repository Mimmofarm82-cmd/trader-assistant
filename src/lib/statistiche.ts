// Statistiche del personaggio: andamento settimana per settimana, tasse, oggetti migliori
// e peggiori, ordini chiusi e ore in cui vendi. Solo lettura, dai dati che CCP già dà.
import { esiGetTutte, esiPost } from './esi'
import { t } from './lingua'
import { contabilitaDi, marginiVendite } from './contabilita'
import { aggiornaStorico, type Transazione, type VoceRegistro } from './profitti'
import { statistiche as statisticheTraguardi } from './traguardi'

const GIORNO = 86_400_000
const SETTIMANE = 12

// ---------- tipi ----------

export interface Settimana {
  inizio: string // lunedì, AAAA-MM-GG (ora di EVE)
  profitto: number // netto: vendite − costo FIFO dei pezzi coperti − tasse − commissioni
  costi: number // tasse + commissioni pagate
  giorniInAttivo: number
  giorniInPerdita: number
}

export interface Andamento {
  settimane: Settimana[] // dalla più vecchia alla più recente, al massimo 12
  migliore: Settimana | null
  peggiore: Settimana | null
  giorniInAttivo: number
  giorniInPerdita: number
  mediaGiornoAttivo: number // profitto medio nei giorni in attivo
}

export interface Costi {
  tasse: number
  commissioni: number
  incasso: number
  quota: number | null // (tasse + commissioni) / incasso
}

export interface StatOggetto {
  typeId: number
  nome: string
  pezzi: number // venduti
  profitto: number // prima di tasse e commissioni
  perPezzo: number
  margine: number // profitto / costo dei pezzi venduti
}

export interface StatOrdini {
  completati: number
  scaduti: number // finiti il tempo con merce ancora dentro
  annullati: number
  tempoMedianoVendita: number | null // millisecondi, solo ordini di vendita completati
  vendutiMisurati: number // quanti ordini hanno dato il tempo
}

export interface Statistiche {
  andamento: Andamento
  costi: Costi
  migliori: StatOggetto[]
  peggiori: StatOggetto[]
  ordini: StatOrdini | null // null se CCP non risponde
  perOra: number[] // 24 valori: vendite fatte in ogni ora di EVE
  daQuando: string | null
}

// ---------- calcoli (senza rete, si possono provare da soli) ----------

const giorno = (iso: string) => iso.slice(0, 10)

/** Il lunedì della settimana di una data AAAA-MM-GG. */
export function lunedi(d: string): string {
  const t = Date.parse(d + 'T00:00:00Z')
  const g = (new Date(t).getUTCDay() + 6) % 7 // lunedì = 0
  return new Date(t - g * GIORNO).toISOString().slice(0, 10)
}

export function andamento(transazioni: Transazione[], registro: VoceRegistro[]): Andamento {
  const giorni = statisticheTraguardi(transazioni, registro, 0).giorni
  const perSettimana = new Map<string, Settimana>()
  const s = (d: string) => {
    const k = lunedi(d)
    let x = perSettimana.get(k)
    if (!x) perSettimana.set(k, (x = { inizio: k, profitto: 0, costi: 0, giorniInAttivo: 0, giorniInPerdita: 0 }))
    return x
  }
  for (const g of giorni) {
    const x = s(g.data)
    x.profitto += g.profitto
    if (g.profitto > 0) x.giorniInAttivo++
    else if (g.profitto < 0) x.giorniInPerdita++
  }
  for (const v of registro) {
    if (v.ref_type === 'transaction_tax' || v.ref_type === 'brokers_fee') s(giorno(v.date)).costi -= v.amount ?? 0
  }

  // Le ultime 12 settimane, comprese quelle senza movimenti (a zero)
  const settimane: Settimana[] = []
  const oggi = lunedi(new Date().toISOString().slice(0, 10))
  const primo = [...perSettimana.keys()].sort()[0]
  for (let i = SETTIMANE - 1; i >= 0; i--) {
    const k = new Date(Date.parse(oggi + 'T00:00:00Z') - i * 7 * GIORNO).toISOString().slice(0, 10)
    if (primo && k < primo) continue // prima dello storico: non le mostriamo
    settimane.push(perSettimana.get(k) ?? { inizio: k, profitto: 0, costi: 0, giorniInAttivo: 0, giorniInPerdita: 0 })
  }
  const conMovimenti = settimane.filter((x) => x.giorniInAttivo + x.giorniInPerdita > 0)
  const attivi = giorni.filter((g) => g.profitto > 0)
  return {
    settimane,
    migliore: conMovimenti.reduce<Settimana | null>((m, x) => (!m || x.profitto > m.profitto ? x : m), null),
    peggiore: conMovimenti.reduce<Settimana | null>((m, x) => (!m || x.profitto < m.profitto ? x : m), null),
    giorniInAttivo: attivi.length,
    giorniInPerdita: giorni.filter((g) => g.profitto < 0).length,
    mediaGiornoAttivo: attivi.length ? attivi.reduce((a, g) => a + g.profitto, 0) / attivi.length : 0,
  }
}

export function costi(transazioni: Transazione[], registro: VoceRegistro[]): Costi {
  const somma = (tipo: string) => -registro.filter((v) => v.ref_type === tipo).reduce((a, v) => a + (v.amount ?? 0), 0)
  const tasse = somma('transaction_tax')
  const commissioni = somma('brokers_fee')
  const incasso = transazioni.filter((x) => !x.is_buy).reduce((a, x) => a + x.quantity * x.unit_price, 0)
  return { tasse, commissioni, incasso, quota: incasso > 0 ? (tasse + commissioni) / incasso : null }
}

export function oggetti(transazioni: Transazione[]): StatOggetto[] {
  // Solo i pezzi con un acquisto documentato prima della vendita, al loro costo FIFO
  const m = new Map<number, StatOggetto & { spesa: number }>()
  for (const v of marginiVendite(contabilitaDi(transazioni)).values()) {
    if (v.coperti === 0) continue
    const o = m.get(v.typeId) ?? { typeId: v.typeId, nome: '', pezzi: 0, profitto: 0, perPezzo: 0, margine: 0, spesa: 0 }
    o.pezzi += v.coperti
    o.profitto += v.incassoCoperto - v.costo
    o.spesa += v.costo
    m.set(v.typeId, o)
  }
  return [...m.values()].map(({ spesa, ...o }) => ({ ...o, perPezzo: o.profitto / o.pezzi, margine: spesa > 0 ? o.profitto / spesa : 0 }))
}

export interface OrdineStorico {
  order_id: number
  type_id: number
  is_buy_order?: boolean
  issued: string
  duration: number // giorni
  price: number
  volume_total: number
  volume_remain: number
  state: 'cancelled' | 'expired'
}

/**
 * CCP non dice quando un ordine si è chiuso: per gli ordini di vendita completati sommiamo
 * le tue vendite dello stesso oggetto, allo stesso prezzo, da quando l'hai messo, finché
 * arrivano ai pezzi dell'ordine. Quella vendita è la chiusura.
 */
export function ordini(storico: OrdineStorico[], transazioni: Transazione[]): StatOrdini {
  const vendite = transazioni.filter((x) => !x.is_buy).sort((a, b) => a.date.localeCompare(b.date))
  const tempi: number[] = []
  let completati = 0
  let scaduti = 0
  let annullati = 0
  for (const o of storico) {
    if (o.state === 'cancelled') {
      annullati++
      continue
    }
    if (o.volume_remain > 0) {
      scaduti++
      continue
    }
    completati++
    if (o.is_buy_order) continue
    const da = Date.parse(o.issued)
    const a = da + o.duration * GIORNO
    let pezzi = 0
    for (const v of vendite) {
      const q = Date.parse(v.date)
      if (q > a) break
      if (v.type_id !== o.type_id || v.unit_price !== o.price || q < da) continue
      pezzi += v.quantity
      if (pezzi >= o.volume_total) {
        tempi.push(q - da)
        break
      }
    }
  }
  tempi.sort((x, y) => x - y)
  const mediana = tempi.length
    ? tempi.length % 2
      ? tempi[(tempi.length - 1) / 2]
      : (tempi[tempi.length / 2 - 1] + tempi[tempi.length / 2]) / 2
    : null
  return { completati, scaduti, annullati, tempoMedianoVendita: mediana, vendutiMisurati: tempi.length }
}

export function perOra(transazioni: Transazione[]): number[] {
  const ore = Array<number>(24).fill(0)
  for (const x of transazioni) if (!x.is_buy) ore[new Date(x.date).getUTCHours()]++
  return ore
}

// ---------- tutto insieme ----------

export async function caricaStatistiche(characterId: number): Promise<Statistiche> {
  const [{ transazioni, registro }, storico] = await Promise.all([
    aggiornaStorico(characterId),
    // Lo storico degli ordini serve a una sola sezione: se CCP non risponde, il resto si vede lo stesso.
    esiGetTutte<OrdineStorico>(`/characters/${characterId}/orders/history`, true).catch(() => null),
  ])

  const tutti = oggetti(transazioni)
  const migliori = tutti.filter((o) => o.profitto > 0).sort((a, b) => b.profitto - a.profitto).slice(0, 5)
  const peggiori = tutti.filter((o) => o.profitto < 0).sort((a, b) => a.profitto - b.profitto).slice(0, 5)
  const ids = [...new Set([...migliori, ...peggiori].map((o) => o.typeId))]
  if (ids.length) {
    const nomi = new Map((await esiPost<{ id: number; name: string }[]>('/universe/names', ids)).map((n) => [n.id, n.name]))
    for (const o of [...migliori, ...peggiori]) o.nome = nomi.get(o.typeId) ?? t('Oggetto {id}', { id: o.typeId })
  }

  return {
    andamento: andamento(transazioni, registro),
    costi: costi(transazioni, registro),
    migliori,
    peggiori,
    ordini: storico ? ordini(storico, transazioni) : null,
    perOra: perOra(transazioni),
    daQuando: transazioni.length ? transazioni[transazioni.length - 1].date : null,
  }
}
