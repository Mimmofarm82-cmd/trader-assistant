// Simulatore del patrimonio (T4): applica uno scenario (ribasso dei prezzi, per categoria o oggetto,
// compratori ridotti, tasse diverse, vendite più lente) alle posizioni reali. Non modifica niente:
// lavora su copie. Le commissioni già pagate restano nel risultato storico; qui contano solo i costi
// della decisione simulata. Nessuna probabilità: sono ipotesi dichiarate. Funzioni pure.
import type { Liquidazione } from './capitale.ts'

export interface Scenario {
  ribasso: number // frazione, su tutti i prezzi dei compratori
  perCategoria: Record<string, number> // ribasso aggiuntivo per categoria
  perOggetto: Record<number, number> // ribasso aggiuntivo per oggetto
  compratoriRidotti: number // frazione dei pezzi richiesti dai compratori che sparisce
  tassaVenditaExtra: number // punti di tassa in più (frazione)
}

export const SCENARIO_NEUTRO: Scenario = { ribasso: 0, perCategoria: {}, perOggetto: {}, compratoriRidotti: 0, tassaVenditaExtra: 0 }

export interface Posizione {
  typeId: number
  luogo: number
  categoria: string
  pezzi: number
  costo: number // costo dei lotti dei pezzi rimasti
  liquidazione: Liquidazione // compratori veri letti adesso
}

export interface EsitoPosizione {
  typeId: number
  luogo: number
  categoria: string
  pezzi: number
  costo: number
  ribasso: number // totale applicato
  vendibili: number
  bloccati: number // pezzi che nello scenario restano senza compratori
  capitaleBloccato: number // costo dei pezzi bloccati
  incasso: number // netto, vendendo subito ai compratori dello scenario
  risultato: number // incasso − costo dei pezzi venduti
  perdita: number // incasso − costo di TUTTI i pezzi (i bloccati contano come non recuperati)
}

export interface EsitoScenario {
  posizioni: EsitoPosizione[] // dalla più vulnerabile
  costo: number // valore contabile (costo dei lotti)
  liquidabileOggi: number // senza scenario
  liquidabileScenario: number
  capitaleBloccato: number
  liquiditaDopo: number // ISK liquidi + incasso dello scenario
  risultato: number
  vincoli: { tipo: 'riserva' | 'oggetto'; typeId?: number; valore: number; limite: number }[]
}

const cent = (n: number) => Math.round(n * 100) / 100
const fr = (n: number) => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0))

/** Rifà la liquidazione di una posizione con prezzi e compratori dello scenario. */
export function liquidaConScenario(l: Liquidazione, pezzi: number, ribasso: number, ridotti: number, tassa: number) {
  let resto = pezzi
  let lordo = 0
  let venduti = 0
  for (const tr of l.tranche) {
    if (resto <= 0) break
    const disponibili = Math.floor(tr.pezzi * (1 - ridotti))
    const q = Math.min(resto, disponibili)
    if (q <= 0) continue
    lordo += q * tr.prezzo * (1 - ribasso)
    venduti += q
    resto -= q
  }
  const tasse = cent(lordo * tassa)
  return { venduti, netto: cent(lordo - tasse) }
}

export function simulaPatrimonio(
  posizioni: Posizione[],
  s: Scenario,
  liquido: number,
  tassaVendita: number,
  limiti: { riserva: number; quotaOggetto: number },
): EsitoScenario {
  const tassa = fr(tassaVendita + s.tassaVenditaExtra)
  const esiti: EsitoPosizione[] = posizioni.map((p) => {
    const ribasso = fr(1 - (1 - fr(s.ribasso)) * (1 - fr(s.perCategoria[p.categoria] ?? 0)) * (1 - fr(s.perOggetto[p.typeId] ?? 0)))
    const r = liquidaConScenario(p.liquidazione, p.pezzi, ribasso, fr(s.compratoriRidotti), tassa)
    const costoUnit = p.pezzi > 0 ? p.costo / p.pezzi : 0
    const bloccati = p.pezzi - r.venduti
    return {
      typeId: p.typeId,
      luogo: p.luogo,
      categoria: p.categoria,
      pezzi: p.pezzi,
      costo: p.costo,
      ribasso,
      vendibili: r.venduti,
      bloccati,
      capitaleBloccato: cent(costoUnit * bloccati),
      incasso: r.netto,
      risultato: cent(r.netto - costoUnit * r.venduti),
      perdita: cent(r.netto - p.costo),
    }
  })
  esiti.sort((a, b) => a.perdita - b.perdita)
  const somma = (f: (e: EsitoPosizione) => number) => cent(esiti.reduce((t, e) => t + f(e), 0))
  const costo = somma((e) => e.costo)
  const liquidabileScenario = somma((e) => e.incasso)
  const liquidabileOggi = cent(posizioni.reduce((t, p) => t + liquidaConScenario(p.liquidazione, p.pezzi, 0, 0, fr(tassaVendita)).netto, 0))
  const patrimonio = liquido + liquidabileScenario
  const vincoli: EsitoScenario['vincoli'] = []
  if (patrimonio > 0 && liquido < patrimonio * limiti.riserva)
    vincoli.push({ tipo: 'riserva', valore: liquido, limite: cent(patrimonio * limiti.riserva) })
  for (const e of esiti)
    if (patrimonio > 0 && e.incasso > patrimonio * limiti.quotaOggetto)
      vincoli.push({ tipo: 'oggetto', typeId: e.typeId, valore: e.incasso, limite: cent(patrimonio * limiti.quotaOggetto) })
  return {
    posizioni: esiti,
    costo,
    liquidabileOggi,
    liquidabileScenario,
    capitaleBloccato: somma((e) => e.capitaleBloccato),
    liquiditaDopo: cent(liquido + liquidabileScenario),
    risultato: somma((e) => e.perdita),
    vincoli,
  }
}
