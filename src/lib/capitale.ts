// Fase 3: capitale davvero spendibile, valore di liquidazione dal book e «modifica oppure aspetta».
// Funzioni pure (niente rete né localStorage): si provano con node --test.
import { convieneModificare, type Esposizione } from './logicaTrading.ts'
import type { Lotto } from './lotti.ts'

const finito = (n: number) => Number.isFinite(n)
const cent = (n: number) => Math.round(n * 100) / 100

// ---------- 1. capitale disponibile ----------

export interface OrdineCapitale {
  typeId: number
  acquisto: boolean
  rimanenti: number
  escrow?: number // per gli acquisti: ISK già tolti dal saldo dal gioco
}

export interface Capitale {
  liquido: number // saldo EVE: già al netto dell'escrow
  fondoProtetto: number // per ricomprare nave e fitting: non si investe
  spendibile: number // liquido − fondo, mai sotto zero
  escrow: number // ISK fermi negli ordini di acquisto (solo informazione: non si toglie di nuovo)
  inventarioACosto: number // merce comprata e non ancora venduta, al prezzo pagato
  senzaCosto: { typeId: number; pezzi: number }[] // pezzi in vendita senza un acquisto salvato
  esposizioni: Esposizione[] // per oggetto: escrow + merce a costo, per allocaCapitale
  perGruppo: { gruppo: string; isk: number }[]
}

export function capitaleDisponibile(
  saldo: number,
  fondoPersonale: number,
  ordini: OrdineCapitale[],
  lotti: Lotto[],
  gruppoDi: (typeId: number) => string,
): Capitale {
  const liquido = finito(saldo) ? Math.max(0, saldo) : 0
  const fondo = finito(fondoPersonale) ? Math.max(0, fondoPersonale) : 0
  const perOggetto = new Map<number, number>()
  const aggiungi = (id: number, isk: number) => perOggetto.set(id, (perOggetto.get(id) ?? 0) + isk)

  let escrow = 0
  for (const o of ordini)
    if (o.acquisto && finito(o.escrow ?? 0) && (o.escrow ?? 0) > 0) {
      escrow += o.escrow!
      aggiungi(o.typeId, o.escrow!)
    }

  // Merce a costo: solo dai lotti (sia in magazzino sia negli ordini di vendita: una volta sola)
  let inventario = 0
  const residui = new Map<number, number>()
  for (const l of lotti)
    if (l.origine === 'trading' && l.quantitaResidua > 0 && l.costoResiduo !== null) {
      inventario += l.costoResiduo
      aggiungi(l.typeId, l.costoResiduo)
      residui.set(l.typeId, (residui.get(l.typeId) ?? 0) + l.quantitaResidua)
    }

  // Pezzi in vendita oltre quelli coperti dai lotti: costo non noto, non zero
  const inVendita = new Map<number, number>()
  for (const o of ordini) if (!o.acquisto) inVendita.set(o.typeId, (inVendita.get(o.typeId) ?? 0) + o.rimanenti)
  const senzaCosto = [...inVendita]
    .map(([typeId, pezzi]) => ({ typeId, pezzi: Math.max(0, pezzi - (residui.get(typeId) ?? 0)) }))
    .filter((x) => x.pezzi > 0)

  const esposizioni = [...perOggetto].map(([typeId, isk]) => ({ typeId, gruppo: gruppoDi(typeId), capitaleACosto: cent(isk) }))
  const gruppi = new Map<string, number>()
  esposizioni.forEach((e) => gruppi.set(e.gruppo, (gruppi.get(e.gruppo) ?? 0) + e.capitaleACosto))

  return {
    liquido,
    fondoProtetto: fondo,
    spendibile: Math.max(0, liquido - fondo),
    escrow: cent(escrow),
    inventarioACosto: cent(inventario),
    senzaCosto,
    esposizioni,
    perGruppo: [...gruppi].map(([gruppo, isk]) => ({ gruppo, isk: cent(isk) })).sort((a, b) => b.isk - a.isk),
  }
}

// ---------- 5. valore di liquidazione ----------

export interface OrdineBook {
  order_id: number
  type_id: number
  location_id: number
  system_id?: number
  price: number
  volume_remain: number
  min_volume?: number
  is_buy_order: boolean
  range?: string
  regione?: number // regione da cui è stato letto il book (la mette chi lo carica)
}

export interface Richiesta {
  typeId: number
  luogo: number // stazione dove si trova la merce
  sistema: number
  regione?: number // regione della stazione: un compratore di un'altra regione non riceve la merce
  pezzi: number
}

export interface Tranche {
  ordine: number
  prezzo: number
  pezzi: number
  luogo?: number // dove sta il compratore
}

