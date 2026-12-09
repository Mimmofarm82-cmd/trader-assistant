// Contabilità per lotto, verificabile. Metodo dichiarato: FIFO per oggetto (in tutte le stazioni):
// ogni vendita consuma i pezzi comprati per primi. Non si cambia in silenzio sui dati storici.
//
// Regole:
// - i prezzi e le quantità arrivano SOLO dalle transazioni; dal registro del portafoglio prendiamo
//   solo tasse e commissioni, così niente viene contato due volte;
// - i conti sono fatti in centesimi interi: costo e tasse ripartiti sulle vendite parziali
//   sommano sempre esattamente al totale;
// - una tassa si assegna a una vendita solo se il registro lo dice (context_id) oppure, come
//   «stimata», se nello stesso secondo c'è una sola vendita; altrimenti resta «non assegnata»;
// - le commissioni del broker non dicono a quale ordine appartengono: restano non assegnate;
// - una vendita senza tassa trovata NON ha tassa zero: la tassa è «non assegnata» (c'è nel registro ma
//   non si sa di quale vendita), «mancante» (il registro di quel momento è stato letto e non c'è) o
//   «non disponibile» (il registro di quel momento non è stato letto per intero). Il suo risultato
//   e l'utile totale sono INCOMPLETI, non presentati come netti;
// - un pezzo venduto senza acquisto salvato NON ha costo zero: va in un lotto di origine
//   dichiarata dal giocatore (estratto, prodotto, dono) o «sconosciuta», senza utile di trading.
// Funzioni pure: niente localStorage né rete, così si possono provare con node --test.

import { coperta, type Intervallo } from './letturaStorico.ts'

export type OrigineLotto = 'trading' | 'estratto' | 'prodotto' | 'dono' | 'sconosciuto'
export type StatoTassa = 'confermata' | 'stimata' | 'non-assegnata' | 'mancante' | 'non-disponibile'
export type OrigineDichiarata = Exclude<OrigineLotto, 'trading'>

export interface TransazioneLotto {
  transaction_id: number
  date: string
  type_id: number
  quantity: number
  unit_price: number
  is_buy: boolean
  location_id?: number
}

export interface VoceRegistroLotto {
  id: number
  date: string
  ref_type: string
  amount?: number
  context_id?: number
  context_id_type?: string
}

export interface VenditaLotto {
  transazione: number
  data: string
  quantita: number
  prezzo: number
  incasso: number // ISK
  costo: number | null // costo attribuito a questi pezzi (null se l'origine non ha costo noto)
  tassa: number // tassa di vendita assegnata a questi pezzi
  tassaStimata: boolean // assegnata per coincidenza di orario, non dal registro
  statoTassa: StatoTassa
  risultato: number | null // incasso − costo − tassa (null se il costo non è noto)
}

export interface Lotto {
  id: string // A<transazione d'acquisto> oppure V<transazione di vendita> per i lotti senza acquisto
  typeId: number
  origine: OrigineLotto
  data: string
  stazione?: number
  transazioneAcquisto?: number
  quantitaIniziale: number
  quantitaResidua: number
  prezzoAcquisto: number | null
  costo: number | null // costo d'acquisto dell'intero lotto
  costoResiduo: number | null // costo dei pezzi non ancora venduti (capitale impegnato)
  vendite: VenditaLotto[]
  incasso: number
  tasse: number
  risultato: number | null // somma dei risultati delle vendite: utile realizzato del lotto
  incompleto: boolean // almeno una vendita senza la sua tassa: il risultato non è netto
}

