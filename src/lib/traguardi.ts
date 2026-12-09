// Obiettivi, traguardi (achievement) e record. Tutto calcolato dai dati veri del
// personaggio (transazioni, registro, ordini) e salvato solo in questo browser.
import { caricaMieiBlueprint } from './blueprint'
import { esiGet, esiPost } from './esi'
import { t } from './lingua'
import { leggiPrevisioni } from './previsioni'
import { contabilitaDi, marginiVendite } from './contabilita'
import { aggiornaStorico, type Transazione, type VoceRegistro } from './profitti'

const CHIAVE_P = 'ta.patrimonio' // fotografie del patrimonio nel tempo
const CHIAVE_S = 'ta.traguardi' // traguardi sbloccati, con la data
const CHIAVE_U = 'ta.usi' // quante ricerche hai fatto in Trasporto e Industria
const UN_ORA = 3_600_000

// ---------- patrimonio ----------

interface OrdineMio {
  is_buy_order?: boolean
  escrow?: number
  price: number
  volume_remain: number
}

export interface Patrimonio {
  totale: number
  portafoglio: number
  inAcquisto: number // ISK bloccati negli ordini d'acquisto (escrow)
  inVendita: number // merce in vendita, ai tuoi prezzi
}

export interface Foto {
  t: number
  isk: number
}

function leggiJson<T>(chiave: string, vuoto: T): T {
  try {
    return JSON.parse(localStorage.getItem(chiave) ?? '') ?? vuoto
  } catch {
    return vuoto
  }
}

function scrivi(chiave: string, valore: unknown) {
  try {
    localStorage.setItem(chiave, JSON.stringify(valore))
  } catch {
    /* memoria piena o non disponibile */
  }
}

export async function calcolaPatrimonio(characterId: number): Promise<Patrimonio> {
  const [portafoglio, ordini] = await Promise.all([
    esiGet<number>(`/characters/${characterId}/wallet`, true),
    esiGet<OrdineMio[]>(`/characters/${characterId}/orders`, true),
  ])
  let inAcquisto = 0
  let inVendita = 0
  for (const o of ordini) {
    if (o.is_buy_order) inAcquisto += o.escrow ?? 0
    else inVendita += o.price * o.volume_remain
  }
  const p = { portafoglio, inAcquisto, inVendita, totale: portafoglio + inAcquisto + inVendita }

  // Una fotografia all'ora al massimo, per il record del patrimonio.
  const foto = leggiJson<Foto[]>(CHIAVE_P, [])
  if (!foto.length || Date.now() - foto[foto.length - 1].t > UN_ORA) {
    foto.push({ t: Date.now(), isk: p.totale })
    scrivi(CHIAVE_P, foto.slice(-3000))
  }
  return p
}

/** Le fotografie del patrimonio salvate (al massimo una all'ora). */
export const fotoPatrimonio = () => leggiJson<Foto[]>(CHIAVE_P, [])

// ---------- statistiche ----------

export interface Giorno {
  data: string // AAAA-MM-GG, ora di EVE (UTC)
  profitto: number
  vendite: number
}

export interface Statistiche {
  acquisti: number
  vendite: number
  profittoTotale: number
  giorni: Giorno[] // dal più vecchio al più recente
  migliorGiorno: Giorno | null
  venditeMaxGiorno: number
  serieMax: number // giorni di fila in attivo
  serieAttuale: number
  oggettiInAttivo: number
  migliorOggetto: { typeId: number; nome: string; profitto: number } | null
  patrimonioMax: number
  previsioni: number
  saldoNelTempo: { data: string; isk: number }[] // portafoglio a fine giornata
  mediaUltimi7: number // profitto medio al giorno nell'ultima settimana
  usi: Usi
  blueprint: number // blueprint diversi che possiedi (0 se il permesso manca)
}

// ---------- uso di Trasporto e Industria ----------

export type Usi = Record<'trasporto' | 'industria', number>

export const leggiUsi = (): Usi => ({ trasporto: 0, industria: 0, ...leggiJson<Partial<Usi>>(CHIAVE_U, {}) })

/** Conta una ricerca riuscita in Trasporto o Industria, per i traguardi. */
export function registraUso(cosa: keyof Usi) {
  const u = leggiUsi()
  u[cosa]++
  scrivi(CHIAVE_U, u)
}

