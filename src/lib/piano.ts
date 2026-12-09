// Piano di produzione condiviso: più lotti sulle stesse risorse (una sola cassa, le scorte dove
// costruisci, i blueprint, le linee di produzione e i laboratori), messi in fila nel tempo.
// Funzioni pure (niente rete né localStorage): si provano con node --test.
// Un piano non spende niente e non avvia niente: comprare e avviare i lavori lo fa il giocatore nel gioco.
// Gli incassi futuri non finanziano gli acquisti: la cassa del piano è quella che hai adesso.
import { MOTORE_INDUSTRIA } from '../config'
import type { MieiBlueprint } from './blueprint'
import { datacoreNecessari, type Calcolo } from './industria'
import {
  accettabile,
  cercaLotto,
  oreDiViaggio,
  piuGrande,
  valutaLotto,
  type DatiLotto,
  type ObiettivoLotto,
  type ScenarioLotto,
} from './lotto'

const ORA = 3_600_000
const GIORNO = 86_400_000

/** Le risorse che il piano divide tra i lotti. I tempi sono in ms. */
export interface RisorsePiano {
  ora: number // inizio del piano
  orizzonteGiorni: number // ogni produzione deve finire entro questo tempo
  cassa: number // ISK spendibili adesso: saldo meno fondo per la nave (gli ISK negli ordini sono già fuori dal saldo)
  scorte: Map<number, number> // materiali liberi dove costruisci
  linee: number[] // produzione: per ogni linea, da quando è libera (Infinity = ferma, per esempio in pausa)
  laboratori: number[] // copia e invenzione: per ogni laboratorio, da quando è libero
  originali: Map<number, number[]> // tipo di blueprint → per ogni originale, da quando è libero (un lavoro alla volta)
  // Dove sono gli originali, nello stesso ordine: null = già dove costruisci, altrimenti il luogo da cui
  // portarli (il loro «libero da» comprende già il tempo dello spostamento). Senza: tutti sul posto.
  luoghiOriginali?: Map<number, (number | null)[]>
  // Le copie (BPC) una per una: run che restano e da quando sono libere. Senza, si leggono dai blueprint
  // dei candidati. Un run usato da un lotto non torna; la copia resta occupata finché il suo lavoro finisce.
  copie?: Map<number, CopiaPiano[]>
}

/** Un blueprint da portare dove costruisci prima del suo primo lavoro nel piano. */
export interface Spostamento {
  blueprint: number // tipo
  itemId: number | null // la copia, se nota; null per un originale
  da: number // stazione o struttura dove si trova adesso
}

/** Una copia di blueprint che il piano può usare: per copie T1 (invenzione) e copie T1 o T2 (produzione). */
export interface CopiaPiano {
  itemId: number | null // l'oggetto nel gioco, se letto da CCP
  run: number // run che restano
  libera: number // ms: da quando la si può usare (spostamento compreso, se è altrove)
  fuori?: number | null // il luogo dove si trova, se non è dove costruisci
}

export interface CandidatoPiano {
  dati: DatiLotto // come nella classifica: il piano cambia cassa e scorte con quelle che restano
  runDaSolo: number // il lotto migliore con tutte le risorse per lui
}

export type FaseLavoro = 'copia' | 'invenzione' | 'produzione'

export interface LavoroPiano {
  fase: FaseLavoro
  blueprint: number // tipo di blueprint nel lavoro (copia e invenzione: il T1)
  run: number // run, o tentativi per l'invenzione
  posto: number // numero della linea (produzione) o del laboratorio (copia e invenzione), da 0
  inizio: number
  fine: number
  copie?: number[] // ID delle copie usate (produzione con una copia, invenzione con le copie T1 che hai), se noti
}

export interface LottoPiano {
  candidato: number // posizione nell'elenco dei candidati
  scenario: ScenarioLotto
  ridotto: boolean // meno run del lotto migliore da solo: una parte delle risorse va ai lotti prima
  lavori: LavoroPiano[]
  inizio: number // il primo lavoro
  fineProduzione: number // l'ultimo lavoro finito, trasporto di ritorno incluso
  fineVendite: number | null // stima, se le vendite sono note
  spostamenti: Spostamento[] // blueprint da portare dove costruisci per questo lotto
}

export type MotivoEscluso = 'blueprint' | 'copie' | 'cassa' | 'linee' | 'non-rende'

export interface EsclusoPiano {
  candidato: number
  motivo: MotivoEscluso
  blueprint?: number // per «blueprint» e «copie»: quello che manca, o le cui copie sono già usate dai lotti prima
}

