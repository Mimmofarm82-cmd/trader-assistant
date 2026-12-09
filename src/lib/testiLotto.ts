// Testi e dati comuni della pagina Industria per il lotto: obiettivi, limiti, giorni, scorte dove costruisci.
import { useEffect, useState } from 'react'
import { locale, t } from './lingua'
import { luogo } from './liquidazione'
import type { ObiettivoLotto, TipoLimite } from './lotto'
import { scorteConLuogo } from './magazzino'
import { scortePerLuogo } from './opportunita'

export const decimale = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n)
export const testoGiorni = (g: number) => (g === 1 ? t('1 giorno') : t('{n} giorni', { n: decimale(g) }))
/** Una durata in giorni, scritta in giorni, ore o minuti secondo quanto è lunga. */
export function testoDurata(giorni: number): string {
  if (giorni >= 1) return testoGiorni(Math.round(giorni * 10) / 10)
  const ore = giorni * 24
  if (ore >= 1) return ore < 1.05 ? t('1 ora') : t('{n} ore', { n: decimale(ore) })
  return t('{m} min', { m: Math.max(1, Math.round(ore * 60)) })
}
export const testoPezzi = (n: number) => (n === 1 ? t('1 pezzo') : t('{n} pezzi', { n: new Intl.NumberFormat(locale).format(n) }))

export const OBIETTIVI: Record<ObiettivoLotto, { etichetta: () => string; descrizione: () => string }> = {
  utile: {
    etichetta: () => t('Più utile'),
    descrizione: () => t('Il lotto che rende di più entro i giorni scelti.'),
  },
  rendimento: {
    etichetta: () => t('Rendimento'),
    descrizione: () => t('Quanto rende ogni ISK impegnato, per ogni giorno del ciclo: dall’acquisto dei materiali all’incasso.'),
  },
  rientro: {
    etichetta: () => t('Rientro veloce'),
    descrizione: () => t('La cassa torna prima: lotti piccoli che si vendono presto.'),
  },
  pocoLavoro: {
    etichetta: () => t('Poco lavoro'),
    descrizione: () => t('Più utile per ogni ora che passi al computer: comprare, avviare i lavori, vendere.'),
  },
}

export const LIMITI: Record<TipoLimite, () => string> = {
  blueprint: () => t('Blueprint'),
  linee: () => t('Linee e giorni'),
  budget: () => t('Cassa'),
  materiali: () => t('Materiali in vendita'),
  compratori: () => t('Compratori adesso'),
  domanda: () => t('Domanda'),
  calendario: () => t('Linee già prese nel piano'),
}

/** Scorte dei materiali dove costruisci (e quelle in altri sistemi, che richiedono un trasporto). */
/**
 * Le scorte dei materiali `ids` divise tra «qui» e «altrove». Con la struttura esatta (`luogo`) qui è solo
 * quella stazione o struttura; senza, tutto il sistema (la disponibilità sul posto non è verificata).
 */
export function useScorteDove(characterId: number, sistema: number, ids: number[], luogoScelto: number | null = null) {
  const [scorte, setScorte] = useState<{ qui: Map<number, number>; altrove: Map<number, number> } | null | undefined>(undefined)
  const chiave = ids.join(',')
  useEffect(() => {
    const p = scorteConLuogo(characterId)
    if (!p) return setScorte(null)
    let vivo = true
    const servono = new Set(chiave.split(',').map(Number))
    p.then(async ({ scorte }) => {
      const utili = scorte.filter((s) => servono.has(s.typeId))
      const luoghi = [...new Set(utili.map((s) => s.luogo))]
      const sistemi = await Promise.all(luoghi.map((l) => luogo(l).then((x) => x.sistema, () => null)))
      const qui = luogoScelto !== null ? new Set([luogoScelto]) : new Set(luoghi.filter((_, i) => sistemi[i] === sistema))
      if (vivo) setScorte(scortePerLuogo(utili, qui))
    }).catch(() => vivo && setScorte(null))
    return () => {
      vivo = false
    }
  }, [characterId, sistema, chiave, luogoScelto])
  return scorte
}

