// Popup persistenti: quando un tuo ordine di acquisto o di vendita si riempie, anche in parte,
// compare un riquadro che resta finché non premi «OK» (anche se ricarichi la pagina) e una
// notifica di Windows che resta finché non la chiudi. Tutto resta in questo browser.
import { useEffect, useState } from 'react'
import { esiGet, formattaIsk, formattaNumero } from './esi'
import { t } from './lingua'
import type { OrdineAnalizzato } from './mercato'
import { transazioniSalvate } from './profitti'
import { costoMedioPerOggetto, profittoVendita } from './riassuntoProfitto'

export interface PopupOrdine {
  id: string
  quando: number
  tipo: 'acquisto' | 'vendita'
  typeId: number
  nome: string
  pezzi: number
  prezzo: number
  luogo: string
  completo: boolean // l'ordine è finito
  // Solo vendite: profitto stimato dei pezzi venduti. null = prezzo d'acquisto non noto (mai zero).
  // Assente nei popup degli acquisti e in quelli salvati prima di questa funzione.
  profitto?: number | null
}


interface FotoVendita {
  rimanenti: number
  typeId: number
  nome: string
  luogo: string
  prezzo: number
  scadenza: number
  sparitoDa?: number // sparito dall'elenco: aspetto lo storico di CCP per sapere se è venduto o annullato
}

interface StoricoEsi {
  order_id: number
  volume_remain: number
  state: 'cancelled' | 'expired'
}

const CHIAVE_POPUP = 'ta.popup-ordini'
const CHIAVE_VENDITE = 'ta.vendite-aperte'
const MASSIMI = 50
// Lo storico degli ordini di CCP si aggiorna ogni ora: se un ordine sparito non compare
// entro 2 ore lo considero venduto.
const ATTESA_STORICO = 2 * 3_600_000

const ascoltatori = new Set<() => void>()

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

export const leggiPopup = () => leggi<PopupOrdine[]>(CHIAVE_POPUP, [])

function salvaPopup(lista: PopupOrdine[]): void {
  scrivi(CHIAVE_POPUP, lista.slice(-MASSIMI))
  ascoltatori.forEach((f) => f())
}

/** Aggiunge i popup nuovi; restituisce quelli aggiunti davvero (niente doppioni). */
export function aggiungiPopup(nuovi: PopupOrdine[]): PopupOrdine[] {
  const lista = leggiPopup()
  const ci = new Set(lista.map((p) => p.id))
  const davvero = nuovi.filter((p) => !ci.has(p.id))
  if (davvero.length) salvaPopup([...lista, ...davvero])
  return davvero
}

export const chiudiPopup = (id: string) => salvaPopup(leggiPopup().filter((p) => p.id !== id))
export const chiudiTuttiPopup = () => salvaPopup([])

export function usePopupOrdini(): PopupOrdine[] {
  const [v, setV] = useState(leggiPopup)
  useEffect(() => {
    const f = () => setV(leggiPopup())
    ascoltatori.add(f)
    // Un'altra scheda del browser ha chiuso o aggiunto un popup
    const altraScheda = (e: StorageEvent) => e.key === CHIAVE_POPUP && f()
    window.addEventListener('storage', altraScheda)
    f()
    return () => {
      ascoltatori.delete(f)
      window.removeEventListener('storage', altraScheda)
    }
  }, [])
  return v
}

/**
 * Confronta i tuoi ordini di vendita con quelli del controllo precedente:
 * restituisce le vendite avvenute (pezzi venduti per ordine).
 */
