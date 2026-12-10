// Errori di prezzo, la ricerca: quali oggetti controllare e quando, senza riscaricare quello che non è cambiato.
// Senza rete propria: le letture arrivano da `FontiErrori` (in erroriPrezzo.ts quelle vere, nelle prove finte).
//
// Un giro:
// 1. Sonda: pochi oggetti molto scambiati chiesti a Fuzzwork. Se non sono cambiati, Fuzzwork non ha dati nuovi
//    e si riusa la scansione di prima; altrimenti si riscarica tutto l'hub. Ogni blocco della scansione contiene
//    anche gli oggetti della sonda: se non coincidono, la cache di Fuzzwork ha dato un blocco vecchio e si
//    riscarica al giro dopo.
// 2. Sospetti: tutti quelli con il più economico molto sotto gli altri in stazione o sotto il prezzo medio di CCP,
//    non solo i primi della classifica. I più promettenti (ISK in gioco) per primi.
// 3. Storico: letto una volta al giorno per oggetto (CCP lo aggiorna una volta al giorno), un numero massimo per
//    giro. Basta lo storico per scartare molti sospetti senza leggere gli ordini.
// 4. Ordini veri di CCP solo per chi resta, e non di nuovo se in stazione non è cambiato niente da Fuzzwork.
//    Gli errori trovati si ricontrollano a ogni giro: spariscono presto.
import {
  analizzaErrore,
  leggiStorico,
  puoEssereErrore,
  type AnalisiErrore,
  type GiornoStorico,
  type LuogoHub,
  type MotivoScarto,
  type ParametriErrori,
} from './analisiErrori.ts'
import type { OrdineBook } from './capitale.ts'

export interface RigaFuzzwork {
  buy: { max: string }
  sell: { min: string; percentile: string; volume: string; orderCount: string }
}

export interface FontiErrori {
  tipi(regione: number): Promise<number[]>
  prezziMedi(): Promise<Map<number, number>> // prezzo medio di CCP (tutto l'universo)
  riassunti(stazione: number, tipi: number[]): Promise<Record<string, RigaFuzzwork>> // Fuzzwork, una richiesta
  storia(regione: number, typeId: number): Promise<{ giorni: GiornoStorico[]; scade: number }> // [] se CCP non lo conosce
  ordini(regione: number, typeId: number): Promise<OrdineBook[]>
}

export interface ParametriRicerca extends ParametriErrori {
  storiePerGiro: number // storici nuovi letti al massimo in un giro
  ricontrolloMinuti: number // un sospetto senza novità si ricontrolla comunque dopo tanto
  scansioneMassimaMinuti: number // l'hub si riscarica comunque dopo tanto, anche se la sonda non cambia
}

export interface ContiGiro {
  scansione: boolean // riscaricato l'hub da Fuzzwork
  sospetti: number
  storieLette: number
  storieInAttesa: number // sospetti senza storico: al prossimo giro
  storieFallite: number // riprovo fra un quarto d'ora
  scartatiDalloStorico: number
  scartatiSenzaOrdini: number // il più economico non basta per un errore che valga la pena
  verificati: number // ordini letti
  invariati: number // già verificati, niente di nuovo: ordini non riletti
  errori: number
}

/** Oggetti molto scambiati in ogni hub: se non cambiano, Fuzzwork non ha dati nuovi. */
export const SONDA = [34, 35, 36, 37, 38, 39, 40, 44992]
const BLOCCO = 1000 // oggetti per richiesta a Fuzzwork
const RIPROVA_STORIA = 15 * 60_000

const firma = (r: Record<string, RigaFuzzwork>) => JSON.stringify(SONDA.map((id) => r[id] ?? null))

interface Sospetto {
  typeId: number
  minimo: number
  pezzi: number
  compratore: number
  impronta: string // cosa c'è in vendita in stazione secondo Fuzzwork
  promessa: number // ISK in gioco, per l'ordine dei controlli
}

interface Verdetto {
  impronta: string
  quando: number
  errore: AnalisiErrore | null
  motivo?: MotivoScarto
  cassa: number | null
}