export interface Contabilita {
  metodo: 'FIFO'
  lotti: Lotto[]
  utileRealizzato: number // lotti di trading: incassi − costi attribuiti − tasse assegnate
  ricavoSenzaCosto: Record<OrigineDichiarata, number> // incasso − tasse dei pezzi senza acquisto
  capitaleImpegnato: number // costo dei pezzi comprati e non ancora venduti
  pezziResidui: number
  commissioniNonAssegnate: number // brokers_fee: non si sa di quale ordine sono
  tasseNonAssegnate: number
  tasseStimate: number
  venditeSenzaTassa: number // vendite di trading la cui tassa non è stata trovata
  utileCompleto: boolean // false: l'utile realizzato non comprende tutte le tasse
  venditeTassaNonTrovata: number // tassa né assegnata né fra quelle non assegnate: manca anche dal totale
  transazioniDoppie: number // già viste: scartate
  // Voci del registro non attribuibili a una vendita (commissioni del broker e tasse senza riferimento):
  // restano in questo conto esplicito, con la loro data, e non vengono assegnate a caso a un ordine
  speseNonAssegnate: SpesaNonAssegnata[]
}

export interface SpesaNonAssegnata {
  id: number // voce del registro
  data: string
  tipo: 'tassa' | 'commissione'
  importo: number // ISK pagati (positivo)
}

const cent = (isk: number) => Math.round(isk * 100)
const isk = (c: number) => c / 100

/** Divide un totale in centesimi in parti proporzionali ai pesi: la somma resta esatta. */
export function ripartisci(totaleCent: number, pesi: number[]): number[] {
  const somma = pesi.reduce((s, p) => s + p, 0)
  if (somma <= 0) return pesi.map(() => 0)
  const parti: number[] = []
  let cumulato = 0
  let assegnato = 0
  for (const p of pesi) {
    cumulato += p
    const fin = Math.round((totaleCent * cumulato) / somma)
    parti.push(fin - assegnato)
    assegnato = fin
  }
  return parti
}

interface LottoInterno {
  lotto: Lotto
  costoCent: number | null
  vendutoPrima: number // pezzi già venduti, per attribuire il costo in modo cumulativo
  costoAttribuitoCent: number
  vendite: { v: VenditaLotto; incassoCent: number; costoCent: number | null; tassaCent: number }[]
}