export async function controllaVendite(
  characterId: number,
  ordini: OrdineAnalizzato[],
  tasse: { vendita: number; broker: number } | null = null,
): Promise<PopupOrdine[]> {
  const adesso = Date.now()
  // Il costo medio si legge solo se serve (c'è stata una vendita) e una volta sola
  let costi: Map<number, number> | null = null
  const costoDi = (typeId: number) => (costi ??= costoMedioPerOggetto(transazioniSalvate())).get(typeId)
  const prima = leggi<Record<string, FotoVendita> | null>(CHIAVE_VENDITE, null)
  const foto: Record<string, FotoVendita> = {}
  for (const o of ordini.filter((x) => !x.acquisto))
    foto[o.id] = {
      rimanenti: o.rimanenti,
      typeId: o.typeId,
      nome: o.nome,
      luogo: o.luogo,
      prezzo: o.prezzo,
      scadenza: o.scadenza.getTime(),
    }

  const vendite: PopupOrdine[] = []
  const vendita = (id: string, f: FotoVendita, pezzi: number, completo: boolean) =>
    vendite.push({
      id: `v:${id}:${f.rimanenti - pezzi}`,
      quando: adesso,
      tipo: 'vendita',
      typeId: f.typeId,
      nome: f.nome,
      pezzi,
      prezzo: f.prezzo,
      luogo: f.luogo,
      completo,
      profitto: tasse ? profittoVendita(pezzi, f.prezzo, costoDi(f.typeId), tasse) : null,
    })

  if (prima) {
    const spariti: [string, FotoVendita][] = []
    for (const [id, f] of Object.entries(prima)) {
      const ora = foto[id]
      if (ora) {
        if (ora.rimanenti < f.rimanenti) vendita(id, f, f.rimanenti - ora.rimanenti, false)
      } else if (f.scadenza > adesso) spariti.push([id, { ...f, sparitoDa: f.sparitoDa ?? adesso }])
    }
    if (spariti.length) {
      let storico: StoricoEsi[] | null = null
      try {
        storico = await esiGet<StoricoEsi[]>(`/characters/${characterId}/orders/history`, true)
      } catch {
        /* riprovo al prossimo controllo */
      }
      for (const [id, f] of spariti) {
        const h = storico?.find((x) => String(x.order_id) === id)
        if (h) {
          // Nello storico: venduti i pezzi che mancano (un ordine annullato può essere venduto in parte)
          const pezzi = f.rimanenti - h.volume_remain
          if (pezzi > 0) vendita(id, f, pezzi, h.volume_remain === 0)
        } else if (adesso - f.sparitoDa! > ATTESA_STORICO) vendita(id, f, f.rimanenti, true)
        else foto[id] = f // lo tengo da parte finché CCP non aggiorna lo storico
      }
    }
  }
  scrivi(CHIAVE_VENDITE, foto)
  return vendite
}

/** Titolo del popup e della notifica. */
export function titoloPopup(p: PopupOrdine): string {
  if (p.tipo === 'acquisto') return p.completo ? t('Acquisto completato') : t('Acquisto in parte')
  return p.completo ? t('Vendita completata') : t('Vendita in parte')
}

/** «1.000 × Nocxium a 889,80 ISK = 889.800,00 ISK · Jita IV - …», e per le vendite il profitto. */
export function testoPopup(p: PopupOrdine, conProfitto = true): string {
  const base = t('{pezzi} × {nome} a {prezzo} = {totale} · {luogo}', {
    pezzi: formattaNumero(p.pezzi),
    nome: p.nome,
    prezzo: formattaIsk(p.prezzo),
    totale: formattaIsk(p.pezzi * p.prezzo),
    luogo: p.luogo,
  })
  const profitto = conProfitto ? testoProfitto(p) : ''
  return profitto ? `${base}
${profitto}` : base
}

/** «Profitto: +1.234.567,00 ISK (dopo tasse e commissioni)» oppure perché non lo so. Vuoto per gli acquisti. */
export function testoProfitto(p: PopupOrdine): string {
  if (p.tipo !== 'vendita' || p.profitto === undefined) return ''
  if (p.profitto === null) return t('Profitto: non lo so, manca il prezzo a cui l’hai comprato')
  return t('Profitto: {isk} (dopo tasse e commissioni)', { isk: (p.profitto > 0 ? '+' : '') + formattaIsk(p.profitto) })
}