export interface Piano {
  obiettivo: ObiettivoLotto
  ora: number
  orizzonteGiorni: number
  lotti: LottoPiano[] // nell'ordine in cui il piano li ha presi
  esclusi: EsclusoPiano[]
  cassa: number // disponibile all'inizio
  cassaImpegnata: number // somma delle casse dei lotti: mai più di quella disponibile
  scorteUsate: Map<number, number>
  utile: number
  minutiAttivi: number
  fine: number | null // fine dell'ultima produzione (null senza lotti)
  fineVendite: number | null // fine stimata dell'ultima vendita (null se non nota)
  valore: number // secondo l'obiettivo, più alto = meglio
  prove: number // ordini dei lotti provati: il piano è il migliore tra questi, non per forza il migliore possibile
  spostamenti: Spostamento[] // tutti i blueprint da portare dove costruisci
}

interface Stato {
  cassa: number
  scorte: Map<number, number>
  linee: number[]
  laboratori: number[]
  originali: Map<number, number[]>
  luoghiOriginali: Map<number, (number | null)[]>
  copie: Map<number, CopiaPiano[]>
}

const copiaCopie = (m: Map<number, CopiaPiano[]>) => new Map([...m].map(([k, v]) => [k, v.map((c) => ({ ...c }))]))

/**
 * Le copie di partenza, dai blueprint dei candidati (vengono dallo stesso personaggio: basta il primo).
 * `dove`: per ogni copia, se va portata dove costruisci (da dove e in quante ore); senza, sono tutte sul posto.
 */
export function copieDai(
  candidati: CandidatoPiano[],
  ora: number,
  dove?: (itemId: number | null) => { fuori: number | null; ore: number },
): Map<number, CopiaPiano[]> {
  const m = new Map<number, CopiaPiano[]>()
  for (const c of candidati)
    for (const [tipo, x] of c.dati.par.miei ?? []) {
      if (x.originale || m.has(tipo)) continue
      const run = x.runCopie?.length ? x.runCopie : [x.run]
      m.set(
        tipo,
        run.map((r, i) => {
          const itemId = x.idCopie?.[i] || null
          const d = dove?.(itemId) ?? { fuori: null, ore: 0 }
          return { itemId, run: Math.max(0, r), libera: ora + d.ore * ORA, ...(d.fuori !== null ? { fuori: d.fuori } : {}) }
        }),
      )
    }
  return m
}

/** I blueprint come li vede un lotto: le copie con i soli run che i lotti prima non hanno preso. */
export function mieiConCopie(miei: MieiBlueprint | null | undefined, copie: Map<number, CopiaPiano[]>): MieiBlueprint | null | undefined {
  if (!miei) return miei
  const m = new Map(miei)
  for (const [tipo, x] of miei) {
    if (x.originale) continue
    const restano = (copie.get(tipo) ?? []).filter((c) => c.run > 0).sort((a, b) => b.run - a.run)
    if (restano.length === 0) m.delete(tipo)
    else
      m.set(tipo, {
        ...x,
        run: restano.reduce((s, c) => s + c.run, 0),
        copie: restano.length,
        runCopie: restano.map((c) => c.run),
        idCopie: restano.map((c) => c.itemId ?? 0),
      })
  }
  return m
}

/** Prende `run` run dalle copie, prima quelle con più run (come lavoriDelleCopie): le copie usate, con i run presi. */
function prendiCopie(copie: CopiaPiano[] | undefined, run: number): { copia: CopiaPiano; presi: number }[] {
  const usate: { copia: CopiaPiano; presi: number }[] = []
  let resto = run
  for (const c of [...(copie ?? [])].filter((x) => x.run > 0).sort((a, b) => b.run - a.run)) {
    if (resto <= 0) break
    const presi = Math.min(c.run, resto)
    usate.push({ copia: c, presi })
    resto -= presi
  }
  return usate
}

const primoLibero = (v: number[]) => v.reduce((m, x, i) => (x < v[m] ? i : m), 0)

interface Programma {
  lavori: LavoroPiano[]
  inizio: number
  fineProduzione: number
  linee: number[]
  laboratori: number[]
  originali: Map<number, number[]>
  luoghiOriginali: Map<number, (number | null)[]>
  copie: Map<number, CopiaPiano[]> // con i run presi da questo lotto e le copie occupate fino ai suoi lavori
  spostamenti: Spostamento[]
}

/**
 * Mette in fila i lavori di un lotto sulle risorse libere, senza cambiarle: copie del T1 e invenzione
 * sui laboratori (prima le copie, poi i tentativi), poi la produzione sulle linee. Ogni originale fa
 * un lavoro alla volta; la produzione T2 parte quando arrivano le copie inventate. Le copie che hai
 * si prenotano una per una: un run preso non torna, e una copia in un lavoro aspetta che finisca.
 * Un blueprint che non è dove costruisci si porta prima del suo primo lavoro (lo dice `spostamenti`).
 * `oreViaggio`: ore per tratta dei materiali dall'hub (0 = niente trasporto). null se manca l'originale da copiare.
 */