async function inParallelo<T>(voci: T[], quanti: number, lavoro: (v: T) => Promise<void>) {
  let i = 0
  await Promise.all(
    Array.from({ length: Math.min(quanti, voci.length) }, async () => {
      while (i < voci.length) await lavoro(voci[i++])
    }),
  )
}

export function creaRicerca(fonti: FontiErrori, p: ParametriRicerca) {
  const storie = new Map<string, { giorni: GiornoStorico[]; scade: number }>()
  const verdetti = new Map<string, Verdetto>()
  let scansione: { hub: string; sonda: string; quando: number; ripeti: boolean; sospetti: Sospetto[] } | null = null
  let inCorso: Promise<{ errori: AnalisiErrore[]; conti: ContiGiro }> | null = null

  /** Tutto l'hub da Fuzzwork; `vecchi` se qualche blocco non ha la stessa sonda. */
  async function sospettiDellHub(hub: LuogoHub, sonda: string): Promise<{ sospetti: Sospetto[]; vecchi: boolean }> {
    const [tipi, medi] = await Promise.all([
      fonti.tipi(hub.regione),
      fonti.prezziMedi().catch(() => new Map<number, number>()), // senza, restano i sospetti della stazione
    ])
    const inSonda = new Set(SONDA)
    const altri = tipi.filter((id) => !inSonda.has(id))
    const blocchi: number[][] = []
    for (let i = 0; i < altri.length; i += BLOCCO) blocchi.push([...altri.slice(i, i + BLOCCO), ...SONDA])
    const righe: Record<string, RigaFuzzwork> = {}
    let vecchi = false
    await inParallelo(blocchi, 3, async (b) => {
      const r = await fonti.riassunti(hub.stazione, b)
      if (firma(r) !== sonda) vecchi = true
      Object.assign(righe, r)
    })
    const soglia = 1 - p.sconto
    const out: Sospetto[] = []
    for (const [id, r] of Object.entries(righe)) {
      const typeId = Number(id)
      const minimo = Number(r.sell.min)
      const percentile = Number(r.sell.percentile)
      const pezzi = Number(r.sell.volume)
      const medio = medi.get(typeId) ?? 0
      if (!(minimo > 0) || !(Number(r.sell.orderCount) >= 2)) continue
      if (minimo > soglia * percentile && minimo > soglia * medio) continue
      const compratore = Number(r.buy?.max) || 0
      out.push({
        typeId,
        minimo,
        pezzi,
        compratore,
        impronta: `${r.sell.min}|${r.sell.orderCount}|${r.sell.volume}`,
        promessa: (Math.max(percentile, medio, compratore) - minimo) * pezzi,
      })
    }
    return { sospetti: out.sort((a, b) => b.promessa - a.promessa), vecchi }
  }

  async function giro(
    hub: LuogoHub,
    tasse: { vendita: number; broker: number },
    cassa: number | null,
    adesso: number,
  ): Promise<{ errori: AnalisiErrore[]; conti: ContiGiro }> {
    const chiaveHub = `${hub.regione}:${hub.stazione}`
    const conti: ContiGiro = {
      scansione: false,
      sospetti: 0,
      storieLette: 0,
      storieInAttesa: 0,
      storieFallite: 0,
      scartatiDalloStorico: 0,
      scartatiSenzaOrdini: 0,
      verificati: 0,
      invariati: 0,
      errori: 0,
    }

    // 1. Sonda, e scansione solo se Fuzzwork ha dati nuovi
    const sonda = firma(await fonti.riassunti(hub.stazione, SONDA))
    const vale =
      scansione !== null &&
      scansione.hub === chiaveHub &&
      scansione.sonda === sonda &&
      !scansione.ripeti &&
      adesso - scansione.quando < p.scansioneMassimaMinuti * 60_000
    if (!vale) {
      const { sospetti, vecchi } = await sospettiDellHub(hub, sonda)
      scansione = { hub: chiaveHub, sonda, quando: adesso, ripeti: vecchi, sospetti }
      conti.scansione = true
    }
    const sospetti = scansione!.sospetti
    conti.sospetti = sospetti.length

    // 2. Storici mancanti o scaduti: i più promettenti per primi, al massimo tanti per giro
    const chiaveStoria = (typeId: number) => `${hub.regione}:${typeId}`
    for (const [k, v] of storie) if (v.scade <= adesso) storie.delete(k)
    const daLeggere = sospetti.filter((s) => !storie.has(chiaveStoria(s.typeId)))
    const ora = daLeggere.slice(0, p.storiePerGiro)
    conti.storieInAttesa = daLeggere.length - ora.length
    await inParallelo(ora, 6, async (s) => {
      try {
        const st = await fonti.storia(hub.regione, s.typeId)
        const da = new Date(adesso - 10 * 86_400_000).toISOString().slice(0, 10)
        storie.set(chiaveStoria(s.typeId), { giorni: st.giorni.filter((g) => g.date >= da), scade: st.scade }) // basta l'ultima settimana
        conti.storieLette++
      } catch {
        storie.set(chiaveStoria(s.typeId), { giorni: [], scade: adesso + RIPROVA_STORIA }) // non insisto: riprovo più tardi
        conti.storieFallite++
      }
    })

    // 3. Scarti con il solo storico e con il prezzo più basso di Fuzzwork
    const daVerificare: Sospetto[] = []
    for (const s of sospetti) {
      const st = storie.get(chiaveStoria(s.typeId))
      if (!st) continue
      const esito = leggiStorico(st.giorni, adesso, p)
      if ('motivo' in esito) conti.scartatiDalloStorico++
      else if (!puoEssereErrore(s.minimo, s.pezzi, s.compratore, esito.riassunto, p, tasse, cassa)) conti.scartatiSenzaOrdini++
      else daVerificare.push(s)
    }

    // 4. Ordini veri, se c'è qualcosa di nuovo
    const chiave = (typeId: number) => `${chiaveHub}:${typeId}`
    const errori: AnalisiErrore[] = []
    const nuovi = daVerificare.filter((s) => {
      const v = verdetti.get(chiave(s.typeId))
      const piuCassa = (cassa ?? Infinity) > (v?.cassa ?? Infinity)
      const invariato =
        v !== undefined &&
        !v.errore &&
        v.impronta === s.impronta &&
        adesso - v.quando < p.ricontrolloMinuti * 60_000 &&
        !((v.motivo === 'senza-cassa' || v.motivo === 'guadagno-basso') && piuCassa)
      if (invariato) conti.invariati++
      return !invariato
    })
    await inParallelo(nuovi, 4, async (s) => {
      try {
        const ordini = await fonti.ordini(hub.regione, s.typeId)
        conti.verificati++
        const esito = analizzaErrore(
          { typeId: s.typeId, hub, ordini, storia: storie.get(chiaveStoria(s.typeId))!.giorni, tasse, cassa, adesso },
          p,
        )
        const errore = 'errore' in esito ? esito.errore : null
        verdetti.set(chiave(s.typeId), { impronta: s.impronta, quando: adesso, errore, motivo: 'motivo' in esito ? esito.motivo : undefined, cassa })
        if (errore) errori.push(errore)
      } catch {
        // Un oggetto che non risponde non ferma gli altri: riprovo al giro dopo. Un errore già trovato resta
        // com'era (sparire e tornare farebbe arrivare di nuovo l'avviso)
        const prima = verdetti.get(chiave(s.typeId))
        if (prima?.errore) errori.push(prima.errore)
        else verdetti.delete(chiave(s.typeId))
      }
    })

    // I verdetti di chi non è più sospetto non servono
    const ancora = new Set(sospetti.map((s) => chiave(s.typeId)))
    for (const k of verdetti.keys()) if (!ancora.has(k)) verdetti.delete(k)
    conti.errori = errori.length
    return { errori, conti }
  }

  return {
    /** Un giro di ricerca. Se ne è già in corso uno, si aspetta quello. */
    giro(hub: LuogoHub, tasse: { vendita: number; broker: number }, cassa: number | null, adesso = Date.now()) {
      if (!inCorso)
        inCorso = giro(hub, tasse, cassa, adesso).finally(() => {
          inCorso = null
        })
      return inCorso
    },
  }
}
