// Oggetti preferiti: una lista che segui, con il guadagno di oggi e un avviso quando
// il margine supera la soglia che scegli. Salvata solo in questo browser.
import { useEffect, useState } from 'react'
import type { Hub } from '../config'
import { esiGet, esiPost } from './esi'
import { t } from './lingua'
import { prezzoSopra, prezzoSotto } from './prezzi'
import type { Tasse } from './tasse'
import { segnalaScrittura } from './spazio'

const CHIAVE = 'ta.preferiti' // localStorage

export interface Preferiti {
  ids: number[]
  soglia: number // margine netto minimo per l'avviso, in frazione (0.1 = 10%)
}

function leggi(): Preferiti {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE) ?? '{}')
    return {
      ids: Array.isArray(v.ids) ? v.ids.filter((x: unknown) => typeof x === 'number') : [],
      soglia: typeof v.soglia === 'number' ? v.soglia : 0.1,
    }
  } catch {
    return { ids: [], soglia: 0.1 }
  }
}

let attuali = leggi()
const ascoltatori = new Set<(p: Preferiti) => void>()

export function cambiaPreferiti(modifica: Partial<Preferiti>) {
  attuali = { ...attuali, ...modifica }
  try {
    localStorage.setItem(CHIAVE, JSON.stringify(attuali))
  } catch (e) {
    segnalaScrittura(CHIAVE, e)
  }
  ascoltatori.forEach((f) => f(attuali))
}

export const leggiPreferiti = () => attuali

export function aggiungiPreferito(id: number) {
  if (!attuali.ids.includes(id)) cambiaPreferiti({ ids: [...attuali.ids, id] })
}

export function togliPreferito(id: number) {
  cambiaPreferiti({ ids: attuali.ids.filter((x) => x !== id) })
}

export function usePreferiti(): Preferiti {
  const [p, setP] = useState(attuali)
  useEffect(() => {
    ascoltatori.add(setP)
    return () => {
      ascoltatori.delete(setP)
    }
  }, [])
  return p
}

/** Trova un oggetto dal nome esatto (come nel gioco, maiuscole a parte). */
export async function cercaOggetto(nome: string): Promise<{ id: number; nome: string }> {
  const r = await esiPost<{ inventory_types?: { id: number; name: string }[] }>('/universe/ids', [nome.trim()])
  const o = r?.inventory_types?.[0]
  if (!o) throw new Error(t('Non trovo «{nome}». Scrivi il nome esatto come nel gioco, in inglese (es. Tritanium).', { nome }))
  return { id: o.id, nome: o.name }
}

export interface Quotazione {
  typeId: number
  nome: string
  acquisto: number | null // prezzo a cui mettere l'ordine di acquisto
  vendita: number | null // prezzo a cui mettere l'ordine di vendita
  guadagno: number | null // netto per pezzo, tasse incluse
  margine: number | null
  volumeGiornaliero: number | null // media 30 giorni nella regione
}

interface Lato {
  max: string
  min: string
}

export async function quotazioni(hub: Hub, ids: number[], tasse: Tasse): Promise<Quotazione[]> {
  if (!ids.length) return []
  const [prezzi, nomi, volumi] = await Promise.all([
    fetch(`https://market.fuzzwork.co.uk/aggregates/?station=${hub.stazione}&types=${ids.join(',')}`).then((r) => {
      if (!r.ok) throw new Error(t('Il servizio prezzi (Fuzzwork) ha risposto {stato}', { stato: r.status }))
      return r.json() as Promise<Record<string, { buy: Lato; sell: Lato }>>
    }),
    esiPost<{ id: number; name: string }[]>('/universe/names', ids),
    Promise.all(
      ids.map((id) =>
        esiGet<{ date: string; volume: number }[]>(`/markets/${hub.regione}/history?type_id=${id}`)
          .then((s) => {
            const ultimi = s.slice(-30)
            return ultimi.length ? ultimi.reduce((a, g) => a + g.volume, 0) / 30 : 0
          })
          .catch(() => null),
      ),
    ),
  ])
  const nome = new Map(nomi.map((n) => [n.id, n.name]))
  return ids.map((id, i) => {
    const p = prezzi[id]
    const maxAcq = Number(p?.buy.max)
    const minVen = Number(p?.sell.min)
    const acquisto = maxAcq > 0 ? prezzoSopra(maxAcq) : null
    const vendita = minVen > 0 ? prezzoSotto(minVen) : null
    let guadagno: number | null = null
    let margine: number | null = null
    if (acquisto && vendita) {
      const costo = acquisto * (1 + tasse.broker)
      guadagno = vendita * (1 - tasse.broker - tasse.vendita) - costo
      margine = guadagno / costo
    }
    return { typeId: id, nome: nome.get(id) ?? String(id), acquisto, vendita, guadagno, margine, volumeGiornaliero: volumi[i] }
  })
}