export function programma(c: Calcolo, s: Stato, ora: number, oreViaggio: number): Programma | null {
  const linee = [...s.linee]
  const laboratori = [...s.laboratori]
  const originali = new Map(s.originali)
  const dove = new Map([...s.luoghiOriginali].map(([k, v]) => [k, [...v]]))
  const copie = copiaCopie(s.copie)
  const spostamenti: Spostamento[] = []
  const presi = (tipo: number) => {
    const v = [...(originali.get(tipo) ?? [])]
    originali.set(tipo, v)
    return v
  }
  const usaOriginale = (tipo: number, o: number) => {
    const v = dove.get(tipo)
    const da = v?.[o]
    if (v && da !== null && da !== undefined) {
      spostamenti.push({ blueprint: tipo, itemId: null, da })
      v[o] = null // da qui in poi è dove costruisci
    }
  }
  const usaCopia = (tipo: number, x: CopiaPiano) => {
    if (x.fuori !== null && x.fuori !== undefined) {
      spostamenti.push({ blueprint: tipo, itemId: x.itemId, da: x.fuori })
      x.fuori = null
    }
  }
  // I materiali comprati nell'hub arrivano dove costruisci dopo il trasporto
  const pronto = ora + oreViaggio * ORA
  const lavori: LavoroPiano[] = []
  let dopoScienza = pronto
  const inv = c.invenzione
  if (inv) {
    const t1 = c.ricetta.invenzione!.blueprintT1
    let copieArrivate = pronto
    if (inv.lavoriCopia.length > 0) {
      const orig = presi(t1)
      if (orig.length === 0 || inv.tempoCopiaRun === null) return null
      for (const run of [...inv.lavoriCopia].sort((a, b) => b - a)) {
        const l = primoLibero(laboratori)
        const o = primoLibero(orig)
        const inizio = Math.max(pronto, laboratori[l], orig[o])
        const fine = inizio + run * inv.tempoCopiaRun * 1000
        laboratori[l] = fine
        orig[o] = fine
        usaOriginale(t1, o)
        lavori.push({ fase: 'copia', blueprint: t1, run, posto: l, inizio, fine })
        copieArrivate = Math.max(copieArrivate, fine)
      }
    }
    // Le copie T1 che hai: i loro run si prendono adesso; l'invenzione aspetta che siano libere
    const usateT1 = prendiCopie(copie.get(t1), inv.runCopieT1)
    for (const u of usateT1) {
      copieArrivate = Math.max(copieArrivate, u.copia.libera)
      u.copia.run -= u.presi
      usaCopia(t1, u.copia)
    }
    const idT1 = usateT1.map((u) => u.copia.itemId).filter((x): x is number => x !== null)
    let fineInvenzione = copieArrivate
    for (const run of [...inv.lavoriInvenzione].sort((a, b) => b - a)) {
      const l = primoLibero(laboratori)
      const inizio = Math.max(copieArrivate, laboratori[l])
      const fine = inizio + run * inv.tempoInvenzioneRun * 1000
      laboratori[l] = fine
      lavori.push({ fase: 'invenzione', blueprint: t1, run, posto: l, inizio, fine, ...(idT1.length ? { copie: idT1 } : {}) })
      dopoScienza = Math.max(dopoScienza, fine)
      fineInvenzione = Math.max(fineInvenzione, fine)
    }
    for (const u of usateT1) u.copia.libera = Math.max(u.copia.libera, fineInvenzione)
  }
  // Produzione con le copie che hai: un lavoro per copia, nello stesso ordine di lavoriDelleCopie
  const bp = c.ricetta.blueprint
  const conCopia = new Map<number, { copia: CopiaPiano; presi: number }>() // indice del lavoro → copia
  const daCopie = c.lavori.map((x, i) => [x, i] as const).filter(([x]) => x.origine === 'copia')
  const usate = prendiCopie(copie.get(bp), daCopie.reduce((s, [x]) => s + x.run, 0))
  daCopie.forEach(([, i], k) => usate[k] && conCopia.set(i, usate[k]))
  // Produzione: i lavori più lunghi prima, ognuno sulla linea libera prima
  for (const [x, i] of c.lavori.map((x, i) => [x, i] as const).sort((a, b) => b[0].secondi - a[0].secondi)) {
    const orig = x.origine === 'originale' ? presi(bp) : null
    if (orig && orig.length === 0) orig.push(ora) // l'originale c'è (il calcolo lo usa): libero adesso
    const u = conCopia.get(i)
    const l = primoLibero(linee)
    const o = orig ? primoLibero(orig) : -1
    const inizio = Math.max(dopoScienza, linee[l], orig ? orig[o] : -Infinity, u ? u.copia.libera : -Infinity)
    const fine = inizio + x.secondi * 1000
    linee[l] = fine
    if (orig) {
      orig[o] = fine
      usaOriginale(bp, o)
    }
    if (u) {
      u.copia.run -= u.presi
      u.copia.libera = fine
      usaCopia(bp, u.copia)
    }
    lavori.push({ fase: 'produzione', blueprint: bp, run: x.run, posto: l, inizio, fine, ...(u?.copia.itemId ? { copie: [u.copia.itemId] } : {}) })
  }
  if (lavori.length === 0) return null
  const fine = Math.max(...lavori.map((x) => x.fine))
  return {
    lavori,
    inizio: Math.min(...lavori.map((x) => x.inizio)),
    fineProduzione: fine + oreViaggio * ORA,
    linee,
    laboratori,
    originali,
    luoghiOriginali: dove,
    copie,
    spostamenti,
  }
}

