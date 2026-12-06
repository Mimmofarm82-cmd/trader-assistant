// Radar dei cambiamenti di mercato (T3). Due fonti tenute distinte:
// 1. lo STORICO regionale di CCP (un valore al giorno): prezzo medio, volume e ampiezza fra il
//    massimo e il minimo del giorno, confrontati con mediana e MAD dei giorni precedenti;
// 2. le FOTOGRAFIE del book della stazione (raccolte non più spesso della cache di CCP): numero di
//    venditori e compratori e spread, confrontati con le fotografie precedenti.
// Un ordine sparito non è una vendita accertata, e un'anomalia non è una truffa: le etichette dicono
// solo «insolito». Con pochi dati il risultato è «non valutabile». Funzioni pure.
import type { RADAR } from '../config.ts'

export type ParametriRadar = typeof RADAR

export type TipoSegnale =
  | 'prezzo-alto'
  | 'prezzo-basso'
  | 'volume-alto'
  | 'liquidita-ridotta'
  | 'escursione-ampia'
  | 'spread-ampliato'
  | 'piu-concorrenti'
  | 'meno-compratori'

export interface Segnale {
  tipo: TipoSegnale
  fonte: 'storico' | 'book'
  valore: number
  riferimento: number // mediana del periodo di confronto
  scarto: number // in MAD scalati (segno compreso)
  campioni: number // giorni (storico) o fotografie (book) del riferimento
  da: string // inizio del riferimento: giorno o istante ISO
  a: string // fine del riferimento
  quando: string // giorno (storico) o istante ISO (book) del valore osservato
}

export type Esito = { valutabile: true; segnali: Segnale[] } | { valutabile: false; motivo: 'pochi-dati' | 'dati-vecchi' }

export interface GiornoStorico {
  date: string
  average: number
  highest: number
  lowest: number
  volume: number
}