export interface Liquidazione {
  typeId: number
  luogo: number
  pezzi: number
  vendibili: number // pezzi con un compratore adesso
  senzaCompratori: number
  lordo: number
  tassa: number
  netto: number
  prezzoMedio: number | null
  tranche: Tranche[]
  strutturaNonVerificata: number // pezzi che compratori in strutture prenderebbero: esclusi, accesso non verificabile
}

const eStruttura = (id: number) => id >= 1_000_000_000_000

/**
 * Un ordine di acquisto riceve la merce venduta in `luogo`? Stessa stazione sempre; altrimenti
 * prima la regione (un ordine non supera mai il confine della sua regione, nemmeno con raggio
 * «region» o in salti), poi il raggio. `salti` = distanza in salti fra i sistemi, se nota.
 * Se la regione della merce è nota, un compratore di regione ignota non viene contato.
 */
export function compratoreRaggiungibile(
  o: OrdineBook,
  luogo: number,
  sistema: number,
  salti: (da: number) => number | undefined,
  regione?: number,
): boolean {
  if (o.location_id === luogo) return true
  if (regione !== undefined && o.regione !== regione) return false
  const r = o.range ?? 'station'
  if (r === 'region') return true
  if (r === 'station' || o.system_id === undefined) return false
  if (o.system_id === sistema) return true
  if (r === 'solarsystem' || !/^\d+$/.test(r)) return false
  const s = salti(o.system_id)
  return s !== undefined && s <= Number(r)
}

/**
 * Curva di liquidazione: per ogni richiesta consuma i compratori migliori raggiungibili, poi i peggiori.
 * Lo stesso ordine non paga due volte: la quantità usata vale per tutte le richieste dello stesso oggetto.
 * Si escludono i propri ordini e le strutture (accesso non verificabile). Il minimo d'ordine va rispettato.
 */
export function liquida(
  richieste: Richiesta[],
  book: OrdineBook[],
  tassaVendita: number,
  propri: ReadonlySet<number> = new Set(),
  salti: (da: number, a: number) => number | undefined = () => undefined,
): Liquidazione[] {
  const usati = new Map<number, number>()
  return richieste.map((r) => {
    const compratori = book
      .filter((o) => o.is_buy_order && o.type_id === r.typeId && !propri.has(o.order_id) && o.price > 0 && o.volume_remain > 0)
      .filter((o) => compratoreRaggiungibile(o, r.luogo, r.sistema, (da) => salti(da, r.sistema), r.regione))
      .sort((a, b) => b.price - a.price || a.order_id - b.order_id)
    let resto = r.pezzi
    let lordo = 0
    let struttura = 0
    const tranche: Tranche[] = []
    for (const o of compratori) {
      if (resto <= 0) break
      const libero = o.volume_remain - (usati.get(o.order_id) ?? 0)
      if (libero <= 0) continue
      const q = Math.min(resto, libero)
      if ((o.min_volume ?? 1) > q) continue // non posso vendergli meno del suo minimo
      if (eStruttura(o.location_id) && o.location_id !== r.luogo) {
        struttura += q
        continue
      }
      usati.set(o.order_id, (usati.get(o.order_id) ?? 0) + q)
      tranche.push({ ordine: o.order_id, prezzo: o.price, pezzi: q, luogo: o.location_id })
      lordo += q * o.price
      resto -= q
    }
    const vendibili = r.pezzi - resto
    const tassa = cent(lordo * tassaVendita)
    return {
      typeId: r.typeId,
      luogo: r.luogo,
      pezzi: r.pezzi,
      vendibili,
      senzaCompratori: resto,
      lordo: cent(lordo),
      tassa,
      netto: cent(lordo - tassa),
      prezzoMedio: vendibili > 0 ? lordo / vendibili : null,
      tranche,
      strutturaNonVerificata: struttura,
    }
  })
}

export interface PassoManuale {
  passo: number
  pezzi: number
  prezzoMinimo: number // il prezzo del compratore: non vendere sotto
  luogo?: number
  lordo: number
  netto: number // dopo la tassa di vendita
  nettoFinQui: number
}

/**
 * Istruzioni da seguire a mano nel gioco, una tranche alla volta: quanti pezzi vendere e a che
 * prezzo minimo, dal compratore migliore al peggiore. Il totale simulato presume una vendita per
 * compratore, ognuna al suo prezzo. Con una vendita sola e un prezzo limite unico (il più basso
 * delle tranche) è garantito solo «minimoUnPrezzo»: il resto dipende da chi c'è in quel momento.
 * Nessuna esecuzione automatica: le vendite le fa il giocatore.
 */