/**
 * Il valore di un piano per l'obiettivo: gli stessi criteri del lotto singolo (punteggio in lotto.ts),
 * sull'insieme. «Rientro veloce» è lo stesso nei due posti: vince chi riporta prima la cassa (meno
 * giorni fino all'ultimo incasso, o all'ultima produzione se le vendite non sono note), non chi fa più
 * utile al giorno. Un piano vuoto non ha valore (−∞): non vince mai su un piano con lotti, nemmeno
 * quando i punteggi sono negativi come i giorni del rientro.
 */
export function valorePiano(lotti: LottoPiano[], obiettivo: ObiettivoLotto, ora: number): number {
  if (lotti.length === 0) return -Infinity
  const utile = lotti.reduce((s, l) => s + l.scenario.utile, 0)
  const ultimo = Math.max(...lotti.map((l) => l.fineVendite ?? l.fineProduzione))
  const giorni = (ultimo - ora) / GIORNO
  switch (obiettivo) {
    case 'utile':
      return utile
    case 'rendimento': {
      const capitale = lotti.reduce((s, l) => s + l.scenario.costoEconomico, 0)
      return capitale > 0 && giorni > 0 ? utile / capitale / giorni : 0
    }
    case 'rientro':
      return -giorni // come nel lotto: prima torna la cassa, meglio è
    case 'pocoLavoro': {
      const minuti = lotti.reduce((s, l) => s + l.scenario.minutiAttivi, 0)
      return minuti > 0 ? utile / (minuti / 60) : 0
    }
  }
}

/** Il piano `a` è migliore di `b`: più lotti di zero, poi il valore per l'obiettivo, a pari valore più utile. */
export function migliore(a: Piano, b: Piano | null): boolean {
  if (!b) return true
  if ((a.lotti.length > 0) !== (b.lotti.length > 0)) return a.lotti.length > 0
  if (Math.abs(a.valore - b.valore) > 1e-9 && Number.isFinite(a.valore - b.valore)) return a.valore > b.valore
  return a.utile > b.utile + 1e-6
}