const giorno = (iso: string) => iso.slice(0, 10)
const giornoPrima = (d: string) => new Date(Date.parse(d + 'T00:00:00Z') - 86_400_000).toISOString().slice(0, 10)

export function statistiche(transazioni: Transazione[], registro: VoceRegistro[], patrimonioOra: number): Statistiche {
  const margini = marginiVendite(contabilitaDi(transazioni)) // costo FIFO: pezzi comprati prima della vendita
  const perGiorno = new Map<string, Giorno>()
  const perOggetto = new Map<number, number>()
  const g = (d: string) => {
    let x = perGiorno.get(d)
    if (!x) perGiorno.set(d, (x = { data: d, profitto: 0, vendite: 0 }))
    return x
  }

  for (const t of transazioni) {
    if (t.is_buy) continue
    const giornata = g(giorno(t.date))
    giornata.vendite++
    const m = margini.get(t.transaction_id)
    if (!m || m.coperti === 0) continue
    const guadagno = m.incassoCoperto - m.costo
    giornata.profitto += guadagno
    perOggetto.set(t.type_id, (perOggetto.get(t.type_id) ?? 0) + guadagno)
  }
  // Tasse e commissioni (importi negativi nel registro) tolte dal giorno in cui le paghi
  for (const v of registro) {
    if (v.ref_type === 'transaction_tax' || v.ref_type === 'brokers_fee') g(giorno(v.date)).profitto += v.amount ?? 0
  }

  const giorni = [...perGiorno.values()].sort((a, b) => a.data.localeCompare(b.data))

  // Giorni di fila con profitto positivo
  let serieMax = 0
  let serie = 0
  let precedente = ''
  for (const x of giorni) {
    if (x.profitto > 0) {
      serie = precedente && giornoPrima(x.data) === precedente ? serie + 1 : 1
      serieMax = Math.max(serieMax, serie)
    } else serie = 0
    precedente = x.profitto > 0 ? x.data : ''
  }
  const oggi = new Date().toISOString().slice(0, 10)
  const ultimo = giorni[giorni.length - 1]
  const serieAttuale =
    ultimo && ultimo.profitto > 0 && (ultimo.data === oggi || ultimo.data === giornoPrima(oggi)) ? serie : 0

  let migliorOggetto: Statistiche['migliorOggetto'] = null
  perOggetto.forEach((profitto, typeId) => {
    if (profitto > 0 && (!migliorOggetto || profitto > migliorOggetto.profitto)) migliorOggetto = { typeId, nome: '', profitto }
  })

  // Saldo del portafoglio a fine giornata, dal registro (CCP dà il saldo dopo ogni voce)
  const saldi = new Map<string, { t: string; isk: number }>()
  for (const v of registro) {
    if (v.balance === undefined) continue
    const d = giorno(v.date)
    const s = saldi.get(d)
    if (!s || v.date > s.t) saldi.set(d, { t: v.date, isk: v.balance })
  }
  const saldoNelTempo = [...saldi.entries()]
    .map(([data, s]) => ({ data, isk: s.isk }))
    .sort((a, b) => a.data.localeCompare(b.data))

  const settimanaFa = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10)
  const mediaUltimi7 = giorni.filter((x) => x.data > settimanaFa).reduce((s, x) => s + x.profitto, 0) / 7

  const foto = leggiJson<Foto[]>(CHIAVE_P, [])

  return {
    acquisti: transazioni.filter((t) => t.is_buy).length,
    vendite: transazioni.filter((t) => !t.is_buy).length,
    profittoTotale: giorni.reduce((s, x) => s + x.profitto, 0),
    giorni,
    migliorGiorno: giorni.reduce<Giorno | null>((m, x) => (x.profitto > (m?.profitto ?? 0) ? x : m), null),
    venditeMaxGiorno: Math.max(0, ...giorni.map((x) => x.vendite)),
    serieMax,
    serieAttuale,
    oggettiInAttivo: [...perOggetto.values()].filter((p) => p > 0).length,
    migliorOggetto,
    patrimonioMax: Math.max(patrimonioOra, ...foto.map((f) => f.isk)),
    previsioni: leggiPrevisioni().length,
    saldoNelTempo,
    mediaUltimi7,
    usi: leggiUsi(),
    blueprint: 0,
  }
}

