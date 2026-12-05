// Quanto in fretta si compra e si vende: tempo stimato per riempire un ordine.
import { VELOCITA } from '../config'
import { esiGet } from './esi'
import { t } from './lingua'

export interface GiornoScambi {
  media: number
  alto: number
  basso: number
  volume: number
}

/**
 * Parte delle vendite che va agli ordini di acquisto (0–1). CCP dà per ogni giorno solo
 * prezzo medio, più alto, più basso e pezzi: se la media è vicina al più basso, quasi tutti
 * hanno venduto ai compratori; se è vicina al più alto, quasi tutti hanno comprato dai venditori.
 */
export function quotaVersoAcquisti(giorni: GiornoScambi[]): number {
  let peso = 0
  let somma = 0
  for (const g of giorni) {
    if (!(g.alto > g.basso) || g.volume <= 0) continue
    somma += ((g.alto - g.media) / (g.alto - g.basso)) * g.volume
    peso += g.volume
  }
  const q = peso > 0 ? somma / peso : 0.5
  return Math.min(VELOCITA.quotaMassima, Math.max(VELOCITA.quotaMinima, q))
}

/** Giorni per riempire un ordine: pezzi davanti a te più i tuoi, diviso i pezzi che arrivano dal tuo lato. */
export function giorniPerRiempire(pezzi: number, davanti: number, venditeGiorno: number, quotaLato: number): number {
  const alGiorno = venditeGiorno * quotaLato
  return alGiorno > 0 ? (pezzi + davanti) / alGiorno : Infinity
}

/** «meno di un'ora», «circa 5 ore», «circa 3 giorni», «più di un mese». */
export function testoTempo(giorni: number): string {
  if (!Number.isFinite(giorni) || giorni > 30) return t('più di un mese')
  const ore = giorni * 24
  if (ore < 1) return t('meno di un’ora')
  if (ore < 36) return Math.round(ore) === 1 ? t('circa 1 ora') : t('circa {n} ore', { n: Math.round(ore) })
  return t('circa {n} giorni', { n: Math.round(giorni) })
}

export interface Scambi {
  venditeGiorno: number // pezzi al giorno nella regione (la più bassa fra media a 7 e a 30 giorni)
  quotaAcquisti: number // parte che va agli ordini di acquisto
}

const cache = new Map<string, { quando: number; p: Promise<Scambi | null> }>()

/** Vendite al giorno e quota verso gli acquisti di un oggetto in una regione (dallo storico di CCP). */
export function scambiDi(regione: number, typeId: number): Promise<Scambi | null> {
  const k = `${regione}:${typeId}`
  const c = cache.get(k)
  if (c && Date.now() - c.quando < VELOCITA.storicoValidoMinuti * 60_000) return c.p
  const p = esiGet<{ date: string; volume: number; average: number; highest: number; lowest: number }[]>(
    `/markets/${regione}/history?type_id=${typeId}`,
  )
    .then((storia) => {
      const giorno = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)
      const u30 = storia.filter((g) => g.date >= giorno(30))
      const u7 = u30.filter((g) => g.date >= giorno(7))
      if (!u30.length) return null
      return {
        venditeGiorno: Math.min(u30.reduce((s, g) => s + g.volume, 0) / 30, u7.reduce((s, g) => s + g.volume, 0) / 7),
        quotaAcquisti: quotaVersoAcquisti(u30.map((g) => ({ media: g.average, alto: g.highest, basso: g.lowest, volume: g.volume }))),
      }
    })
    .catch(() => null)
  cache.set(k, { quando: Date.now(), p })
  return p
}