/** Un piano con i lotti presi in quest'ordine: ognuno con le risorse che i precedenti hanno lasciato. */
function costruisci(candidati: CandidatoPiano[], ris: RisorsePiano, obiettivo: ObiettivoLotto, ordine: number[]): Piano {
  const stato: Stato = {
    cassa: ris.cassa,
    scorte: new Map(ris.scorte),
    linee: [...ris.linee],
    laboratori: [...ris.laboratori],
    originali: new Map([...ris.originali].map(([k, v]) => [k, [...v]])),
    luoghiOriginali: new Map([...(ris.luoghiOriginali ?? [])].map(([k, v]) => [k, [...v]])),
    copie: copiaCopie(ris.copie ?? copieDai(candidati, ris.ora)),
  }
  const limite = ris.ora + ris.orizzonteGiorni * GIORNO
  const lotti: LottoPiano[] = []
  const esclusi: EsclusoPiano[] = []
  for (const i of ordine) {
    const base = candidati[i].dati
    // Il lotto vede solo quello che resta: cassa, scorte e i run delle copie non presi dai lotti prima
    const miei = mieiConCopie(base.par.miei, stato.copie)
    const d: DatiLotto = {
      ...base,
      par: { ...base.par, miei },
      orizzonteGiorni: ris.orizzonteGiorni,
      cassa: Math.max(0, stato.cassa),
      scorte: new Map(stato.scorte),
    }
    const mancante = valutaLotto(d, 1).calcolo.blueprintMancante
    if (mancante !== null) {
      // Le copie c'erano, ma i loro run sono già dei lotti prima: senza un originale non se ne fanno altre
      const finite = base.par.miei?.get(mancante)?.originale === false
      esclusi.push({ candidato: i, motivo: finite ? 'copie' : 'blueprint', blueprint: mancante })
      continue
    }
    const r = cercaLotto(d, obiettivo)
    if (!r.scelto) {
      const motivo: MotivoEscluso =
        r.massimo === 0 && r.vincolo === 'budget'
          ? 'cassa'
          : r.massimo === 0 && r.vincolo === 'linee'
            ? 'linee'
            : r.massimo === 0 && r.vincolo === 'blueprint' && base.par.miei?.get(base.ricetta.blueprint)?.originale === false
              ? 'copie'
              : 'non-rende'
      esclusi.push({ candidato: i, motivo, ...(motivo === 'copie' ? { blueprint: base.ricetta.blueprint } : {}) })
      continue
    }
    // Le linee e i laboratori possono essere già presi dai lotti prima. Quanti run entrano ancora è un
    // limite fisico (cresce con i run): lo cerco a metà, poi rifaccio la scelta del lotto entro quel limite,
    // perché un lotto più piccolo può rendere anche se quello più grande no (V01).
    const prova = (x: ScenarioLotto) => programma(x.calcolo, stato, ris.ora, oreDiViaggio(base))
    let s = r.scelto
    let p = prova(s)
    if (!p || p.fineProduzione > limite) {
      const entra = (n: number) => {
        const q = prova(valutaLotto(d, n))
        return q !== null && q.fineProduzione <= limite
      }
      const nMax = piuGrande(entra, Math.min(r.massimo, s.run))
      const ridotto = nMax > 0 ? cercaLotto(d, obiettivo, nMax).scelto : null
      p = ridotto ? prova(ridotto) : null
      if (!ridotto || !p || p.fineProduzione > limite || !accettabile(ridotto)) {
        esclusi.push({ candidato: i, motivo: 'linee' })
        continue
      }
      s = ridotto
    }
    if (s.cassa > stato.cassa + 1e-6) {
      esclusi.push({ candidato: i, motivo: 'cassa' })
      continue
    }
    // Il lotto entra: le sue risorse non possono finanziare un altro lotto
    stato.cassa -= s.cassa
    for (const u of s.scorte) stato.scorte.set(u.id, (stato.scorte.get(u.id) ?? 0) - u.usati)
    stato.linee = p.linee
    stato.laboratori = p.laboratori
    stato.originali = p.originali
    stato.luoghiOriginali = p.luoghiOriginali
    stato.copie = p.copie
    lotti.push({
      candidato: i,
      scenario: s,
      ridotto: s.run < candidati[i].runDaSolo,
      lavori: p.lavori,
      inizio: p.inizio,
      fineProduzione: p.fineProduzione,
      fineVendite: s.giorniVendita === null ? null : p.fineProduzione + s.giorniVendita * GIORNO,
      spostamenti: p.spostamenti,
    })
  }
  const scorteUsate = new Map<number, number>()
  for (const l of lotti) for (const u of l.scenario.scorte) scorteUsate.set(u.id, (scorteUsate.get(u.id) ?? 0) + u.usati)
  const vendite = lotti.map((l) => l.fineVendite)
  return {
    obiettivo,
    ora: ris.ora,
    orizzonteGiorni: ris.orizzonteGiorni,
    lotti,
    esclusi,
    cassa: ris.cassa,
    cassaImpegnata: lotti.reduce((s, l) => s + l.scenario.cassa, 0),
    scorteUsate,
    utile: lotti.reduce((s, l) => s + l.scenario.utile, 0),
    minutiAttivi: lotti.reduce((s, l) => s + l.scenario.minutiAttivi, 0),
    fine: lotti.length ? Math.max(...lotti.map((l) => l.fineProduzione)) : null,
    fineVendite: lotti.length && vendite.every((v) => v !== null) ? Math.max(...(vendite as number[])) : null,
    valore: valorePiano(lotti, obiettivo, ris.ora),
    prove: 1,
    spostamenti: lotti.flatMap((l) => l.spostamenti),
  }
}

/**
 * Il piano: prima un piano fattibile con i lotti nell'ordine della classifica, poi altri ordini
 * (ognuno per primo, scambi tra vicini, chi rende di più per ISK di cassa) fino a `maxProve`.
 * Tiene il migliore per l'obiettivo: il migliore tra quelli provati, non per forza il migliore possibile.
 */
