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
// - industria (se passata): un lavoro di produzione toglie i materiali dai lotti FIFO quando parte e,
//   quando è consegnato, crea un lotto «P<lavoro>» di prodotti che costa materiali + tassa del lavoro +
//   copia e invenzione. Se una di queste parti non è nota il costo è null, con la parte nota e il perché:
//   il suo risultato non entra nell'utile industriale. L'utile industriale è separato da quello di trading.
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

/**
 * Un lavoro di industria per la contabilità: i materiali escono all'avvio, i prodotti entrano alla consegna.
 * Un'invenzione non crea un lotto: il suo costo (datacore e tassa) va in un fondo per il blueprint T2
 * inventato, e ogni produzione con quelle copie ne prende la sua parte per run.
 */
export interface ProduzioneContabile {
  lavoro: number // ID del lavoro di CCP
  tipo?: 'produzione' | 'invenzione' // senza: produzione
  inizio: string // ISO: i materiali escono dal magazzino
  fine: string | null // ISO: consegna; null se non ancora consegnato (materiali e tassa restano «in produzione»)
  prodotto: number // produzione: l'oggetto; invenzione: il blueprint T2 inventato
  run: number
  pezzi: number // produzione: pezzi che escono; invenzione: 0
  materiali: { id: number; q: number }[] | null // consumati; null se non so quanti (ricetta o ME del blueprint non noti)
  costoLavoro: number | null // la tassa del lavoro pagata a CCP
  costoScienza: number | null // produzione: copia e invenzione per questi run (0 se non servono); null se dal fondo o non nota
  daFondo?: number // produzione con copie inventate: il blueprint T2 del fondo da cui prendere il costo dell'invenzione
  runOttenuti?: number | null // invenzione consegnata: run delle copie T2 uscite (null se non noto)
  stazione?: number
  stima: string[] // perché i numeri sono stimati (testi già pronti da mostrare)
}

export type MancaCosto = 'materiali' | 'ricetta' | 'tassa-lavoro' | 'scienza'

/** Il costo di un lotto di prodotti, parte per parte. */
export interface CostoIndustriale {
  lavoro: number
  inizio: string
  materiali: number | null // costo FIFO dei materiali consumati; null se una parte non ha acquisto documentato
  materialiNoti: number // la parte con costo documentato
  pezziSenzaCosto: number // pezzi di materiale consumati senza acquisto documentato
  tassaLavoro: number | null
  scienza: number | null
  parziale: number // somma delle parti note
  mancano: MancaCosto[]
  stima: string[]
}

export interface ConsumoLotto {
  lavoro: number
  data: string
  quantita: number
  costo: number | null
}

export interface Lotto {
  id: string // A<transazione d'acquisto>, V<transazione di vendita> per i lotti senza acquisto, P<lavoro> per i prodotti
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
  consumi?: ConsumoLotto[] // pezzi usati come materiale da lavori di produzione (con industria)
  industria?: CostoIndustriale // solo per i lotti P<lavoro>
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
  // Industria (zero senza lavori passati): separata dal trading
  utileIndustriale: number // lotti P con costo noto: incassi − costo − tasse
  utileIndustrialeCompleto: boolean // false: qualche prodotto venduto ha costo non noto o tassa non trovata
  capitaleInProduzione: number // parti note di materiali, tasse e scienza dei lavori non ancora consegnati
  capitaleInProduzioneCompleto: boolean // false: qualche lavoro in corso ha una parte di costo non nota
  capitaleProdotti: number // costo dei prodotti fatti e non ancora venduti (solo quelli con costo noto)
  lavoriSenzaCosto: number // lavori consegnati il cui costo non è noto per intero
  invenzioneDaAttribuire: number // costo d'invenzione nei fondi: copie T2 non ancora usate, o tentativi senza successi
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
  uscitiPrima: number // pezzi già usciti (venduti o consumati), per attribuire il costo in modo cumulativo
  costoUscitoCent: number
  costoVendutoCent: number
  vendite: { v: VenditaLotto; incassoCent: number; costoCent: number | null; tassaCent: number }[]
}

/** Il costo dei prossimi `q` pezzi che escono dal lotto: cumulativo, l'arrotondamento non perde né crea centesimi. */
function esce(l: LottoInterno, q: number): number | null {
  l.uscitiPrima += q
  if (l.costoCent === null) return null
  const fin = Math.round((l.costoCent * l.uscitiPrima) / l.lotto.quantitaIniziale)
  const c = fin - l.costoUscitoCent
  l.costoUscitoCent = fin
  return c
}

type Evento =
  | { data: string; ordine: 0 | 3; id: number; t: TransazioneLotto }
  | { data: string; ordine: 1 | 2; id: number; p: ProduzioneContabile }

