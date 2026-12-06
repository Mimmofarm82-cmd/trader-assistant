// Mappa dell'economia: i legami fra materiali e prodotti presi dai dati statici di CCP (ricette di
// produzione e invenzione, raffinazione e compressione delle rocce). Un legame dice «questo serve a
// fare quello»: è una dipendenza di produzione, non una correlazione dei prezzi.
// File puro (niente browser): lo provano i test in tests/mappaEconomica.test.ts.
import type { Ricetta } from './industria.ts'
import type { Roccia } from './minerale.ts'
import type { RispostaFuzzwork } from './trasporto.ts'

export type TipoLegame = 'produzione' | 'invenzione' | 'raffinazione' | 'compressione'

export interface Legame {
  da: number // materiale (o roccia) che entra
  a: number // prodotto che esce
  tipo: TipoLegame
  quantita: number // quanto ne entra per un run (o per una porzione di roccia)
  resa: number // pezzi che escono per run o porzione (raffinazione: al 100% teorico)
  blueprint?: number // per produzione e invenzione
}

export interface Grafo {
  versione: string
  legami: Legame[]
  usi: Map<number, Legame[]> // materiale → dove entra
  origini: Map<number, Legame[]> // prodotto → da dove viene
}

const aggiungi = (m: Map<number, Legame[]>, k: number, l: Legame) => {
  const v = m.get(k)
  if (v) v.push(l)
  else m.set(k, [l])
}

/** Costruisce i legami. La versione unisce quelle dei due file statici: cambia se cambia uno dei due. */
export function costruisciGrafo(ricette: Ricetta[], rocce: Roccia[], versioni: string[]): Grafo {
  const legami: Legame[] = []
  for (const r of ricette) {
    for (const m of r.materiali)
      legami.push({ da: m.id, a: r.prodotto, tipo: 'produzione', quantita: m.q, resa: r.quantita, blueprint: r.blueprint })
    if (r.invenzione)
      for (const m of r.invenzione.materiali)
        legami.push({ da: m.id, a: r.prodotto, tipo: 'invenzione', quantita: m.q, resa: r.invenzione.run, blueprint: r.blueprint })
  }
  const perNome = new Map(rocce.filter((x) => !x.compressa).map((x) => [x.nome, x]))
  for (const roccia of rocce) {
    for (const m of roccia.materiali)
      legami.push({ da: roccia.id, a: m.id, tipo: 'raffinazione', quantita: roccia.porzione, resa: m.q })
    if (roccia.compressa) {
      const grezza = perNome.get(roccia.nome.replace(/^Compressed /, ''))
      // Nei dati la compressa ha gli stessi materiali per porzione: un pezzo compresso vale un pezzo grezzo
      if (grezza) legami.push({ da: grezza.id, a: roccia.id, tipo: 'compressione', quantita: 1, resa: 1 })
    }
  }
  const usi = new Map<number, Legame[]>()
  const origini = new Map<number, Legame[]>()
  for (const l of legami) {
    aggiungi(usi, l.da, l)
    aggiungi(origini, l.a, l)
  }
  return { versione: [...versioni].sort().join('+'), legami, usi, origini }
}

export interface Sottografo {
  versione: string
  centro: number
  usi: Legame[]
  origini: Legame[]
}

// Solo i pezzi che servono, conservati per versione dei dati: se i dati cambiano, si rifanno.
const cache = new Map<string, Sottografo>()

/** I legami vicini a un oggetto: dove entra e da dove viene (un passo, niente catene). */
export function sottografo(g: Grafo, id: number): Sottografo {
  const chiave = `${g.versione}:${id}`
  const c = cache.get(chiave)
  if (c) return c
  for (const k of cache.keys()) if (!k.startsWith(g.versione + ':')) cache.delete(k)
  const s: Sottografo = { versione: g.versione, centro: id, usi: g.usi.get(id) ?? [], origini: g.origini.get(id) ?? [] }
  cache.set(chiave, s)
  return s
}

