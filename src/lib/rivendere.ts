// «Dall'acquisto alla vendita»: riconosce quando un tuo ordine di acquisto si riempie
// e prepara l'ordine di vendita (prezzo giusto e quantità). Mettere l'ordine lo fai tu nel gioco.
//
// Come lo capisce: a ogni controllo degli ordini salva quanti pezzi mancano a ogni acquisto.
// Se al controllo dopo ne mancano meno, la differenza è arrivata nel tuo hangar.
// Se l'ordine è sparito prima di scadere, guarda lo storico degli ordini: annullato o riempito.
import { useEffect, useState } from 'react'
import { AUTOMAZIONE } from '../config'
import { esiGet } from './esi'
import { migliorVenditaAltrui, type OrdineAnalizzato } from './mercato'
import { prezzoSotto } from './prezzi'

export interface DaRivendere {
  id: string // oggetto e luogo
  typeId: number
  nome: string
  pezzi: number
  luogoId: number
  regioneId: number
  luogo: string
  prezzoAcquisto: number
  quando: number // ultimo riempimento
  prezzoVendita: number | null // appena sotto il venditore più economico; null se nessuno vende lì
  venditeGiaAperte: number[] // i tuoi ordini di vendita di questo oggetto che c'erano già
}

interface Foto {
  rimanenti: number
  typeId: number
  nome: string
  luogoId: number
  regioneId: number
  luogo: string
  prezzo: number
  scadenza: number
}

interface StoricoEsi {
  order_id: number
  volume_remain: number
  state: 'cancelled' | 'expired'
  is_buy_order?: boolean
}

/** Un ordine di acquisto che si è riempito (del tutto o in parte) fra due controlli. */
export interface Riempimento {
  quando: number
  ordineId: string
  typeId: number
  nome: string
  pezzi: number
  prezzo: number
  luogo: string
  completo: boolean // l'ordine è finito: non manca più niente
}

const CHIAVE_FOTO = 'ta.acquisti-aperti'
const CHIAVE_LISTA = 'ta.da-rivendere'
const CHIAVE_RIEMPITI = 'ta.riempimenti'
const CHIAVE_VISTI = 'ta.riempimenti-visti'
const RIEMPITI_GIORNI = 30

const ascoltatori = new Set<() => void>()
const avvisaTutti = () => ascoltatori.forEach((f) => f())

function leggi<T>(chiave: string, vuoto: T): T {
  try {
    const v = localStorage.getItem(chiave)
    return v ? (JSON.parse(v) as T) : vuoto
  } catch {
    return vuoto
  }
}
function scrivi(chiave: string, v: unknown): void {
  try {
    localStorage.setItem(chiave, JSON.stringify(v))
  } catch {
    /* memoria non disponibile */
  }
}

export const leggiDaRivendere = () => leggi<DaRivendere[]>(CHIAVE_LISTA, [])
export const leggiRiempimenti = () => leggi<Riempimento[]>(CHIAVE_RIEMPITI, [])
/** Fino a quando hai già visto i riempimenti (millisecondi). */
export const vistiFinoA = () => leggi<number>(CHIAVE_VISTI, 0)

/** Hai aperto la scheda «Acquisti»: i riempimenti di adesso non sono più nuovi. */
export function segnaVistiRiempimenti(): void {
  scrivi(CHIAVE_VISTI, Date.now())
  avvisaTutti()
}

/** «L'ho messo in vendita»: toglie l'oggetto dalla lista. */
export function segnaRivenduto(id: string): DaRivendere[] {
  const lista = leggiDaRivendere().filter((x) => x.id !== id)
  scrivi(CHIAVE_LISTA, lista)
  avvisaTutti()
  return lista
}

/** Acquisti da rivendere, riempimenti e quanti sono nuovi: si aggiornano da soli a ogni controllo. */
export function useAcquisti() {
  const leggiTutto = () => {
    const visti = vistiFinoA()
    const riempimenti = leggiRiempimenti()
    return { daRivendere: leggiDaRivendere(), riempimenti, nuovi: riempimenti.filter((r) => r.quando > visti).length }
  }
  const [v, setV] = useState(leggiTutto)
  useEffect(() => {
    const f = () => setV(leggiTutto())
    ascoltatori.add(f)
    f()
    return () => {
      ascoltatori.delete(f)
    }
  }, [])
  return v
}

/**
 * Confronta gli ordini di adesso con quelli del controllo precedente.
 * Restituisce la lista aggiornata e gli acquisti appena riempiti (per l'avviso).
 */