export function sequenzaManuale(tranche: Tranche[], tassaVendita: number) {
  let finQui = 0
  const passi: PassoManuale[] = tranche.map((x, i) => {
    const lordo = cent(x.pezzi * x.prezzo)
    const netto = cent(lordo - cent(lordo * tassaVendita))
    finQui = cent(finQui + netto)
    return { passo: i + 1, pezzi: x.pezzi, prezzoMinimo: x.prezzo, luogo: x.luogo, lordo, netto, nettoFinQui: finQui }
  })
  const pezzi = tranche.reduce((s, x) => s + x.pezzi, 0)
  const limite = tranche.length ? Math.min(...tranche.map((x) => x.prezzo)) : null
  const lordoMinimo = limite === null ? 0 : cent(pezzi * limite)
  return {
    passi,
    simulato: finQui,
    prezzoLimiteUnico: limite,
    minimoUnPrezzo: cent(lordoMinimo - cent(lordoMinimo * tassaVendita)),
  }
}

// ---------- 2. modifica oppure aspetta ----------

export interface DatiModifica {
  acquisto: boolean
  prezzo: number
  nuovoPrezzo: number
  rimanenti: number
  costoModifica: number // da costoReinserimento, sui pezzi RIMASTI
  giorniAttesa: number | null // a riempirsi senza modificare (null = non si sa)
  giorniDopo: number | null // a riempirsi dopo la modifica
  prezzoSubito: number | null // miglior prezzo del lato opposto in stazione
  tassaVendita: number
  costoUnitario: number | null // vendita: costo d'acquisto dei pezzi (dai lotti)
  venditaPrevista: number | null // acquisto: a quanto si rivende
  rendimentoGiornaliero: number // PROVVISORIO: quanto rende al giorno un ISK libero
  margineSicurezza: number
}

export interface EsitoModifica {
  costo: number
  variazioneEscrow: number // acquisto: ISK in più (o in meno) bloccati
  incrocia: boolean // il nuovo prezzo si eseguirebbe subito contro il lato opposto
  perditaPrezzo: number // quanto incassi in meno (vendita) o paghi in più (acquisto) sui pezzi rimasti
  giorniRisparmiati: number | null
  vantaggio: number | null // vantaggio aggiuntivo stimato rispetto all'attesa, prima del costo
  profittoResiduo: number | null // sui pezzi rimasti, dopo la modifica e il suo costo
  decisione: 'modifica' | 'aspetta' | 'dati-insufficienti'
}

const MASSIMO_GIORNI = 30 // oltre un mese l'attesa la conto come un mese: l'ordine comunque scade

export function modificaOAspetta(d: DatiModifica): EsitoModifica {
  const delta = d.nuovoPrezzo - d.prezzo
  const perditaPrezzo = cent(Math.abs(delta) * d.rimanenti * (d.acquisto ? 1 : 1 - d.tassaVendita))
  const incrocia =
    d.prezzoSubito !== null && (d.acquisto ? d.nuovoPrezzo >= d.prezzoSubito : d.nuovoPrezzo <= d.prezzoSubito)
  const capitaleFermo = d.prezzo * d.rimanenti
  let giorniRisparmiati: number | null = null
  let vantaggio: number | null = null
  if (d.giorniAttesa !== null && d.giorniDopo !== null && d.rimanenti > 0) {
    const prima = Math.min(MASSIMO_GIORNI, d.giorniAttesa)
    const dopo = Math.min(MASSIMO_GIORNI, d.giorniDopo)
    giorniRisparmiati = Math.max(0, prima - dopo)
    vantaggio = cent(capitaleFermo * d.rendimentoGiornaliero * giorniRisparmiati - perditaPrezzo)
  }
  const profittoResiduo = d.acquisto
    ? d.venditaPrevista === null
      ? null
      : cent(d.rimanenti * (d.venditaPrevista * (1 - d.tassaVendita) - d.nuovoPrezzo) - d.costoModifica)
    : d.costoUnitario === null
      ? null
      : cent(d.rimanenti * (d.nuovoPrezzo * (1 - d.tassaVendita) - d.costoUnitario) - d.costoModifica)
  const decisione =
    vantaggio === null
      ? 'dati-insufficienti'
      : convieneModificare(d.costoModifica, vantaggio, d.margineSicurezza)
        ? 'modifica'
        : 'aspetta'
  return {
    costo: d.costoModifica,
    variazioneEscrow: d.acquisto ? cent(delta * d.rimanenti) : 0,
    incrocia,
    perditaPrezzo,
    giorniRisparmiati,
    vantaggio,
    profittoResiduo,
    decisione,
  }
}