// ---------- traguardi ----------

export type Gruppo = 'primi' | 'guadagno' | 'giornate' | 'costanza' | 'patrimonio' | 'industria'

/** I gruppi, nell'ordine in cui compaiono nella pagina. */
export const GRUPPI: { id: Gruppo; nome: string }[] = [
  { id: 'primi', nome: t('Primi passi') },
  { id: 'guadagno', nome: t('Guadagno') },
  { id: 'giornate', nome: t('Giornate') },
  { id: 'costanza', nome: t('Costanza') },
  { id: 'patrimonio', nome: t('Patrimonio') },
  { id: 'industria', nome: t('Trasporto e industria') },
]

export interface Traguardo {
  id: string
  gruppo: Gruppo
  icona: string
  nome: string
  descrizione: string
  /** Valore attuale e valore da raggiungere, per la barra di avanzamento. */
  misura: (s: Statistiche, extra: { obiettivoRaggiunto: boolean }) => [number, number]
}

const M = 1_000_000
export const TRAGUARDI: Traguardo[] = [
  { id: 'primo-acquisto', gruppo: 'primi', icona: '🛒', nome: t('Primo acquisto'), descrizione: t('Compra qualcosa con un ordine.'), misura: (s) => [s.acquisti, 1] },
  { id: 'prima-vendita', gruppo: 'primi', icona: '💰', nome: t('Prima vendita'), descrizione: t('Vendi qualcosa con un ordine.'), misura: (s) => [s.vendite, 1] },
  { id: 'primo-profitto', gruppo: 'primi', icona: '📈', nome: t('Primo guadagno'), descrizione: t('Chiudi un oggetto in attivo.'), misura: (s) => [s.oggettiInAttivo, 1] },
  { id: 'cinque-oggetti', gruppo: 'primi', icona: '🧺', nome: t('Portafoglio vario'), descrizione: t('5 oggetti diversi in attivo.'), misura: (s) => [s.oggettiInAttivo, 5] },
  { id: 'primo-milione', gruppo: 'guadagno', icona: '🥉', nome: t('Primo milione'), descrizione: t('1 milione di profitto netto in totale.'), misura: (s) => [s.profittoTotale, M] },
  { id: 'dieci-milioni', gruppo: 'guadagno', icona: '🥈', nome: t('Dieci milioni'), descrizione: t('10 milioni di profitto netto in totale.'), misura: (s) => [s.profittoTotale, 10 * M] },
  { id: 'cento-milioni', gruppo: 'guadagno', icona: '🥇', nome: t('Cento milioni'), descrizione: t('100 milioni di profitto netto in totale.'), misura: (s) => [s.profittoTotale, 100 * M] },
  { id: 'miliardo', gruppo: 'guadagno', icona: '👑', nome: t('Il primo miliardo'), descrizione: t('1 miliardo di profitto netto in totale.'), misura: (s) => [s.profittoTotale, 1000 * M] },
  { id: 'giornata-1m', gruppo: 'giornate', icona: '☀️', nome: t('Bella giornata'), descrizione: t('1 milione di profitto in un solo giorno.'), misura: (s) => [s.migliorGiorno?.profitto ?? 0, M] },
  { id: 'giornata-10m', gruppo: 'giornate', icona: '🌟', nome: t("Giornata d'oro"), descrizione: t('10 milioni di profitto in un solo giorno.'), misura: (s) => [s.migliorGiorno?.profitto ?? 0, 10 * M] },
  { id: 'dieci-vendite', gruppo: 'giornate', icona: '⚡', nome: t('Mercante instancabile'), descrizione: t('10 vendite in un solo giorno.'), misura: (s) => [s.venditeMaxGiorno, 10] },
  { id: 'tre-di-fila', gruppo: 'costanza', icona: '🔥', nome: t('Tre di fila'), descrizione: t('3 giorni di fila in attivo.'), misura: (s) => [s.serieMax, 3] },
  { id: 'settimana', gruppo: 'costanza', icona: '🏆', nome: t('Settimana perfetta'), descrizione: t('7 giorni di fila in attivo.'), misura: (s) => [s.serieMax, 7] },
  { id: 'patrimonio-100m', gruppo: 'patrimonio', icona: '🏦', nome: t('Cento milioni in cassa'), descrizione: t('Patrimonio di 100 milioni.'), misura: (s) => [s.patrimonioMax, 100 * M] },
  { id: 'patrimonio-1b', gruppo: 'patrimonio', icona: '💎', nome: t('Miliardario'), descrizione: t('Patrimonio di 1 miliardo.'), misura: (s) => [s.patrimonioMax, 1000 * M] },
  { id: 'bussola', gruppo: 'primi', icona: '🧭', nome: t('Segui la bussola'), descrizione: t('Copia 10 occasioni (previsioni salvate).'), misura: (s) => [s.previsioni, 10] },
  { id: 'obiettivo', gruppo: 'patrimonio', icona: '🎯', nome: t('Obiettivo centrato'), descrizione: t("Raggiungi l'obiettivo che ti sei dato."), misura: (_s, e) => [e.obiettivoRaggiunto ? 1 : 0, 1] },
  { id: 'primo-carico', gruppo: 'industria', icona: '🚚', nome: t('Primo carico'), descrizione: t('Cerca cosa trasportare nella scheda «Tra due hub».'), misura: (s) => [s.usi.trasporto, 1] },
  { id: 'dieci-carichi', gruppo: 'industria', icona: '🛣️', nome: t('Corriere esperto'), descrizione: t('10 ricerche nella scheda «Tra due hub».'), misura: (s) => [s.usi.trasporto, 10] },
  { id: 'prima-officina', gruppo: 'industria', icona: '🏭', nome: t('Capo officina'), descrizione: t('Cerca cosa costruire, o fai un calcolo, nella scheda Industria.'), misura: (s) => [s.usi.industria, 1] },
  { id: 'blueprint-5', gruppo: 'industria', icona: '📘', nome: t('Biblioteca tecnica'), descrizione: t('Possiedi 5 blueprint diversi.'), misura: (s) => [s.blueprint, 5] },
]

