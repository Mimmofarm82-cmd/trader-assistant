// Ottimizzatore del portafoglio (T1). Sceglie QUANTE unità di ogni occasione comprare per avere il
// profitto atteso al giorno più alto (ISK al giorno: una sola unità, niente somme di grandezze
// diverse) rispettando capitale spendibile, riserva, quota per oggetto e categoria, ordini liberi e
// numero di oggetti. Le quantità sono intere e i costi includono commissioni minime e modifiche,
// quindi utile e capitale non sono proporzionali: per ogni oggetto provo più quantità.
// Il metodo greedy (allocaCapitale) resta il riferimento e il punto di partenza: il piano trovato
// non è mai peggiore. La ricerca è esaustiva con potatura; se supera il limite di passi (fisso, così
// lo stesso input dà sempre lo stesso risultato) dice «miglior piano trovato». Funzioni pure.
import { allocaCapitale, type Esposizione, type LimitiCapitale } from './logicaTrading.ts'

export interface CandidatoPortafoglio {
  typeId: number
  gruppo: string
  quantitaMassima: number // dallo scenario dei volumi
  /** Capitale e profitto al giorno per una quantità; null se a quella quantità il giro non passa i controlli. */
  valuta: (quantita: number) => { capitale: number; profitto: number } | null
  /**
   * Solo il capitale che serve per una quantità, anche se il giro non conviene (cresce con la quantità).
   * Serve a separare «costa troppo» da «non conviene»: con le commissioni minime un lotto piccolo può
   * non convenire e uno grande sì. Se manca, uso il capitale di valuta() dove c'è.
   */
  costo?: (quantita: number) => number | null
}

export type Limite = 'volumi' | 'oggetto' | 'categoria' | 'capitale' | 'resa-marginale'

export interface Scelta {
  typeId: number
  quantita: number
  capitale: number
  profitto: number
  limitatoDa: Limite
}

export interface PianoOttimizzato {
  scelte: Scelta[]
  profitto: number
  investito: number
  esatto: boolean // true = ricerca completa: è il migliore fra le quantità provate
  profittoGreedy: number // il riferimento, per confronto
  passi: number
}

interface Opzione {
  quantita: number
  capitale: number
  profitto: number
}

const LIVELLI = [0.1, 0.25, 0.5, 0.75, 1]
export const PASSI_MASSIMI = 200_000
/** Fino a quante unità provo TUTTE le quantità di un oggetto (oltre: livelli, lotto minimo e vicini). */
export const TUTTE_FINO_A = 12

/** Il capitale per una quantità: dal costo se c'è, altrimenti da valuta(). null = non calcolabile. */
const capitaleDi = (c: CandidatoPortafoglio, q: number): number | null => {
  const v = c.costo ? c.costo(q) : (c.valuta(q)?.capitale ?? null)
  return v !== null && Number.isFinite(v) && v > 0 ? v : null
}

/** La quantità più alta il cui capitale entra in «cap» (il costo cresce con la quantità). */
export function massimoFinanziabile(c: CandidatoPortafoglio, cap: number): number {
  let lo = 0, hi = c.quantitaMassima
  while (lo < hi) {
    const q = lo + Math.ceil((hi - lo) / 2)
    const k = capitaleDi(c, q)
    if (k !== null && k <= cap) lo = q
    else hi = q - 1
  }
  return lo
}

/**
 * La quantità più piccola fra 1 e «fino» a cui il giro conviene (lotto minimo economico), o null.
 * Cerco per salti crescenti il primo punto che conviene, poi stringo fra lui e il punto prima.
 */
export function lottoMinimo(c: CandidatoPortafoglio, fino: number): number | null {
  const conviene = (q: number) => {
    const v = c.valuta(q)
    return !!v && v.profitto > 0
  }
  let prima = 0
  let q = 1
  while (q <= fino && !conviene(q)) {
    prima = q
    q = Math.max(q + 1, Math.floor(q * 1.25))
  }
  if (q > fino) {
    if (prima < fino && conviene(fino)) q = fino
    else return null
  }
  let lo = prima + 1, hi = q // il primo che conviene sta in (prima, q]
  while (lo < hi) {
    const m = lo + Math.floor((hi - lo) / 2)
    if (conviene(m)) hi = m
    else lo = m + 1
  }
  return conviene(lo) ? lo : q
}