export function pianifica(
  candidati: CandidatoPiano[],
  ris: RisorsePiano,
  obiettivo: ObiettivoLotto,
  maxProve: number = MOTORE_INDUSTRIA.provePiano,
): Piano {
  // Nel piano il decryptor resta quello scelto per il lotto da solo: il calcolo è più veloce
  const fissati = candidati.map((c) => {
    if (c.dati.par.decryptor !== 'auto') return c
    const dec = valutaLotto(c.dati, Math.max(1, c.runDaSolo)).calcolo.invenzione?.decryptor
    return { ...c, dati: { ...c.dati, par: { ...c.dati.par, decryptor: dec ? dec.id : 0 } } }
  })
  const n = fissati.length
  const base = [...Array(n).keys()]
  const ordini: number[][] = []
  const prova = (o: number[]) => {
    const k = o.join(',')
    if (ordini.length < Math.max(1, maxProve) && !ordini.some((x) => x.join(',') === k)) ordini.push(o)
  }
  prova(base)
  for (let i = 1; i < n; i++) prova([i, ...base.filter((x) => x !== i)])
  for (let i = 0; i + 1 < n; i++) {
    const o = [...base]
    ;[o[i], o[i + 1]] = [o[i + 1], o[i]]
    prova(o)
  }
  const perCassa = (i: number) => {
    const s = valutaLotto(fissati[i].dati, Math.max(1, fissati[i].runDaSolo))
    return s.cassa > 0 ? s.utile / s.cassa : 0
  }
  const rapporti = base.map(perCassa)
  prova([...base].sort((a, b) => rapporti[b] - rapporti[a]))

  let scelto: Piano | null = null
  for (const o of ordini) {
    const p = costruisci(fissati, ris, obiettivo, o)
    if (migliore(p, scelto)) scelto = p
  }
  return { ...scelto!, prove: ordini.length }
}

/** Che cosa comprare per tutto il piano: materiali meno le scorte usate, più datacore e decryptor. */
export function acquistiPiano(p: Piano): { id: number; quantita: number; stimato: number | null }[] {
  const tot = new Map<number, { quantita: number; stimato: number | null }>()
  const somma = (id: number, q: number, prezzo: number | undefined) => {
    if (!(q > 0)) return
    const x = tot.get(id) ?? { quantita: 0, stimato: 0 }
    x.quantita += q
    x.stimato = x.stimato === null || prezzo === undefined || !Number.isFinite(prezzo) ? null : x.stimato + q * prezzo
    tot.set(id, x)
  }
  for (const l of p.lotti) {
    const usate = new Map(l.scenario.scorte.map((u) => [u.id, u.usati]))
    for (const m of l.scenario.calcolo.materiali) somma(m.id, m.quantita - (usate.get(m.id) ?? 0), m.prezzo)
    const prezzi = new Map((l.scenario.calcolo.invenzione?.datacore ?? []).map((d) => [d.id, d.prezzo]))
    for (const d of datacoreNecessari(l.scenario.calcolo)) somma(d.id, d.quantita, prezzi.get(d.id))
  }
  return [...tot].map(([id, x]) => ({ id, ...x }))
}

// ---------- piano scelto e lavori nel gioco ----------

/** Il piano che il giocatore ha scelto di seguire: si salva nel suo browser, senza spendere niente. */
export interface PianoSalvato {
  versione: 1
  characterId: number
  creato: number // ms
  sistema: number // dove costruisci
  obiettivo: ObiettivoLotto
  orizzonteGiorni: number
  cassa: number
  cassaImpegnata: number
  lotti: {
    prodotto: number
    blueprint: number
    blueprintT1: number | null
    run: number
    cassa: number
    utile: number
    fineProduzione: number
    lavori: LavoroPiano[]
    // Per il T2: copie da inventare e run di ognuna (piani salvati prima del 9/12/2026: assente)
    invenzione?: { successiNecessari: number; runPerCopia: number; runDaInventare: number }
  }[]
  nomi?: Record<string, string> // nomi dei prodotti e dei blueprint, per mostrarlo senza chiederli a CCP
}

export function salvabile(p: Piano, characterId: number, sistema: number, nomi: Record<number, string> = {}): PianoSalvato {
  const servono = new Set(p.lotti.flatMap((l) => [l.scenario.calcolo.ricetta.prodotto, ...l.lavori.map((x) => x.blueprint)]))
  return {
    versione: 1,
    characterId,
    creato: p.ora,
    sistema,
    obiettivo: p.obiettivo,
    orizzonteGiorni: p.orizzonteGiorni,
    cassa: p.cassa,
    cassaImpegnata: p.cassaImpegnata,
    lotti: p.lotti.map((l) => ({
      prodotto: l.scenario.calcolo.ricetta.prodotto,
      blueprint: l.scenario.calcolo.ricetta.blueprint,
      blueprintT1: l.scenario.calcolo.ricetta.invenzione?.blueprintT1 ?? null,
      run: l.scenario.run,
      cassa: l.scenario.cassa,
      utile: l.scenario.utile,
      fineProduzione: l.fineProduzione,
      lavori: l.lavori,
      ...(l.scenario.calcolo.invenzione
        ? {
            invenzione: {
              successiNecessari: l.scenario.calcolo.invenzione.successiNecessari,
              runPerCopia: l.scenario.calcolo.invenzione.runPerCopia,
              runDaInventare: l.scenario.calcolo.invenzione.runDaInventare,
            },
          }
        : {}),
    })),
    nomi: Object.fromEntries([...servono].filter((id) => nomi[id] !== undefined).map((id) => [String(id), nomi[id]])),
  }
}

