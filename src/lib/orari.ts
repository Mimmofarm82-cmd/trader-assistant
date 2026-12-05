// Orari migliori: in quali giorni e a che ora vendi di più, dalle tue vendite salvate.
// Serve a sapere quando conviene essere al computer per aggiornare i prezzi.
import { lingua, locale } from './lingua'
import type { Transazione } from './profitti'

export type Fuso = 'eve' | 'locale'

export interface Fascia {
  giorno: number // 0 = lunedì
  ora: number // inizio della fascia di 2 ore: 0, 2, … 22
  isk: number
  vendite: number
}

export interface Orari {
  griglia: Fascia[][] // 7 giorni × 12 fasce di 2 ore
  vendite: number
  isk: number
  migliori: Fascia[] // le 3 fasce con più ISK incassati
  giornoMigliore: number
}

/** Sotto questo numero di vendite gli orari dicono poco. */
export const VENDITE_MINIME = 20

export function calcolaOrari(transazioni: Transazione[], fuso: Fuso): Orari {
  const griglia = Array.from({ length: 7 }, (_, giorno) =>
    Array.from({ length: 12 }, (_, i) => ({ giorno, ora: i * 2, isk: 0, vendite: 0 })),
  )
  let vendite = 0
  let isk = 0
  for (const x of transazioni) {
    if (x.is_buy) continue
    const d = new Date(x.date)
    const giorno = ((fuso === 'eve' ? d.getUTCDay() : d.getDay()) + 6) % 7
    const ora = fuso === 'eve' ? d.getUTCHours() : d.getHours()
    const f = griglia[giorno][Math.floor(ora / 2)]
    f.isk += x.quantity * x.unit_price
    f.vendite++
    vendite++
    isk += x.quantity * x.unit_price
  }
  const perGiorno = griglia.map((r) => r.reduce((s, f) => s + f.isk, 0))
  return {
    griglia,
    vendite,
    isk,
    migliori: griglia
      .flat()
      .filter((f) => f.isk > 0)
      .sort((a, b) => b.isk - a.isk)
      .slice(0, 3),
    giornoMigliore: perGiorno.indexOf(Math.max(...perGiorno)),
  }
}

/** «lunedì», «martedì»… (o in inglese), 0 = lunedì. */
export function nomeGiorno(g: number, formato: 'long' | 'short' = 'long'): string {
  // Il 1° gennaio 2024 era un lunedì
  const n = new Intl.DateTimeFormat(locale, { weekday: formato, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1 + g)))
  return lingua === 'it' ? n : n.charAt(0).toUpperCase() + n.slice(1)
}

const due = (h: number) => String(h % 24).padStart(2, '0') + ':00'

/** «14:00–16:00» */
export const testoFascia = (ora: number) => `${due(ora)}–${due(ora + 2)}`