export async function controllaAcquisti(
  characterId: number,
  ordini: OrdineAnalizzato[],
): Promise<{ lista: DaRivendere[]; nuovi: DaRivendere[]; riempiti: Riempimento[] }> {
  const adesso = Date.now()
  const prima = leggi<Record<string, Foto> | null>(CHIAVE_FOTO, null)
  const acquisti = ordini.filter((o) => o.acquisto)
  const foto: Record<string, Foto> = {}
  acquisti.forEach((o) => {
    foto[o.id] = {
      rimanenti: o.rimanenti,
      typeId: o.typeId,
      nome: o.nome,
      luogoId: o.luogoId,
      regioneId: o.regioneId,
      luogo: o.luogo,
      prezzo: o.prezzo,
      scadenza: o.scadenza.getTime(),
    }
  })

  // Pezzi arrivati per ogni ordine
  const arrivati: { id: string; f: Foto; pezzi: number; completo: boolean }[] = []
  if (prima) {
    const spariti: [string, Foto][] = []
    for (const [id, f] of Object.entries(prima)) {
      const ora = foto[id]
      if (ora) {
        if (ora.rimanenti < f.rimanenti) arrivati.push({ id, f, pezzi: f.rimanenti - ora.rimanenti, completo: false })
      } else if (f.scadenza > adesso) spariti.push([id, f])
    }
    if (spariti.length) {
      let storico: StoricoEsi[] = []
      try {
        storico = await esiGet<StoricoEsi[]>(`/characters/${characterId}/orders/history`, true)
      } catch {
        /* storico non disponibile: considero riempiti gli ordini spariti prima della scadenza */
      }
      for (const [id, f] of spariti) {
        const h = storico.find((x) => String(x.order_id) === id)
        const pezzi = h ? f.rimanenti - h.volume_remain : f.rimanenti
        if (pezzi > 0) arrivati.push({ id, f, pezzi, completo: !h || h.volume_remain === 0 })
      }
    }
  }
  scrivi(CHIAVE_FOTO, foto)

  // Registro dei riempimenti, per la scheda «Acquisti» (ultimi 30 giorni)
  const nuoviRiempimenti: Riempimento[] = arrivati.map(({ id, f, pezzi, completo }) => ({
    quando: adesso,
    ordineId: id,
    typeId: f.typeId,
    nome: f.nome,
    pezzi,
    prezzo: f.prezzo,
    luogo: f.luogo,
    completo,
  }))
  if (nuoviRiempimenti.length)
    scrivi(
      CHIAVE_RIEMPITI,
      [...nuoviRiempimenti, ...leggiRiempimenti()].filter((r) => adesso - r.quando < RIEMPITI_GIORNI * 86_400_000).slice(0, 500),
    )

  // Unisco agli acquisti già da rivendere (stesso oggetto nello stesso luogo)
  const vendite = ordini.filter((o) => !o.acquisto)
  const venditeDi = (typeId: number, luogoId: number) =>
    vendite.filter((v) => v.typeId === typeId && v.luogoId === luogoId).map((v) => v.id)
  let lista = leggiDaRivendere()
  const nuovi: DaRivendere[] = []
  for (const { f, pezzi } of arrivati) {
    const id = `${f.typeId}:${f.luogoId}`
    const c = lista.find((x) => x.id === id)
    if (c) {
      c.prezzoAcquisto = (c.prezzoAcquisto * c.pezzi + f.prezzo * pezzi) / (c.pezzi + pezzi)
      c.pezzi += pezzi
      c.quando = adesso
      c.venditeGiaAperte = venditeDi(f.typeId, f.luogoId)
      nuovi.push(c)
    } else {
      const d: DaRivendere = {
        id,
        typeId: f.typeId,
        nome: f.nome,
        pezzi,
        luogoId: f.luogoId,
        regioneId: f.regioneId,
        luogo: f.luogo,
        prezzoAcquisto: f.prezzo,
        quando: adesso,
        prezzoVendita: null,
        venditeGiaAperte: venditeDi(f.typeId, f.luogoId),
      }
      lista.push(d)
      nuovi.push(d)
    }
  }

  // Esce dalla lista quando compare un tuo ordine di vendita nuovo per quell'oggetto lì, o dopo qualche giorno
  lista = lista.filter(
    (x) =>
      adesso - x.quando < AUTOMAZIONE.rivendereGiorni * 86_400_000 &&
      !venditeDi(x.typeId, x.luogoId).some((id) => !(x.venditeGiaAperte ?? []).includes(id)),
  )

  // Prezzo di vendita di adesso: appena sotto il venditore più economico
  const miei = new Set(ordini.map((o) => o.id))
  await Promise.all(
    lista.map(async (x) => {
      try {
        const migliore = await migliorVenditaAltrui(x.regioneId, x.luogoId, x.typeId, miei)
        x.prezzoVendita = migliore === null ? null : prezzoSotto(migliore)
      } catch {
        /* resta il prezzo del controllo precedente */
      }
    }),
  )
  scrivi(CHIAVE_LISTA, lista)
  avvisaTutti()
  return { lista, nuovi, riempiti: nuoviRiempimenti }
}
