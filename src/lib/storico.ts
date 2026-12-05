// Storico prezzi di un oggetto (ultimi 90 giorni, da CCP) e conti del calcolatore veloce.
import type { Hub } from '../config'
import { esiGet } from './esi'
import { prezziFuzzwork } from './magazzino'
import type { GiornoStorico } from './rischi'
import type { Tasse } from './tasse'

export const GIORNI_STORICO = 90

export interface Storico {
  giorni: GiornoStorico[]
  acquisto: number | null // miglior ordine di acquisto adesso
  vendita: number | null // miglior ordine di vendita adesso
  media: number | null // prezzo medio dei 90 giorni
  minimo: number | null
  massimo: number | null
  volumeGiornaliero: number | null
  variazione7: number // ultimi 7 giorni contro i 7 prima
  posizione: 'basso' | 'medio' | 'alto' | null // il prezzo di vendita di oggi rispetto ai 90 giorni
}

const percentile = (v: number[], p: number) => {
  const s = [...v].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))]
}

export async function caricaStorico(hub: Hub, typeId: number): Promise<Storico> {
  const [storia, prezzi] = await Promise.all([
    esiGet<{ date: string; volume: number; average: number; highest: number; lowest: number }[]>(
      `/markets/${hub.regione}/history?type_id=${typeId}`,
    ),
    prezziFuzzwork(hub.stazione, [typeId]),
  ])
  const da = new Date(Date.now() - GIORNI_STORICO * 86_400_000).toISOString().slice(0, 10)
  const giorni: GiornoStorico[] = storia
    .filter((g) => g.date >= da)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((g) => ({ data: g.date, media: g.average, alto: g.highest, basso: g.lowest, volume: g.volume }))
  const p = prezzi[typeId]
  const acquisto = Number(p?.buy.max) || null
  const vendita = Number(p?.sell.min) || null

  const medie = giorni.map((g) => g.media)
  const pezzi = giorni.reduce((s, g) => s + g.volume, 0)
  const media = pezzi ? giorni.reduce((s, g) => s + g.media * g.volume, 0) / pezzi : null
  const mediaDi = (l: GiornoStorico[]) => (l.length ? l.reduce((s, g) => s + g.media, 0) / l.length : 0)
  const ultimi = mediaDi(giorni.slice(-7))
  const prima = mediaDi(giorni.slice(-14, -7))
  let posizione: Storico['posizione'] = null
  if (vendita !== null && medie.length >= 10) {
    posizione = vendita < percentile(medie, 0.25) ? 'basso' : vendita > percentile(medie, 0.75) ? 'alto' : 'medio'
  }
  return {
    giorni,
    acquisto,
    vendita,
    media,
    minimo: medie.length ? Math.min(...medie) : null,
    massimo: medie.length ? Math.max(...medie) : null,
    volumeGiornaliero: giorni.length ? pezzi / GIORNI_STORICO : null,
    variazione7: prima ? ultimi / prima - 1 : 0,
    posizione,
  }
}

export type Modo = 'ordine' | 'subito'

export interface Conto {
  costo: number // a pezzo, commissione compresa
  incasso: number // a pezzo, tasse tolte
  guadagno: number // a pezzo
  totale: number
  margine: number // guadagno / costo
  pareggio: number // prezzo di vendita sotto cui perdi
  tassePagate: number // totale di commissioni e tasse
}

/**
 * Compri con un ordine (paghi la commissione) o subito dagli ordini di vendita (niente commissione);
 * vendi con un ordine (commissione + tassa) o subito agli ordini di acquisto (solo la tassa).
 */
export function conto(acquisto: number, vendita: number, quantita: number, tasse: Tasse, comeCompri: Modo, comeVendi: Modo): Conto {
  const costo = acquisto * (comeCompri === 'ordine' ? 1 + tasse.broker : 1)
  const quota = comeVendi === 'ordine' ? tasse.broker + tasse.vendita : tasse.vendita
  const incasso = vendita * (1 - quota)
  const guadagno = incasso - costo
  return {
    costo,
    incasso,
    guadagno,
    totale: guadagno * quantita,
    margine: costo > 0 ? guadagno / costo : 0,
    pareggio: costo / (1 - quota),
    tassePagate: ((costo - acquisto) + (vendita - incasso)) * quantita,
  }
}