export function ottimizzaPortafoglio(
  candidati: CandidatoPortafoglio[],
  cash: number,
  posizioni: Esposizione[],
  slotLiberi: number | null,
  limiti: LimitiCapitale,
  massimoOggetti: number | null = null,
  passiMassimi = PASSI_MASSIMI,
  avanza?: (passi: number, massimo: number) => void, // ogni tanto, per la barra di avanzamento
): PianoOttimizzato {
  const vuoto = { scelte: [], profitto: 0, investito: 0, esatto: true, profittoGreedy: 0, passi: 0 }
  if (slotLiberi === null) return vuoto // ordini liberi non verificati: nessun piano eseguibile
  const impegnato = posizioni.reduce((s, x) => s + x.capitaleACosto, 0)
  const patrimonio = cash + impegnato
  const disponibile = Math.max(0, Math.min(cash - cash * limiti.riserva, patrimonio * limiti.quotaTotale - impegnato))
  const giaOggetto = new Map<number, number>()
  const giaGruppo = new Map<string, number>()
  for (const p of posizioni) {
    giaOggetto.set(p.typeId, (giaOggetto.get(p.typeId) ?? 0) + p.capitaleACosto)
    giaGruppo.set(p.gruppo, (giaGruppo.get(p.gruppo) ?? 0) + p.capitaleACosto)
  }
  const capGruppo = (g: string) => Math.max(0, patrimonio * limiti.quotaGruppo - (giaGruppo.get(g) ?? 0))
  const capOggetto = (c: CandidatoPortafoglio) =>
    Math.max(0, Math.min(disponibile, patrimonio * limiti.quotaOggetto - (giaOggetto.get(c.typeId) ?? 0), capGruppo(c.gruppo)))
  const massimoParti = Math.min(Math.floor(slotLiberi / limiti.slotPerOggetto), massimoOggetti ?? Infinity)

  // Riferimento: il greedy di sempre, per rendimento
  const unici = [...new Map(candidati.map((c) => [c.typeId, c])).values()].filter((c) => Number.isInteger(c.quantitaMassima) && c.quantitaMassima >= 1)
  const greedy = allocaCapitale(
    unici.map((c) => {
      const v = c.valuta(c.quantitaMassima)
      return {
        typeId: c.typeId,
        gruppo: c.gruppo,
        costo: (capitaleDi(c, c.quantitaMassima) ?? Infinity) / c.quantitaMassima,
        quantitaMassima: c.quantitaMassima,
        priorita: v && v.capitale > 0 ? v.profitto / v.capitale : 0,
        // Solo il costo: «non conviene» non vuol dire «costa troppo» (il controllo di convenienza è dopo)
        costoTotale: (q: number) => capitaleDi(c, q) ?? Infinity,
      }
    }),
    cash, posizioni, slotLiberi, limiti,
  )
  const greedyQ = new Map(greedy.parti.map((p) => [p.typeId, p.quantita]))

  // Quantità da provare per ogni oggetto: livelli, la scelta del greedy e il massimo che entra nella quota
  const opzioni = new Map<number, Opzione[]>()
  for (const c of unici) {
    const cap = capOggetto(c)
    // 1. quanto si può finanziare (solo costi); 2. quali quantità convengono, fra queste
    const lo = massimoFinanziabile(c, cap)
    const qs = new Set<number>([lo, ...LIVELLI.map((l) => Math.floor(lo * l))])
    if (lo <= TUTTE_FINO_A) for (let q = 1; q <= lo; q++) qs.add(q)
    const minimo = lottoMinimo(c, lo)
    if (minimo !== null) [minimo, minimo + 1, minimo + 2].forEach((q) => qs.add(q))
    if (greedyQ.has(c.typeId)) qs.add(greedyQ.get(c.typeId)!)
    const lista: Opzione[] = []
    for (const q of [...qs].filter((q) => q >= 1 && q <= lo).sort((a, b) => a - b)) {
      const v = c.valuta(q)
      if (v && v.profitto > 0 && v.capitale <= cap) lista.push({ quantita: q, ...v })
    }
    if (lista.length) opzioni.set(c.typeId, lista)
  }
  const ordine = unici
    .filter((c) => opzioni.has(c.typeId))
    .sort((a, b) => {
      const ra = Math.max(...opzioni.get(a.typeId)!.map((o) => o.profitto / o.capitale))
      const rb = Math.max(...opzioni.get(b.typeId)!.map((o) => o.profitto / o.capitale))
      return rb - ra || a.typeId - b.typeId
    })
  // Limite superiore per la potatura: il massimo profitto ottenibile dagli oggetti rimasti
  const migliore = ordine.map((c) => Math.max(...opzioni.get(c.typeId)!.map((o) => o.profitto)))
  const coda = new Array(ordine.length + 1).fill(0)
  for (let i = ordine.length - 1; i >= 0; i--) coda[i] = coda[i + 1] + migliore[i]

  // Partenza: il piano del greedy (valutato con le stesse funzioni)
  let meglio: { typeId: number; o: Opzione }[] = greedy.parti.flatMap((p) => {
    const c = unici.find((x) => x.typeId === p.typeId)
    const v = c?.valuta(p.quantita)
    return c && v && v.profitto > 0 ? [{ typeId: p.typeId, o: { quantita: p.quantita, ...v } }] : []
  })
  // il greedy non conosce il limite di oggetti del tempo: tengo i più redditizi
  if (meglio.length > massimoParti) meglio = [...meglio].sort((a, b) => b.o.profitto - a.o.profitto).slice(0, massimoParti)
  const profittoGreedy = meglio.reduce((s, x) => s + x.o.profitto, 0)
  let profittoMeglio = profittoGreedy
  let capitaleMeglio = meglio.reduce((s, x) => s + x.o.capitale, 0)
  let passi = 0
  let interrotta = false
  const scelta: { typeId: number; o: Opzione }[] = []
  const usatoGruppo = new Map<string, number>()

  const cerca = (i: number, capitale: number, profitto: number) => {
    if (interrotta) return
    if (++passi > passiMassimi) {
      interrotta = true
      return
    }
    if (avanza && passi % 5000 === 0) avanza(passi, passiMassimi)
    // a parità di profitto preferisco il piano che impegna meno capitale
    if (profitto > profittoMeglio + 1e-6 || (Math.abs(profitto - profittoMeglio) <= 1e-6 && capitale < capitaleMeglio)) {
      profittoMeglio = profitto
      capitaleMeglio = capitale
      meglio = scelta.map((x) => ({ ...x }))
    }
    if (i >= ordine.length || scelta.length >= massimoParti) return
    if (profitto + coda[i] <= profittoMeglio + 1e-6) return
    const c = ordine[i]
    const lista = opzioni.get(c.typeId)!
    for (let k = lista.length - 1; k >= 0; k--) {
      const o = lista[k]
      const g = (usatoGruppo.get(c.gruppo) ?? 0) + o.capitale
      if (capitale + o.capitale > disponibile || g > capGruppo(c.gruppo)) continue
      usatoGruppo.set(c.gruppo, g)
      scelta.push({ typeId: c.typeId, o })
      cerca(i + 1, capitale + o.capitale, profitto + o.profitto)
      scelta.pop()
      usatoGruppo.set(c.gruppo, g - o.capitale)
    }
    cerca(i + 1, capitale, profitto)
  }
  cerca(0, 0, 0)

  const investito = meglio.reduce((s, x) => s + x.o.capitale, 0)
  const perGruppo = new Map<string, number>()
  for (const x of meglio) {
    const g = unici.find((c) => c.typeId === x.typeId)!.gruppo
    perGruppo.set(g, (perGruppo.get(g) ?? 0) + x.o.capitale)
  }
  const scelte: Scelta[] = meglio.map((x) => {
    const c = unici.find((u) => u.typeId === x.typeId)!
    const piu = c.valuta(x.o.quantita + 1)
    let limitatoDa: Limite = 'resa-marginale'
    if (x.o.quantita >= c.quantitaMassima) limitatoDa = 'volumi'
    else if (!piu) limitatoDa = 'resa-marginale'
    else if (piu.capitale > patrimonio * limiti.quotaOggetto - (giaOggetto.get(c.typeId) ?? 0)) limitatoDa = 'oggetto'
    else if ((perGruppo.get(c.gruppo) ?? 0) - x.o.capitale + piu.capitale > capGruppo(c.gruppo)) limitatoDa = 'categoria'
    else if (investito - x.o.capitale + piu.capitale > disponibile) limitatoDa = 'capitale'
    return { typeId: x.typeId, quantita: x.o.quantita, capitale: x.o.capitale, profitto: x.o.profitto, limitatoDa }
  })
  return { scelte, profitto: profittoMeglio, investito, esatto: !interrotta, profittoGreedy, passi }
}