export function mediana(v: number[]): number {
  const s = [...v].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/**
 * Scarto robusto: (x − mediana) / (1,4826 × MAD). Con MAD nullo uso come minimo l'1% della mediana
 * (o «minimo», per i conteggi: un venditore in più non è un'anomalia).
 */
export function scartoRobusto(x: number, campione: number[], minimo = 0): { mediana: number; scarto: number } {
  const m = mediana(campione)
  const mad = mediana(campione.map((v) => Math.abs(v - m)))
  const scala = Math.max(1.4826 * mad, Math.abs(m) * 0.01, minimo, 1e-9)
  return { mediana: m, scarto: (x - m) / scala }
}

const giorno = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export function analizzaStorico(storia: GiornoStorico[], ora: number, p: ParametriRadar): Esito {
  // ordine, niente doppioni, niente giorni futuri o di oggi (incompleti)
  const visti = new Map<string, GiornoStorico>()
  for (const g of storia) if (g.date < giorno(ora) && Number.isFinite(g.average)) visti.set(g.date, g)
  const giorni = [...visti.values()].sort((a, b) => a.date.localeCompare(b.date))
  const ultimo = giorni.at(-1)
  if (!ultimo) return { valutabile: false, motivo: 'pochi-dati' }
  if (Date.parse(giorno(ora)) - Date.parse(ultimo.date) > p.ritardoMassimoGiorni * 86_400_000)
    return { valutabile: false, motivo: 'dati-vecchi' }
  const inizio = giorno(Date.parse(ultimo.date) - p.giorniRiferimento * 86_400_000)
  const prima = giorni.filter((g) => g.date >= inizio && g.date < ultimo.date)
  const attivi = prima.filter((g) => g.volume > 0)
  if (attivi.length < p.campioniMinimi || ultimo.volume <= 0) return { valutabile: false, motivo: 'pochi-dati' }
  const periodo = { campioni: attivi.length, da: prima[0].date, a: prima.at(-1)!.date }
  const segnali: Segnale[] = []
  const prova = (tipoAlto: TipoSegnale | null, tipoBasso: TipoSegnale | null, x: number, campione: number[]) => {
    const r = scartoRobusto(x, campione)
    const relativa = r.mediana !== 0 ? Math.abs(x - r.mediana) / Math.abs(r.mediana) : Infinity
    if (Math.abs(r.scarto) < p.soglia || relativa < p.variazioneMinima) return
    const tipo = r.scarto > 0 ? tipoAlto : tipoBasso
    if (tipo) segnali.push({ tipo, fonte: 'storico', valore: x, riferimento: r.mediana, scarto: r.scarto, ...periodo, quando: ultimo.date })
  }
  prova('prezzo-alto', 'prezzo-basso', ultimo.average, attivi.map((g) => g.average))
  // per il volume conto anche i giorni senza scambi del periodo: sono liquidità zero, non dati mancanti
  prova('volume-alto', 'liquidita-ridotta', ultimo.volume, prima.map((g) => g.volume))
  const escursione = (g: GiornoStorico) => (g.average > 0 ? (g.highest - g.lowest) / g.average : 0)
  prova('escursione-ampia', null, escursione(ultimo), attivi.map(escursione))
  return { valutabile: true, segnali }
}

export interface FotoBook {
  quando: number // ms
  venditori: number
  compratori: number
  migliorVendita: number | null
  migliorAcquisto: number | null
}

export const spread = (f: FotoBook) =>
  f.migliorVendita && f.migliorAcquisto && f.migliorVendita > 0 ? (f.migliorVendita - f.migliorAcquisto) / f.migliorVendita : null

/** Aggiunge una fotografia solo se è passato l'intervallo minimo; tiene le ultime fotoMassime. */
export function aggiungiFoto(foto: FotoBook[], nuova: FotoBook, p: ParametriRadar): FotoBook[] {
  const ultima = foto.at(-1)
  if (ultima && nuova.quando - ultima.quando < p.intervalloFotoMs) return foto
  return [...foto, nuova].slice(-p.fotoMassime)
}

export function analizzaBook(foto: FotoBook[], p: ParametriRadar): Esito {
  const attuale = foto.at(-1)
  const prima = foto.slice(0, -1)
  if (!attuale || prima.length < p.fotoMinime) return { valutabile: false, motivo: 'pochi-dati' }
  const periodo = { campioni: prima.length, da: new Date(prima[0].quando).toISOString(), a: new Date(prima.at(-1)!.quando).toISOString() }
  const segnali: Segnale[] = []
  const quando = new Date(attuale.quando).toISOString()
  const prova = (tipo: TipoSegnale, x: number | null, campione: (number | null)[], verso: 1 | -1, minimo = 0) => {
    const c = campione.filter((v): v is number => v !== null)
    if (x === null || c.length < p.fotoMinime) return
    const r = scartoRobusto(x, c, minimo)
    const relativa = r.mediana !== 0 ? Math.abs(x - r.mediana) / Math.abs(r.mediana) : Infinity
    if (r.scarto * verso >= p.soglia && relativa >= p.variazioneMinima)
      segnali.push({ tipo, fonte: 'book', valore: x, riferimento: r.mediana, scarto: r.scarto, ...periodo, quando })
  }
  prova('spread-ampliato', spread(attuale), prima.map(spread), 1)
  prova('piu-concorrenti', attuale.venditori, prima.map((f) => f.venditori), 1, 1)
  prova('meno-compratori', attuale.compratori, prima.map((f) => f.compratori), -1, 1)
  return { valutabile: true, segnali }
}

/** Chiave stabile di un avviso: lo stesso cambiamento non si ripete prima del raffreddamento. */
export const chiaveAvviso = (typeId: number, s: Segnale) => `${typeId}:${s.tipo}`

export function nuoviAvvisi(
  segnali: { typeId: number; s: Segnale }[],
  giaAvvisati: Record<string, number>,
  ora: number,
  p: ParametriRadar,
): { nuovi: { typeId: number; s: Segnale }[]; avvisati: Record<string, number> } {
  const avvisati = { ...giaAvvisati }
  const nuovi: { typeId: number; s: Segnale }[] = []
  for (const x of segnali) {
    const k = chiaveAvviso(x.typeId, x.s)
    if (avvisati[k] !== undefined && ora - avvisati[k] < p.raffreddamentoOre * 3_600_000) continue
    avvisati[k] = ora
    nuovi.push(x)
  }
  // dimentico gli avvisi più vecchi del raffreddamento
  for (const [k, v] of Object.entries(avvisati)) if (ora - v > p.raffreddamentoOre * 3_600_000 * 2) delete avvisati[k]
  return { nuovi, avvisati }
}