/** Quanto conta un legame per l'ordinamento: nella raffinazione i pezzi ottenuti, altrove quelli usati. */
export const peso = (l: Legame) => (l.tipo === 'raffinazione' ? l.resa / l.quantita : l.quantita)

/** Raggruppa per tipo, dal legame che pesa di più. */
export function perTipo(legami: Legame[]): Map<TipoLegame, Legame[]> {
  const m = new Map<TipoLegame, Legame[]>()
  for (const l of [...legami].sort((a, b) => peso(b) - peso(a))) {
    const v = m.get(l.tipo)
    if (v) v.push(l)
    else m.set(l.tipo, [l])
  }
  return m
}

/**
 * Prezzi con un solo oggetto cambiato del fattore dato (0,1 = +10%). Tutti gli altri restano quelli
 * letti: è l'ipotesi della simulazione, da dire sempre accanto al risultato. I prezzi originali non cambiano.
 */
export function prezziConVariazione(prezzi: RispostaFuzzwork, id: number, variazione: number): RispostaFuzzwork {
  const p = prezzi[String(id)]
  if (!p) return prezzi
  const f = 1 + variazione
  const scala = (v: string) => String(Number(v) * f)
  const lato = (l: RispostaFuzzwork[string]['buy']) => ({
    ...l,
    max: scala(l.max),
    min: scala(l.min),
    percentile: scala(l.percentile),
  })
  return { ...prezzi, [String(id)]: { buy: lato(p.buy), sell: lato(p.sell) } }
}

/** Variazione valida: fra −90% e +500%, scritta come frazione. */
export const variazioneValida = (v: number) => Number.isFinite(v) && v >= -0.9 && v <= 5

export interface Margine {
  profitto: number
  margine: number
  costo: number
  incompleto: boolean
}

export interface ConfrontoMargine {
  prodotto: number
  prima: Margine
  dopo: Margine
  differenza: number // profitto dopo − prima
  peso: number // quota del materiale nel costo prima (0-1)
}

/** Confronta i margini prima e dopo, dal più colpito. */
export function confrontaMargini(
  righe: { prodotto: number; prima: Margine; dopo: Margine; costoMateriale: number }[],
): ConfrontoMargine[] {
  return righe
    .map((r) => ({
      prodotto: r.prodotto,
      prima: r.prima,
      dopo: r.dopo,
      differenza: r.dopo.profitto - r.prima.profitto,
      peso: r.prima.costo > 0 ? Math.min(1, r.costoMateriale / r.prima.costo) : 0,
    }))
    .sort((a, b) => Math.abs(b.differenza) - Math.abs(a.differenza))
}

/** Le ricette da ricalcolare per un materiale: quelle dove entra di più, al massimo «massimo». */
export function ricetteDaSimulare(g: Grafo, ricette: Map<number, Ricetta>, id: number, massimo: number): Ricetta[] {
  const s = sottografo(g, id)
  const viste = new Set<number>()
  const fuori: Ricetta[] = []
  for (const l of [...s.usi].sort((a, b) => b.quantita / b.resa - a.quantita / a.resa)) {
    if (l.tipo !== 'produzione' && l.tipo !== 'invenzione') continue
    if (viste.has(l.a)) continue
    const r = ricette.get(l.a)
    if (!r) continue
    viste.add(l.a)
    fuori.push(r)
    if (fuori.length >= massimo) break
  }
  return fuori
}

/** Valore dei materiali di raffinazione di una porzione, con la resa data: per il confronto delle rocce. */
export function valoreRaffinato(roccia: Roccia, resa: number, prezzo: (id: number) => number | undefined): number | null {
  let v = 0
  for (const m of roccia.materiali) {
    const p = prezzo(m.id)
    if (!p) return null
    v += m.q * resa * p
  }
  return v / roccia.porzione
}
