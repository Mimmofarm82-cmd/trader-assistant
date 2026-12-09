// Popup persistenti: quando un tuo ordine di acquisto o di vendita si riempie, anche in parte,
// compare un riquadro che resta finché non premi «OK» (anche se ricarichi la pagina) e una
// notifica di Windows che resta finché non la chiudi. Tutto resta in questo browser.
import { useEffect, useState } from 'react'
import { APPRENDIMENTO } from '../config'
import { contabilitaDi, costoProssimiPezzi } from './contabilita'
import { formattaIsk, formattaNumero } from './esi'
import { t } from './lingua'
import type { OrdineAnalizzato } from './mercato'
import { coperturaSalvata, transazioniSalvate, type Transazione } from './profitti'
import { profittoVendita } from './riassuntoProfitto'
import {
  idEvento,
  idVerifica,
  riconciliaSparito,
  transazioniDellOrdine,
  type OrdineSparito,
  type OrdineVicino,
} from './riconciliaOrdini'
import { leggiStoricoOrdini, soloNuovi } from './storicoOrdini'

export interface PopupOrdine {
  id: string
  quando: number
  // «verifica»: l'ordine non c'è più ma CCP non conferma quanti pezzi sono passati di mano
  tipo: 'acquisto' | 'vendita' | 'verifica'
  typeId: number
  nome: string
  pezzi: number // per «verifica»: i pezzi rimasti che nessuno conferma
  prezzo: number
  luogo: string
  completo: boolean // non resta niente da vendere o comprare (tutti i pezzi passati di mano)
  // Solo vendite: profitto STIMATO dei pezzi venduti (tasse attuali, costo FIFO). null = prezzo
  // d'acquisto non documentato per tutti i pezzi (mai zero). Assente negli altri popup.
  profitto?: number | null
  acquisto?: boolean // solo «verifica»: era un ordine d'acquisto
}

interface FotoVendita {
  rimanenti: number
  typeId: number
  nome: string
  luogo: string
  luogoId?: number // assente nelle foto delle versioni precedenti
  prezzo: number
  scadenza: number
  vistoIl?: number // ms: l'ultima volta che l'ho visto aperto (o fin dove so com'è andata)
  sparitoDa?: number // sparito dall'elenco: aspetto lo storico di CCP per sapere se è venduto o annullato
}

const CHIAVE_POPUP = 'ta.popup-ordini'
const CHIAVE_VENDITE = 'ta.vendite-aperte'
const MASSIMI = 50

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
 * Profitto stimato di `pezzi` venduti a `prezzo`: costo FIFO dei pezzi in magazzino quando ho visto
 * l'ordine l'ultima volta (le vendite successive potrebbero essere proprio questa). null se gli
 * acquisti documentati non coprono tutti i pezzi.
 */
export function profittoStimato(
  transazioni: Transazione[],
  typeId: number,
  pezzi: number,
  prezzo: number,
  primaDi: number | undefined,
  tasse: { vendita: number; broker: number },
): number | null {
  const limite = primaDi === undefined ? null : new Date(primaDi).toISOString()
  const fino = limite === null ? transazioni : transazioni.filter((x) => x.is_buy || x.date <= limite)
  const { costo, coperti } = costoProssimiPezzi(contabilitaDi(fino), typeId, pezzi)
  return coperti < pezzi ? null : profittoVendita(pezzi, prezzo, costo / pezzi, tasse)
}

/** Avviso «da verificare» per un ordine sparito di cui CCP non conferma i pezzi. */
export const popupVerifica = (
  ordine: number | string,
  f: { typeId: number; nome: string; rimanenti: number; prezzo: number; luogo: string },
  acquisto: boolean,
  quando: number,
): PopupOrdine => ({
  id: idVerifica(ordine),
  quando,
  tipo: 'verifica',
  typeId: f.typeId,
  nome: f.nome,
  pezzi: f.rimanenti,
  prezzo: f.prezzo,
  luogo: f.luogo,
  completo: true,
  acquisto,
})

/**
 * Confronta i tuoi ordini di vendita con quelli del controllo precedente: restituisce le vendite
 * confermate (pezzi venduti per ordine) e gli avvisi «da verificare», ognuno una volta sola.
 * Gli ordini spariti (anche scaduti) passano dalla riconciliazione comune (riconciliaOrdini.ts):
 * senza storico di CCP o transazioni che lo dimostrino, il tempo che passa non crea vendite.
 */
