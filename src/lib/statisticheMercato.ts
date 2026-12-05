// Statistiche del mercato di un hub: gli oggetti che si vendono di più, per pezzi e per ISK.
//
// Fonti: ESI (elenco oggetti, storico vendite della regione, nomi, gruppi) e Fuzzwork Market
// (riassunto degli ordini in stazione, servizio gratuito della community) per scegliere i candidati.
import { STATISTICHE_MERCATO, type Hub } from '../config'
import { esiGet, esiGetTutte, esiPost } from './esi'
import { t } from './lingua'
import { inParallelo } from './mercato'
import { infoOggetto, percorsoGruppo, prodottoNormale } from './occasioni'

export interface GiornoVendite {
  data: string
  volume: number // pezzi venduti nella regione quel giorno
  media: number // prezzo medio
}

export interface StatOggetto {
  typeId: number
  nome: string
  categoria: string // ramo principale del mercato, es. «Ammunition & Charges»
  pezziAlGiorno: number // media 30 giorni
  iskAlGiorno: number // pezzi × prezzo medio, media 30 giorni
  prezzoMedio: number // ultimi 7 giorni
  andamento: number // pezzi al giorno degli ultimi 7 rispetto ai 23 prima (0,1 = +10%)
  migliorAcquisto: number | null // in stazione adesso (Fuzzwork)
  migliorVendita: number | null
  storia: GiornoVendite[] // ultimi 30 giorni
}

interface LatoFuzzwork {
  max: string
  min: string
  orderCount: string
}
type RispostaFuzzwork = Record<string, { buy: LatoFuzzwork; sell: LatoFuzzwork }>

const cache = new Map<number, { quando: number; dati: StatOggetto[] }>()

export async function caricaStatistiche(
  hub: Hub,
  avanza: (testo: string) => void,
  forza = false,
): Promise<StatOggetto[]> {
  const c = cache.get(hub.stazione)
  if (!forza && c && Date.now() - c.quando < STATISTICHE_MERCATO.validitaMinuti * 60_000) return c.dati

  // 1. Gli oggetti con ordini nella regione
  avanza('1/4 · ' + t('Elenco degli oggetti in vendita a {hub}…', { hub: hub.nome }))
  const tipi = await esiGetTutte<number>(`/markets/${hub.regione}/types`)

  // 2. Riassunto degli ordini in stazione, per scegliere i candidati
  const blocchi: number[][] = []
  for (let i = 0; i < tipi.length; i += 1000) blocchi.push(tipi.slice(i, i + 1000))
  const riassunto: RispostaFuzzwork = {}
  let fatti = 0
  await inParallelo(blocchi, 3, async (b) => {
    const r = await fetch(`https://market.fuzzwork.co.uk/aggregates/?station=${hub.stazione}&types=${b.join(',')}`)
    if (!r.ok) throw new Error(t('Il servizio prezzi (Fuzzwork) ha risposto {stato}', { stato: r.status }))
    Object.assign(riassunto, await r.json())
    fatti++
    avanza('2/4 · ' + t('Ordini a {hub}: {fatti}/{totale} blocchi', { hub: hub.nome, fatti, totale: blocchi.length }))
  })

  const voci = Object.entries(riassunto)
    .map(([id, p]) => ({
      typeId: Number(id),
      ordini: Number(p.buy.orderCount) + Number(p.sell.orderCount),
      acquisto: Number(p.buy.max) || null,
      vendita: Number(p.sell.min) || null,
    }))
    .filter((v) => v.ordini > 0 && v.vendita !== null && Number(riassunto[v.typeId].sell.orderCount) > 0)
  const perOrdini = [...voci].sort((a, b) => b.ordini - a.ordini).slice(0, STATISTICHE_MERCATO.candidatiPerOrdini)
  const presi = new Set(perOrdini.map((v) => v.typeId))
  const perValore = voci
    .filter((v) => !presi.has(v.typeId))
    .sort((a, b) => b.ordini * (b.vendita ?? 0) - a.ordini * (a.vendita ?? 0))
    .slice(0, STATISTICHE_MERCATO.candidatiPerValore)
  const candidati = [...perOrdini, ...perValore]

  // 3. Storico vendite degli ultimi 30 giorni e categoria di ogni candidato
  const giorno = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)
  const risultati: StatOggetto[] = []
  let controllati = 0
  await inParallelo(candidati, 6, async (v) => {
    try {
      if (!(await prodottoNormale(v.typeId))) return
      const storia = await esiGet<{ date: string; volume: number; average: number }[]>(
        `/markets/${hub.regione}/history?type_id=${v.typeId}`,
      )
      const ultimi30 = storia
        .filter((g) => g.date >= giorno(30))
        .map((g) => ({ data: g.date, volume: g.volume, media: g.average }))
      if (ultimi30.length < 5) return
      const ultimi7 = ultimi30.filter((g) => g.data >= giorno(7))
      const prima = ultimi30.filter((g) => g.data < giorno(7))
      const pezzi7 = ultimi7.reduce((s, g) => s + g.volume, 0) / 7
      const pezziPrima = prima.reduce((s, g) => s + g.volume, 0) / 23
      const pezzi7Peso = ultimi7.reduce((s, g) => s + g.volume, 0)
      const info = await infoOggetto(v.typeId)
      const percorso = info.market_group_id ? await percorsoGruppo(info.market_group_id) : []
      risultati.push({
        typeId: v.typeId,
        nome: '',
        categoria: percorso[0] ?? t('Altro'),
        pezziAlGiorno: ultimi30.reduce((s, g) => s + g.volume, 0) / 30,
        iskAlGiorno: ultimi30.reduce((s, g) => s + g.volume * g.media, 0) / 30,
        prezzoMedio: pezzi7Peso
          ? ultimi7.reduce((s, g) => s + g.volume * g.media, 0) / pezzi7Peso
          : ultimi30[ultimi30.length - 1].media,
        andamento: pezziPrima > 0 ? pezzi7 / pezziPrima - 1 : 0,
        migliorAcquisto: v.acquisto,
        migliorVendita: v.vendita,
        storia: ultimi30,
      })
    } catch {
      /* oggetto senza storico: lo salto */
    } finally {
      controllati++
      if (controllati % 10 === 0)
        avanza('3/4 · ' + t('Vendite reali: {fatti}/{totale} oggetti controllati', { fatti: controllati, totale: candidati.length }))
    }
  })

  // 4. Nomi
  avanza('4/4 · ' + t('Nomi degli oggetti…'))
  for (let i = 0; i < risultati.length; i += 900) {
    const nomi = await esiPost<{ id: number; name: string }[]>(
      '/universe/names',
      risultati.slice(i, i + 900).map((r) => r.typeId),
    )
    const mappa = new Map(nomi.map((n) => [n.id, n.name]))
    risultati.slice(i, i + 900).forEach((r) => (r.nome = mappa.get(r.typeId) ?? String(r.typeId)))
  }

  cache.set(hub.stazione, { quando: Date.now(), dati: risultati })
  return risultati
}