export function costruisciLotti(
  transazioni: TransazioneLotto[],
  registro: VoceRegistroLotto[],
  origini: Record<number, OrigineDichiarata> = {},
  coperturaRegistro?: Intervallo[], // periodi in cui il registro è stato letto per intero
  produzioni: ProduzioneContabile[] = [], // lavori di produzione (consuntivo industriale)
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

  // 3. FIFO per oggetto, con i lavori di produzione al loro posto nel tempo. Nello stesso istante: prima
  // gli acquisti, poi le consegne (un prodotto o una copia consegnati possono servire subito), poi i
  // materiali che escono all'avvio dei lavori, poi le vendite
  const aperti = new Map<number, LottoInterno[]>()
  const tutti: LottoInterno[] = []
  const unici = new Map<number, ProduzioneContabile>()
  for (const p of produzioni) if ((p.tipo === 'invenzione' || p.pezzi > 0) && !unici.has(p.lavoro)) unici.set(p.lavoro, p)
  // Fondi dell'invenzione per blueprint T2: costo speso e run delle copie uscite; ignoto se una parte manca
  const fondi = new Map<number, { cent: number; run: number; ignoto: boolean }>()
  const fondo = (tipo: number) => {
    const f = fondi.get(tipo) ?? { cent: 0, run: 0, ignoto: false }
    fondi.set(tipo, f)
    return f
  }
  const scienzaDi = new Map<number, number | null>() // produzione → costo dell'invenzione preso dal fondo
  const eventi: Evento[] = [
    ...ordinate.map((t): Evento => ({ data: t.date, ordine: t.is_buy ? 0 : 3, id: t.transaction_id, t })),
    ...[...unici.values()].map((p): Evento => ({ data: p.inizio, ordine: 2, id: p.lavoro, p })),
    ...[...unici.values()].filter((p) => p.fine !== null).map((p): Evento => ({ data: p.fine!, ordine: 1, id: p.lavoro, p })),
  ].sort((a, b) => a.data.localeCompare(b.data) || a.ordine - b.ordine || a.id - b.id)
  // Materiali consumati da ogni lavoro: costo documentato e pezzi senza costo
  const consumato = new Map<number, { cent: number; senzaCosto: number }>()
  for (const e of eventi) {
    if ('p' in e) {
      const p = e.p
      if (e.ordine === 2) {
        const c = { cent: 0, senzaCosto: 0 }
        for (const m of p.materiali ?? []) {
          let resto = m.q
          const coda = aperti.get(m.id) ?? []
          while (resto > 0 && coda.length) {
            const l = coda[0]
            const q = Math.min(resto, l.lotto.quantitaResidua)
            l.lotto.quantitaResidua -= q
            resto -= q
            if (l.lotto.quantitaResidua === 0) coda.shift()
            const costo = esce(l, q)
            if (costo === null) c.senzaCosto += q
            else c.cent += costo
            l.lotto.consumi = [...(l.lotto.consumi ?? []), { lavoro: p.lavoro, data: p.inizio, quantita: q, costo: costo === null ? null : isk(costo) }]
          }
          c.senzaCosto += resto
        }
        consumato.set(p.lavoro, c)
        if (p.daFondo !== undefined && p.tipo !== 'invenzione') {
          // Le copie inventate: ogni run prende il costo medio del fondo
          const f = fondi.get(p.daFondo)
          if (!f || f.ignoto || f.run <= 0) scienzaDi.set(p.lavoro, null)
          else {
            const run = Math.min(p.run, f.run)
            const presi = Math.round((f.cent * run) / f.run)
            f.cent -= presi
            f.run -= run
            scienzaDi.set(p.lavoro, run < p.run ? null : isk(presi))
          }
        }
        continue
      }
      if (p.tipo === 'invenzione') {
        // Consegna dell'invenzione: il suo costo e le copie uscite entrano nel fondo (zero copie se nessun successo)
        const c = consumato.get(p.lavoro) ?? { cent: 0, senzaCosto: 0 }
        const f = fondo(p.prodotto)
        f.cent += c.cent + cent(p.costoLavoro ?? 0)
        if (p.materiali === null || c.senzaCosto > 0 || p.costoLavoro === null) f.ignoto = true
        if (p.runOttenuti === null || p.runOttenuti === undefined) f.ignoto = true
        else f.run += p.runOttenuti
        continue
      }
      // Consegna: un lotto di prodotti con il suo costo, parte per parte
      const scienza = p.daFondo !== undefined ? (scienzaDi.get(p.lavoro) ?? null) : p.costoScienza
      const c = consumato.get(p.lavoro) ?? { cent: 0, senzaCosto: 0 }
      const mancano: MancaCosto[] = []
      if (p.materiali === null) mancano.push('ricetta')
      else if (c.senzaCosto > 0) mancano.push('materiali')
      if (p.costoLavoro === null) mancano.push('tassa-lavoro')
      if (scienza === null) mancano.push('scienza')
      const parzialeCent = c.cent + cent(p.costoLavoro ?? 0) + cent(scienza ?? 0)
      const costoCent = mancano.length ? null : parzialeCent
      const industria: CostoIndustriale = {
        lavoro: p.lavoro,
        inizio: p.inizio,
        materiali: p.materiali === null || c.senzaCosto > 0 ? null : isk(c.cent),
        materialiNoti: isk(c.cent),
        pezziSenzaCosto: c.senzaCosto,
        tassaLavoro: p.costoLavoro,
        scienza,
        parziale: isk(parzialeCent),
        mancano,
        stima: p.stima,
      }
      const l: LottoInterno = {
        lotto: {
          id: 'P' + p.lavoro,
          typeId: p.prodotto,
          origine: 'prodotto',
          data: p.fine!,
          stazione: p.stazione,
          quantitaIniziale: p.pezzi,
          quantitaResidua: p.pezzi,
          prezzoAcquisto: costoCent === null ? null : isk(costoCent) / p.pezzi,
          costo: costoCent === null ? null : isk(costoCent),
          costoResiduo: costoCent === null ? null : isk(costoCent),
          vendite: [],
          incasso: 0,
          tasse: 0,
          risultato: costoCent === null ? null : 0,
          incompleto: false,
          industria,
        },
        costoCent,
        uscitiPrima: 0,
        costoUscitoCent: 0,
        costoVendutoCent: 0,
        vendite: [],
      }
      tutti.push(l)
      aperti.set(p.prodotto, [...(aperti.get(p.prodotto) ?? []), l])
      continue
    }
    const x = e.t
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
        uscitiPrima: 0,
        costoUscitoCent: 0,
        costoVendutoCent: 0,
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
          uscitiPrima: 0,
          costoUscitoCent: 0,
          costoVendutoCent: 0,
          vendite: [],
        }
        tutti.push(l)
      }
      // Costo attribuito in modo cumulativo: l'arrotondamento non perde né crea centesimi
      const costoCent = esce(l, p.q)
      if (costoCent !== null) l.costoVendutoCent += costoCent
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
  let industrialeCent = 0
  let industrialeCompleto = true
  let prodottiCent = 0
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
    const industriale = l.lotto.industria !== undefined
    if (l.costoCent !== null && !industriale) l.vendite.forEach((v) => {
      if (v.v.statoTassa !== 'confermata' && v.v.statoTassa !== 'stimata') senzaTassa.add(v.v.transazione)
      if (v.v.statoTassa === 'mancante' || v.v.statoTassa === 'non-disponibile') nonTrovata.add(v.v.transazione)
    })
    if (industriale && l.vendite.length > 0 && (l.costoCent === null || l.lotto.incompleto)) industrialeCompleto = false
    if (l.costoCent !== null) {
      const risultatoCent = incassoCent - l.costoVendutoCent - tasseCent
      l.lotto.risultato = isk(risultatoCent)
      l.lotto.costoResiduo = isk(l.costoCent - l.costoUscitoCent)
      if (industriale) {
        industrialeCent += risultatoCent
        prodottiCent += l.costoCent - l.costoUscitoCent
      } else {
        utileCent += risultatoCent
        impegnatoCent += l.costoCent - l.costoUscitoCent
        residui += l.lotto.quantitaResidua
      }
    } else {
      const o = l.lotto.origine as OrigineDichiarata
      ricavo[o] += incassoCent - tasseCent
    }
  }
  for (const k of Object.keys(ricavo) as OrigineDichiarata[]) ricavo[k] = isk(ricavo[k])
  // Lavori non ancora consegnati: quello che hanno preso (parti note) è capitale in produzione
  let inProduzioneCent = 0
  let inProduzioneCompleto = true
  for (const p of unici.values()) {
    if (p.fine !== null) continue
    const scienza = p.tipo === 'invenzione' ? 0 : p.daFondo !== undefined ? (scienzaDi.get(p.lavoro) ?? null) : p.costoScienza
    const c = consumato.get(p.lavoro)
    inProduzioneCent += (c?.cent ?? 0) + cent(p.costoLavoro ?? 0) + cent(scienza ?? 0)
    if (p.materiali === null || !c || c.senzaCosto > 0 || p.costoLavoro === null || scienza === null) inProduzioneCompleto = false
  }
  // Nei fondi restano le invenzioni consegnate non ancora usate da una produzione (o senza successi)
  const daAttribuireCent = [...fondi.values()].reduce((s, f) => s + f.cent, 0)
  const lavoriSenzaCosto = tutti.filter((l) => l.lotto.industria && l.costoCent === null).length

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
    utileIndustriale: isk(industrialeCent),
    utileIndustrialeCompleto: industrialeCompleto,
    capitaleInProduzione: isk(inProduzioneCent),
    capitaleInProduzioneCompleto: inProduzioneCompleto,
    capitaleProdotti: isk(prodottiCent),
    lavoriSenzaCosto,
    invenzioneDaAttribuire: isk(daAttribuireCent),
  }
}