export async function controllaVendite(
  characterId: number,
  ordini: OrdineAnalizzato[],
  tasse: { vendita: number; broker: number } | null = null,
): Promise<PopupOrdine[]> {
  const adesso = Date.now()
  let transazioni: Transazione[] | null = null
  const tr = () => (transazioni ??= transazioniSalvate())
  const prima = leggi<Record<string, FotoVendita> | null>(CHIAVE_VENDITE, null)
  const foto: Record<string, FotoVendita> = {}
  for (const o of ordini.filter((x) => !x.acquisto))
    foto[o.id] = {
      rimanenti: o.rimanenti,
      typeId: o.typeId,
      nome: o.nome,
      luogo: o.luogo,
      luogoId: o.luogoId,
      prezzo: o.prezzo,
      scadenza: o.scadenza.getTime(),
      vistoIl: adesso,
    }

  const vendite: PopupOrdine[] = []
  const vendita = (id: string, f: FotoVendita, pezzi: number, rimanentiDopo: number, completo: boolean) =>
    vendite.push({
      id: idEvento('v', id, rimanentiDopo),
      quando: adesso,
      tipo: 'vendita',
      typeId: f.typeId,
      nome: f.nome,
      pezzi,
      prezzo: f.prezzo,
      luogo: f.luogo,
      completo,
      profitto: tasse ? profittoStimato(tr(), f.typeId, pezzi, f.prezzo, f.vistoIl, tasse) : null,
    })

  if (prima) {
    const spariti: [string, FotoVendita][] = []
    for (const [id, f] of Object.entries(prima)) {
      const ora = foto[id]
      if (ora) {
        if (ora.rimanenti < f.rimanenti) vendita(id, f, f.rimanenti - ora.rimanenti, ora.rimanenti, false)
      } else spariti.push([id, { ...f, sparitoDa: f.sparitoDa ?? adesso }]) // anche se scaduto: può aver venduto in parte
    }
    if (spariti.length) {
      const storico = await leggiStoricoOrdini(characterId)
      const vicini: OrdineVicino[] = [
        ...Object.entries(foto).map(([id, f]) => ({ id: Number(id), typeId: f.typeId, luogoId: f.luogoId, acquisto: false })),
        ...spariti.map(([id, f]) => ({ id: Number(id), typeId: f.typeId, luogoId: f.luogoId, acquisto: false, fine: f.sparitoDa })),
      ]
      const usate = new Set<number>()
      for (const [id, f] of spariti) {
        const x: OrdineSparito = {
          id: Number(id),
          typeId: f.typeId,
          luogoId: f.luogoId,
          acquisto: false,
          rimanenti: f.rimanenti,
          vistoIl: f.vistoIl,
          sparitoDa: f.sparitoDa!,
        }
        const r = riconciliaSparito(
          x,
          storico,
          () => transazioniDellOrdine(x, vicini, tr(), usate, coperturaSalvata().transazioni),
          adesso,
          APPRENDIMENTO,
        )
        r.ids.forEach((n) => usate.add(n))
        // «Completata» solo se non resta niente: un ordine scaduto o annullato con pezzi rimasti è venduto in parte
        if (r.pezzi > 0) vendita(id, f, r.pezzi, r.rimanenti, r.stato === 'completato')
        if (r.stato === 'in-verifica')
          foto[id] = { ...f, rimanenti: r.rimanenti, vistoIl: r.ultima ?? f.vistoIl } // lo tengo finché CCP non conferma
        else if (r.stato === 'non-confermato' && r.rimanenti > 0)
          vendite.push(popupVerifica(id, { ...f, rimanenti: r.rimanenti }, false, adesso))
      }
    }
  }
  scrivi(CHIAVE_VENDITE, foto)
  return soloNuovi(vendite, (p) => p.id, adesso)
}

/** Titolo del popup e della notifica. */
export function titoloPopup(p: PopupOrdine): string {
  if (p.tipo === 'verifica') return t('Ordine chiuso: da verificare')
  if (p.tipo === 'acquisto') return p.completo ? t('Acquisto completato') : t('Acquisto in parte')
  return p.completo ? t('Vendita completata') : t('Vendita in parte')
}

/** «1.000 × Nocxium a 889,80 ISK = 889.800,00 ISK · Jita IV - …», e per le vendite il profitto. */
export function testoPopup(p: PopupOrdine, conProfitto = true): string {
  if (p.tipo === 'verifica')
    return t('{nome} · {luogo}: l’ordine non c’è più, ma CCP non conferma quanti dei {pezzi} pezzi rimasti sono passati di mano. Controlla nel gioco: qui non li conto né venduti né comprati.', {
      nome: p.nome,
      luogo: p.luogo,
      pezzi: formattaNumero(p.pezzi),
    })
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
  return t('Profitto stimato: {isk} (tasse attuali, costo dei pezzi comprati per primi)', { isk: (p.profitto > 0 ? '+' : '') + formattaIsk(p.profitto) })
}