export function costruisciLotti(
  transazioni: TransazioneLotto[],
  registro: VoceRegistroLotto[],
  origini: Record<number, OrigineDichiarata> = {},
  coperturaRegistro?: Intervallo[], // periodi in cui il registro è stato letto per intero
): Contabilita {
  // 1. Niente doppioni: la stessa transazione importata due volte conta una volta sola
  const uniche = new Map<number, TransazioneLotto>()
  let doppie = 0
  for (const x of transazioni) {
    if (uniche.has(x.transaction_id)) doppie++
    else if (x.quantity > 0 && Number.isFinite(x.unit_price)) uniche.set(x.transaction_id, x)
  }
  const ordinate = [...uniche.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.transaction_id - b.transaction_id,
  )

  // 2. Tasse di vendita: prima per riferimento esplicito, poi (stimate) per orario unico
  const vociUniche = new Map<number, VoceRegistroLotto>()
  registro.forEach((v) => vociUniche.set(v.id, v))
  const voci = [...vociUniche.values()]
  const venditePerOrario = new Map<string, number[]>()
  for (const x of ordinate) {
    if (x.is_buy) continue
    const k = x.date.slice(0, 19)
    venditePerOrario.set(k, [...(venditePerOrario.get(k) ?? []), x.transaction_id])
  }
  const tassaDi = new Map<number, { cent: number; stimata: boolean }>()
  const secondiNonAssegnati = new Set<string>() // tasse trovate ma non attribuibili a una sola vendita
  let tasseNonAssegnateCent = 0
  let commissioniCent = 0
  const speseNonAssegnate: SpesaNonAssegnata[] = []
  for (const v of voci) {
    const importo = -cent(v.amount ?? 0) // le uscite nel registro sono negative
    if (v.ref_type === 'brokers_fee') {
      commissioniCent += importo
      speseNonAssegnate.push({ id: v.id, data: v.date, tipo: 'commissione', importo: isk(importo) })
      continue
    }
    if (v.ref_type !== 'transaction_tax') continue
    let vendita: number | undefined
    let stimata = false
    if (v.context_id_type === 'market_transaction_id' && v.context_id !== undefined && uniche.has(v.context_id)) {
      vendita = v.context_id
    } else {
      const stesse = venditePerOrario.get(v.date.slice(0, 19)) ?? []
      if (stesse.length === 1) {
        vendita = stesse[0]
        stimata = true
      }
    }
    if (vendita === undefined) {
      tasseNonAssegnateCent += importo
      secondiNonAssegnati.add(v.date.slice(0, 19))
      speseNonAssegnate.push({ id: v.id, data: v.date, tipo: 'tassa', importo: isk(importo) })
      continue
    }
    const prima = tassaDi.get(vendita)
    tassaDi.set(vendita, { cent: (prima?.cent ?? 0) + importo, stimata: (prima?.stimata ?? false) || stimata })
  }

  // 3. FIFO per oggetto
  const aperti = new Map<number, LottoInterno[]>()
  const tutti: LottoInterno[] = []
  for (const x of ordinate) {
    if (x.is_buy) {
      const costoCent = cent(x.quantity * x.unit_price)
      const l: LottoInterno = {
        lotto: {
          id: 'A' + x.transaction_id,
          typeId: x.type_id,
          origine: 'trading',
          data: x.date,
          stazione: x.location_id,
          transazioneAcquisto: x.transaction_id,
          quantitaIniziale: x.quantity,
          quantitaResidua: x.quantity,
          prezzoAcquisto: x.unit_price,
          costo: isk(costoCent),
          costoResiduo: isk(costoCent),
          vendite: [],
          incasso: 0,
          tasse: 0,
          risultato: 0,
          incompleto: false,
        },
        costoCent,
        vendutoPrima: 0,
        costoAttribuitoCent: 0,
        vendite: [],
      }
      tutti.push(l)
      aperti.set(x.type_id, [...(aperti.get(x.type_id) ?? []), l])
      continue
    }

    // Vendita: quali lotti consuma e quanti pezzi da ciascuno
    const pezzi: { l: LottoInterno | null; q: number }[] = []
    let resto = x.quantity
    const coda = aperti.get(x.type_id) ?? []
    while (resto > 0 && coda.length) {
      const l = coda[0]
      const q = Math.min(resto, l.lotto.quantitaResidua)
      pezzi.push({ l, q })
      l.lotto.quantitaResidua -= q
      resto -= q
      if (l.lotto.quantitaResidua === 0) coda.shift()
    }
    if (resto > 0) pezzi.push({ l: null, q: resto }) // venduti senza un acquisto salvato

    const incassi = ripartisci(cent(x.quantity * x.unit_price), pezzi.map((p) => p.q))
    const tassa = tassaDi.get(x.transaction_id)
    // Senza tassa trovata la parte di tassa resta 0 nei conti, ma lo stato dice perché e il risultato è incompleto
    const statoTassa: StatoTassa = tassa
      ? tassa.stimata
        ? 'stimata'
        : 'confermata'
      : secondiNonAssegnati.has(x.date.slice(0, 19))
        ? 'non-assegnata'
        : coperturaRegistro === undefined || coperta(coperturaRegistro, x.date)
          ? 'mancante'
          : 'non-disponibile'
    const tasse = ripartisci(tassa?.cent ?? 0, pezzi.map((p) => p.q))
    pezzi.forEach((p, i) => {
      let l = p.l
      if (!l) {
        const origine: OrigineDichiarata = origini[x.type_id] ?? 'sconosciuto'
        l = {
          lotto: {
            id: 'V' + x.transaction_id,
            typeId: x.type_id,
            origine,
            data: x.date,
            stazione: x.location_id,
            quantitaIniziale: p.q,
            quantitaResidua: 0,
            prezzoAcquisto: null,
            costo: null,
            costoResiduo: null,
            vendite: [],
            incasso: 0,
            tasse: 0,
            risultato: null,
            incompleto: false,
          },
          costoCent: null,
          vendutoPrima: 0,
          costoAttribuitoCent: 0,
          vendite: [],
        }
        tutti.push(l)
      }
      // Costo attribuito in modo cumulativo: l'arrotondamento non perde né crea centesimi
      let costoCent: number | null = null
      if (l.costoCent !== null) {
        const fin = Math.round((l.costoCent * (l.vendutoPrima + p.q)) / l.lotto.quantitaIniziale)
        costoCent = fin - l.costoAttribuitoCent
        l.costoAttribuitoCent = fin
      }
      l.vendutoPrima += p.q
      const v: VenditaLotto = {
        transazione: x.transaction_id,
        data: x.date,
        quantita: p.q,
        prezzo: x.unit_price,
        incasso: isk(incassi[i]),
        costo: costoCent === null ? null : isk(costoCent),
        tassa: isk(tasse[i]),
        tassaStimata: tassa?.stimata ?? false,
        statoTassa,
        risultato: costoCent === null ? null : isk(incassi[i] - costoCent - tasse[i]),
      }
      l.vendite.push({ v, incassoCent: incassi[i], costoCent, tassaCent: tasse[i] })
    })
  }

  // 4. Totali per lotto e complessivi, tutti dai centesimi
  const ricavo: Record<OrigineDichiarata, number> = { estratto: 0, prodotto: 0, dono: 0, sconosciuto: 0 }
  let utileCent = 0
  let impegnatoCent = 0
  let residui = 0
  let stimateCent = 0
  const senzaTassa = new Set<number>()
  const nonTrovata = new Set<number>()
  for (const l of tutti) {
    const incassoCent = l.vendite.reduce((s, v) => s + v.incassoCent, 0)
    const tasseCent = l.vendite.reduce((s, v) => s + v.tassaCent, 0)
    stimateCent += l.vendite.filter((v) => v.v.tassaStimata).reduce((s, v) => s + v.tassaCent, 0)
    l.lotto.vendite = l.vendite.map((v) => v.v)
    l.lotto.incasso = isk(incassoCent)
    l.lotto.tasse = isk(tasseCent)
    l.lotto.incompleto = l.vendite.some((v) => v.v.statoTassa !== 'confermata' && v.v.statoTassa !== 'stimata')
    if (l.costoCent !== null) l.vendite.forEach((v) => {
      if (v.v.statoTassa !== 'confermata' && v.v.statoTassa !== 'stimata') senzaTassa.add(v.v.transazione)
      if (v.v.statoTassa === 'mancante' || v.v.statoTassa === 'non-disponibile') nonTrovata.add(v.v.transazione)
    })
    if (l.costoCent !== null) {
      const risultatoCent = incassoCent - l.costoAttribuitoCent - tasseCent
      l.lotto.risultato = isk(risultatoCent)
      l.lotto.costoResiduo = isk(l.costoCent - l.costoAttribuitoCent)
      utileCent += risultatoCent
      impegnatoCent += l.costoCent - l.costoAttribuitoCent
      residui += l.lotto.quantitaResidua
    } else {
      const o = l.lotto.origine as OrigineDichiarata
      ricavo[o] += incassoCent - tasseCent
    }
  }
  for (const k of Object.keys(ricavo) as OrigineDichiarata[]) ricavo[k] = isk(ricavo[k])

  return {
    metodo: 'FIFO',
    lotti: tutti.map((l) => l.lotto).sort((a, b) => b.data.localeCompare(a.data) || b.id.localeCompare(a.id)),
    utileRealizzato: isk(utileCent),
    ricavoSenzaCosto: ricavo,
    capitaleImpegnato: isk(impegnatoCent),
    pezziResidui: residui,
    commissioniNonAssegnate: isk(commissioniCent),
    tasseNonAssegnate: isk(tasseNonAssegnateCent),
    tasseStimate: isk(stimateCent),
    venditeSenzaTassa: senzaTassa.size,
    utileCompleto: senzaTassa.size === 0,
    venditeTassaNonTrovata: nonTrovata.size,
    transazioniDoppie: doppie,
    speseNonAssegnate: speseNonAssegnate.sort((a, b) => a.data.localeCompare(b.data) || a.id - b.id),
  }
}
