// File CSV da aprire con Excel o Google Fogli. In italiano Excel vuole il punto e virgola
// come separatore e la virgola nei decimali; in inglese la virgola e il punto.
import { esiPost } from './esi'
import { lingua, locale, t } from './lingua'
import { contabilitaDi, marginiVendite } from './contabilita'
import { aggiornaStorico } from './profitti'
import { statistiche } from './traguardi'

const SEP = lingua === 'it' ? ';' : ','

const numero = (n: number) =>
  n.toLocaleString(locale, { useGrouping: false, maximumFractionDigits: 2 })

function cella(v: string | number | null): string {
  if (v === null) return ''
  const s = typeof v === 'number' ? numero(v) : v
  return s.includes(SEP) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Data e ora di EVE in un formato che Excel riconosce: AAAA-MM-GG hh:mm. */
export const dataOra = (iso: string) => iso.slice(0, 16).replace('T', ' ')

/** Fa scaricare un file CSV al browser. */
export function scaricaCsv(nome: string, intestazione: string[], righe: (string | number | null)[][]) {
  const testo = [intestazione, ...righe].map((r) => r.map(cella).join(SEP)).join('\r\n')
  // Il segno BOM all'inizio fa leggere a Excel le lettere accentate
  const blob = new Blob(['﻿' + testo], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = nome
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

/** Nomi degli oggetti, a blocchi di 1000 (il massimo che CCP accetta). */
export async function nomiOggetti(ids: number[]): Promise<Map<number, string>> {
  const unici = [...new Set(ids)]
  const nomi = new Map<number, string>()
  for (let i = 0; i < unici.length; i += 1000) {
    const r = await esiPost<{ id: number; name: string }[]>('/universe/names', unici.slice(i, i + 1000))
    r.forEach((n) => nomi.set(n.id, n.name))
  }
  return nomi
}

const oggi = () => new Date().toISOString().slice(0, 10)

/** Tutte le compravendite salvate in questo browser, una per riga. */
export async function esportaCompravendite(characterId: number) {
  const { transazioni } = await aggiornaStorico(characterId)
  const nomi = await nomiOggetti(transazioni.map((x) => x.type_id))
  const margini = marginiVendite(contabilitaDi(transazioni))
  const righe = [...transazioni]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((x) => {
      const m = x.is_buy ? undefined : margini.get(x.transaction_id)
      return [
        dataOra(x.date),
        x.is_buy ? t('Acquisto') : t('Vendita'),
        nomi.get(x.type_id) ?? String(x.type_id),
        x.quantity,
        x.unit_price,
        x.quantity * x.unit_price,
        m && m.coperti > 0 ? m.incassoCoperto - m.costo : null,
        m ? m.quantita - m.coperti : null,
      ]
    })
  scaricaCsv(
    `compravendite-${oggi()}.csv`,
    [
      t('Data (ora di EVE)'), t('Tipo'), t('Oggetto'), t('Pezzi'), t('Prezzo (ISK)'), t('Totale (ISK)'),
      t('Guadagno sul costo FIFO, prima delle tasse (ISK)'), t('Pezzi senza costo d’acquisto'),
    ],
    righe,
  )
}

/** Il guadagno netto giorno per giorno. */
export async function esportaGiorni(characterId: number) {
  const { transazioni, registro } = await aggiornaStorico(characterId)
  const giorni = statistiche(transazioni, registro, 0).giorni
  scaricaCsv(
    `guadagno-per-giorno-${oggi()}.csv`,
    [t('Giorno'), t('Guadagno netto (ISK)'), t('Vendite')],
    giorni.map((g) => [g.data, g.profitto, g.vendite]),
  )
}