export type Sbloccati = Record<string, string> // id → data ISO

export const leggiSbloccati = () => leggiJson<Sbloccati>(CHIAVE_S, {})

/** Controlla i traguardi, salva quelli nuovi e li restituisce. */
export function controllaTraguardi(s: Statistiche, extra: { obiettivoRaggiunto: boolean }): { sbloccati: Sbloccati; nuovi: Traguardo[] } {
  const sbloccati = leggiSbloccati()
  const nuovi: Traguardo[] = []
  for (const t of TRAGUARDI) {
    if (sbloccati[t.id]) continue
    const [attuale, obiettivo] = t.misura(s, extra)
    if (attuale >= obiettivo) {
      sbloccati[t.id] = new Date().toISOString()
      nuovi.push(t)
    }
  }
  if (nuovi.length) scrivi(CHIAVE_S, sbloccati)
  return { sbloccati, nuovi }
}

// ---------- tutto insieme ----------

export interface Quadro {
  patrimonio: Patrimonio
  statistiche: Statistiche
  sbloccati: Sbloccati
  nuovi: Traguardo[]
}

export async function caricaQuadro(characterId: number, traguardoIsk: number | null): Promise<Quadro> {
  const [patrimonio, { transazioni, registro }] = await Promise.all([
    calcolaPatrimonio(characterId),
    aggiornaStorico(characterId),
  ])
  const s = statistiche(transazioni, registro, patrimonio.totale)
  // I blueprint servono a un solo traguardo: se il permesso manca o CCP non risponde, contano zero.
  s.blueprint = (await caricaMieiBlueprint(characterId)?.catch(() => null))?.size ?? 0
  if (s.migliorOggetto) {
    const [n] = await esiPost<{ name: string }[]>('/universe/names', [s.migliorOggetto.typeId])
    s.migliorOggetto.nome = n?.name ?? t('Oggetto {id}', { id: s.migliorOggetto.typeId })
  }
  const obiettivoRaggiunto = traguardoIsk !== null && patrimonio.totale >= traguardoIsk
  return { patrimonio, statistiche: s, ...controllaTraguardi(s, { obiettivoRaggiunto }) }
}

/** Un obiettivo «tondo» da proporre: il doppio del patrimonio, arrotondato. */
export function obiettivoProposto(patrimonio: number): number {
  const doppio = Math.max(patrimonio * 2, 10 * M)
  const passo = 10 ** Math.floor(Math.log10(doppio))
  return Math.ceil(doppio / passo) * passo
}