/** Un piano letto dal browser: null se manca, è di un'altra versione o è rovinato. */
export function leggiPianoSalvato(testo: string | null): PianoSalvato | null {
  if (!testo) return null
  try {
    const p = JSON.parse(testo) as PianoSalvato
    const numero = (x: unknown) => typeof x === 'number' && Number.isFinite(x)
    if (p?.versione !== 1 || !numero(p.characterId) || !numero(p.creato) || !Array.isArray(p.lotti)) return null
    const buono = p.lotti.every(
      (l) =>
        numero(l.prodotto) &&
        numero(l.blueprint) &&
        numero(l.run) &&
        Array.isArray(l.lavori) &&
        l.lavori.every((x) => numero(x.run) && numero(x.inizio) && numero(x.fine)) &&
        (l.invenzione === undefined ||
          (numero(l.invenzione?.successiNecessari) && numero(l.invenzione?.runPerCopia) && numero(l.invenzione?.runDaInventare))),
    )
    const nomiBuoni = p.nomi === undefined || (typeof p.nomi === 'object' && p.nomi !== null && Object.values(p.nomi).every((n) => typeof n === 'string'))
    return buono && nomiBuoni ? p : null
  } catch {
    return null
  }
}

/** Un lavoro come lo legge CCP (anche quelli consegnati). */
export interface LavoroGioco {
  id: number
  attivita: number // 1 produzione, 5 copia, 8 invenzione
  blueprintTipo: number
  run: number
  inizio: number // ms
  fine: number // ms
  stato: string // active, paused, ready, delivered, cancelled, reverted
  prodottoTipo?: number | null // per l'invenzione: il blueprint T2 inventato
  riusciti?: number | null // run riusciti (successful_runs): per l'invenzione, le copie T2 uscite; noto dopo la consegna
}

export type StatoLottoPiano = 'da-avviare' | 'in-corso' | 'pronto' | 'consegnato'

export interface FaseRiconciliata {
  fase: FaseLavoro
  pianificati: number // run (o tentativi) nel piano
  avviati: number // run nei lavori trovati nel gioco
  pronti: number // run finiti, da consegnare
  consegnati: number
}

/**
 * Com'è andata l'invenzione di un lotto T2. Consegnare l'invenzione non vuol dire che sia riuscita: la
 * produzione si avvia solo quando le copie uscite (successful_runs di CCP) o le copie che hai bastano.
 */
export interface EsitoInvenzione {
  esito: 'in-attesa' | 'riuscita' | 'scarsa' | 'da-verificare'
  necessari: number | null // copie T2 da ottenere (null: piano salvato prima che lo scrivessi)
  usciti: number | null // copie T2 uscite dalle invenzioni consegnate; null se CCP non lo dice
  runDisponibili: number | null // run delle copie T2 libere che hai adesso, dai blueprint (null se non letti)
  runServono: number // run di produzione ancora da avviare
  runPossibili: number | null // run di produzione che le copie permettono (null se non noto)
  verificataDa: 'lavori' | 'blueprint' | null // da dove viene la verifica
}

export interface LottoRiconciliato {
  prodotto: number
  fasi: FaseRiconciliata[]
  stato: StatoLottoPiano
  invenzione?: EsitoInvenzione // solo per i lotti con invenzione
}

const ATTIVITA: Record<FaseLavoro, number> = { produzione: 1, copia: 5, invenzione: 8 }

/**
 * Confronta il piano con i lavori che CCP conosce, avviati dopo la creazione del piano: ogni lavoro
 * del gioco conta una volta sola, per il primo lotto che lo aspetta. Un'invenzione conta solo per il
 * blueprint T2 che inventa, se CCP lo dice. Per i lotti T2 controlla anche le copie uscite (successful_runs)
 * e, se letti, i run delle copie T2 che hai (`copieT2`: tipo di blueprint → run delle copie libere).
 * È una lettura: non cambia niente.
 */
export function riconcilia(
  p: PianoSalvato,
  lavori: LavoroGioco[],
  ora: number,
  copieT2: Map<number, number> | null = null,
): LottoRiconciliato[] {
  const tolleranza = 10 * 60_000 // un lavoro avviato pochi minuti prima di salvare il piano conta
  const liberi = lavori
    .filter((j) => j.inizio >= p.creato - tolleranza && j.stato !== 'cancelled' && j.stato !== 'reverted')
    .map((j) => ({ ...j, resto: j.run, restoRiusciti: j.riusciti ?? null }))
  return p.lotti.map((l) => {
    let usciti: number | null = 0 // copie T2 uscite dalle invenzioni consegnate di questo lotto
    const fasi: FaseRiconciliata[] = (['copia', 'invenzione', 'produzione'] as FaseLavoro[])
      .map((fase) => {
        const pianificati = l.lavori.filter((x) => x.fase === fase).reduce((s, x) => s + x.run, 0)
        const tipo = fase === 'produzione' ? l.blueprint : l.blueprintT1
        let avviati = 0
        let pronti = 0
        let consegnati = 0
        for (const j of liberi) {
          if (avviati >= pianificati) break
          if (j.attivita !== ATTIVITA[fase] || j.blueprintTipo !== tipo || j.resto <= 0) continue
          if (fase === 'invenzione' && j.prodottoTipo !== undefined && j.prodottoTipo !== null && j.prodottoTipo !== l.blueprint) continue
          const presi = Math.min(j.resto, pianificati - avviati)
          const tutto = presi === j.resto
          j.resto -= presi
          avviati += presi
          if (j.stato === 'delivered') {
            consegnati += presi
            if (fase === 'invenzione') {
              // I successi del lavoro vanno ai lotti in proporzione ai tentativi presi (tutti, se lo prende intero)
              if (j.restoRiusciti === null || usciti === null) usciti = null
              else {
                const loro = tutto ? j.restoRiusciti : Math.min(j.restoRiusciti, Math.floor(((j.riusciti ?? 0) * presi) / j.run))
                j.restoRiusciti -= loro
                usciti += loro
              }
            }
          } else if (j.stato === 'ready' || (j.stato === 'active' && j.fine <= ora)) pronti += presi
        }
        return { fase, pianificati, avviati, pronti, consegnati }
      })
      .filter((f) => f.pianificati > 0)
    const tutte = (x: (f: FaseRiconciliata) => boolean) => fasi.every(x)
    const stato: StatoLottoPiano = tutte((f) => f.consegnati >= f.pianificati)
      ? 'consegnato'
      : tutte((f) => f.avviati >= f.pianificati && f.pronti + f.consegnati >= f.pianificati)
        ? 'pronto'
        : fasi.some((f) => f.avviati > 0)
          ? 'in-corso'
          : 'da-avviare'
    const inv = fasi.find((f) => f.fase === 'invenzione')
    if (l.blueprintT1 === null || !inv) return { prodotto: l.prodotto, fasi, stato }
    return { prodotto: l.prodotto, fasi, stato, invenzione: esitoInvenzione(l, inv, fasi.find((f) => f.fase === 'produzione'), usciti, copieT2) }
  })
}

function esitoInvenzione(
  l: PianoSalvato['lotti'][number],
  inv: FaseRiconciliata,
  prod: FaseRiconciliata | undefined,
  usciti: number | null,
  copieT2: Map<number, number> | null,
): EsitoInvenzione {
  const necessari = l.invenzione?.successiNecessari ?? null
  const runServono = Math.max(0, (prod?.pianificati ?? l.run) - (prod?.avviati ?? 0))
  const runDisponibili = copieT2 ? (copieT2.get(l.blueprint) ?? 0) : null
  const base = { necessari, usciti: inv.consegnati >= inv.pianificati ? usciti : null, runDisponibili, runServono }
  if (inv.consegnati < inv.pianificati) return { ...base, esito: 'in-attesa', runPossibili: null, verificataDa: null }
  // 1) Le copie uscite secondo CCP: bastano se sono almeno quelle che servono
  if (usciti !== null && necessari !== null && l.invenzione) {
    if (usciti >= necessari) return { ...base, esito: 'riuscita', runPossibili: runServono, verificataDa: 'lavori' }
    // Run coperti: le copie uscite più quelle che il lotto aveva già, meno la produzione già avviata
    const coperti = usciti * l.invenzione.runPerCopia + (l.run - l.invenzione.runDaInventare) - (prod?.avviati ?? 0)
    return { ...base, esito: 'scarsa', runPossibili: Math.max(0, Math.min(runServono, coperti)), verificataDa: 'lavori' }
  }
  // 2) Le copie T2 che hai adesso (l'elenco dei blueprint di CCP può essere indietro fino a un'ora)
  if (runDisponibili !== null) {
    if (runDisponibili >= runServono) return { ...base, esito: 'riuscita', runPossibili: runServono, verificataDa: 'blueprint' }
    return { ...base, esito: 'scarsa', runPossibili: runDisponibili, verificataDa: 'blueprint' }
  }
  return { ...base, esito: 'da-verificare', runPossibili: null, verificataDa: null }
}
