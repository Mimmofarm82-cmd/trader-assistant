// Motore dei lotti di produzione: quanti run fare entro un orizzonte, con quali limiti e perché.
// Ogni quantità candidata si ricalcola per intero con calcola(): arrotondamenti per lavoro, copie
// intere, tasse e compratori. Il costo di un run non si moltiplica per i run.
// I minuti del giocatore restano una misura a parte: non diventano ISK.
import { INDUSTRIA, MOTORE_INDUSTRIA, RICERCA, type Hub } from '../config'
import {
  caricaRicette,
  calcola,
  indiciDiCosto,
  prezziDiRiferimento,
  prezziPerRicette,
  venditaAggregata,
  venditaDalBook,
  venditeDelProdotto,
  type Calcolo,
  type Indici,
  type LivelloTech,
  type Parametri,
  type Ricetta,
} from './industria'
import { t } from './lingua'
import { inParallelo } from './mercato'
import type { Avanzamento } from './occasioni'
import { prezzoSopra } from './prezzi'
import type { RispostaFuzzwork } from './trasporto'

/** Che cosa conta di più nella scelta del lotto (e nella classifica: lo stesso criterio). */
export type ObiettivoLotto = 'utile' | 'rendimento' | 'rientro' | 'pocoLavoro'

export type TipoLimite = 'blueprint' | 'linee' | 'budget' | 'materiali' | 'compratori' | 'domanda' | 'calendario'

export interface Limite {
  tipo: TipoLimite
  run: number // run massimi per questo limite; Infinity = non limita
  stimato: boolean // viene da un dato aggregato o da un valore PROVVISORIO
}

export interface DatiLotto {
  ricetta: Ricetta
  par: Omit<Parametri, 'run'>
  prezzi: RispostaFuzzwork
  adjusted: Map<number, number>
  orizzonteGiorni: number
  cassa: number | null // ISK che puoi spendere per il lotto; null = non nota: il limite non si applica, e lo dico
  vendutiAlGiorno: number | null // pezzi al giorno nella regione dell'hub (storico); null = non noto
  quotaMercato: number // parte delle vendite che puoi prenderti (PROVVISORIA)
  scorte?: Map<number, number> // materiali che hai dove costruisci
  trasporto: boolean // costruisci lontano dalla stazione dell'hub: materiali all'andata, prodotti al ritorno
  oreViaggio?: number // ore per tratta quando c'è trasporto (senza: MOTORE_INDUSTRIA.oreTrasporto)
}

/**
 * Il viaggio dei materiali comprati nell'hub fino a dove costruisci (e dei prodotti al ritorno): in un
 * altro sistema le ore di trasporto, nella stessa stazione niente, in un'altra stazione o struttura dello
 * stesso sistema il tempo di uno spostamento. Senza la struttura esatta conta solo il sistema.
 */
export function viaggioDaHub(hub: Hub, sistema: number, luogo: number | null | undefined): { trasporto: boolean; oreViaggio: number } {
  if (sistema !== hub.sistema) return { trasporto: true, oreViaggio: MOTORE_INDUSTRIA.oreTrasporto }
  if (luogo && luogo !== hub.stazione) return { trasporto: true, oreViaggio: MOTORE_INDUSTRIA.oreSpostamento }
  return { trasporto: false, oreViaggio: 0 }
}

/** Ore per tratta di un lotto (0 se non c'è trasporto). */
export const oreDiViaggio = (d: Pick<DatiLotto, 'trasporto' | 'oreViaggio'>) =>
  d.trasporto ? (d.oreViaggio ?? MOTORE_INDUSTRIA.oreTrasporto) : 0

export interface ScorteUsate {
  id: number
  usati: number
  valore: number // quanto incasseresti vendendoli adesso, tassa tolta
  prudente: boolean // nessun compratore: valgono quanto ricomprarli, così l'utile non sembra più alto
}

export interface Stress {
  prodotto: number // utile con il prodotto che vale meno
  materiali: number // utile con i materiali da comprare che costano di più
  venditaLenta: number | null // utile per giorno di ciclo con la vendita due volte più lenta
  tutti: number // prodotto e materiali insieme
}

export interface ScenarioLotto {
  run: number
  calcolo: Calcolo
  scorte: ScorteUsate[]
  valoreScorte: number // costo opportunità delle scorte usate
  daComprare: number // materiali da comprare (cassa)
  cassa: number // ISK da spendere: materiali da comprare, tasse dei lavori, invenzione (tentativi interi)
  costoEconomico: number // costo del lotto con le scorte al loro valore di vendita: è il capitale impegnato
  utile: number // incassi − costo economico: quanto rende in più che vendere le scorte
  margine: number
  giorniProduzione: number // copie e invenzione (T2), poi i lavori sulle linee, trasporti inclusi
  giorniScienza: number // T2: copie e invenzione prima della produzione
  giorniVendita: number | null // null = vendite giornaliere non note
  giorniCiclo: number | null // dall'acquisto all'incasso
  oreLinea: number
  minutiAttivi: number
  perOraLinea: number
  perOraAttiva: number
  perGiornoCiclo: number | null
  rendimentoGiorno: number | null // utile / capitale impegnato / giorni del ciclo
  stress: Stress
}

export interface RisultatoLotto {
  obiettivo: ObiettivoLotto
  orizzonteGiorni: number
  limiti: Limite[]
  massimo: number // il limite più stretto (0 = nemmeno un run sta nei limiti)
  vincolo: TipoLimite | null // il limite che decide il massimo
  minimo: number | null // il lotto più piccolo con utile e margine minimo; null = nessuno entro il massimo
  candidati: ScenarioLotto[] // le quantità accettabili tra quelle ricalcolate per intero, dalla più piccola
  provate: number // quantità ricalcolate per intero tra 1 e il massimo
  completa: boolean // true: provate tutte; false: una scelta (vedi quantitaDaProvare)
  scelto: ScenarioLotto | null
  ripiego: boolean // l'obiettivo chiedeva un dato che manca (vendite): scelto per utile
  mancano: ('cassa' | 'vendite')[] // dati non noti: i limiti relativi non sono applicati
}

const GIORNO = 86_400

/** Un lotto di `run` run, ricalcolato per intero: costi, scorte, cassa, tempi, utile e stress. */
export function valutaLotto(d: DatiLotto, run: number): ScenarioLotto {
  const M = MOTORE_INDUSTRIA
  const c = calcola(d.ricetta, { ...d.par, run }, d.prezzi, d.adjusted)
  const tassa = d.par.tasse.vendita
  const scorte: ScorteUsate[] = []
  let risparmio = 0
  let valoreScorte = 0
  for (const m of c.materiali) {
    const usati = Math.min(m.quantita, Math.max(0, Math.floor(d.scorte?.get(m.id) ?? 0)))
    if (usati <= 0) continue
    const compratore = Number(d.prezzi[m.id]?.buy.max ?? 0)
    const prudente = !(compratore > 0)
    const valore = prudente ? usati * m.prezzo : usati * compratore * (1 - tassa)
    scorte.push({ id: m.id, usati, valore, prudente })
    risparmio += usati * m.prezzo
    valoreScorte += valore
  }
  const daComprare = Math.max(0, c.costoMateriali - risparmio)
  // Cassa: i tentativi d'invenzione sono interi e consumano le risorse anche se falliscono
  const cassa = daComprare + c.costoLavoro + (c.invenzione?.cassaTentativi ?? 0)
  const costoEconomico = c.costo - risparmio + valoreScorte
  const utile = c.ricavo - costoEconomico

  const trasporto = (2 * oreDiViaggio(d)) / 24
  // T2: la produzione parte quando arrivano le copie inventate (copia del T1, poi invenzione)
  const giorniScienza = c.invenzione ? ((c.invenzione.durataCopia ?? 0) + c.invenzione.durataInvenzione) / GIORNO : 0
  const giorniProduzione = giorniScienza + c.durata / GIORNO + trasporto
  const ritmo = d.vendutiAlGiorno !== null ? d.vendutiAlGiorno * d.quotaMercato : null
  const giorniVendita = d.par.modoVendita === 'subito' ? 0 : ritmo !== null && ritmo > 0 ? c.pezzi / ritmo : null
  const giorniCiclo = giorniVendita === null ? null : giorniProduzione + giorniVendita
  const minutiAttivi =
    M.minutiAcquisto +
    c.lavori.length * M.minutiPerLavoro +
    (c.invenzione ? (c.invenzione.lavoriCopia.length + c.invenzione.lavoriInvenzione.length) * M.minutiPerLavoro : 0) +
    (d.trasporto ? 2 * M.minutiTrasporto : 0) +
    (d.par.modoVendita === 'subito'
      ? M.minutiVenditaSubito
      : M.minutiOrdine + Math.ceil(giorniVendita ?? 1) * M.minutiAggiornamentoGiorno)
  const oreLinea = c.secondi / 3600
  const lenta = giorniVendita === null ? null : giorniProduzione + 2 * giorniVendita
  return {
    run,
    calcolo: c,
    scorte,
    valoreScorte,
    daComprare,
    cassa,
    costoEconomico,
    utile,
    margine: costoEconomico > 0 ? utile / costoEconomico : 0,
    giorniProduzione,
    giorniScienza,
    giorniVendita,
    giorniCiclo,
    oreLinea,
    minutiAttivi,
    perOraLinea: oreLinea > 0 ? utile / oreLinea : 0,
    perOraAttiva: utile / (minutiAttivi / 60),
    perGiornoCiclo: giorniCiclo !== null && giorniCiclo > 0 ? utile / giorniCiclo : null,
    rendimentoGiorno: giorniCiclo !== null && giorniCiclo > 0 && costoEconomico > 0 ? utile / costoEconomico / giorniCiclo : null,
    stress: {
      prodotto: c.ricavo * (1 - M.stressPrezzoProdotto) - costoEconomico,
      materiali: utile - daComprare * M.stressMateriali,
      venditaLenta: lenta !== null && lenta > 0 ? utile / lenta : null,
      tutti: c.ricavo * (1 - M.stressPrezzoProdotto) - costoEconomico - daComprare * M.stressMateriali,
    },
  }
}

/**
 * Il numero più grande tra 1 e `massimo` per cui `vale` è vera; 0 se non vale nemmeno per 1.
 * `vale` deve essere vera fino a un punto e poi falsa (un limite che cresce con i run).
 */
export function piuGrande(vale: (n: number) => boolean, massimo: number): number {
  if (!(massimo >= 1) || !vale(1)) return 0
  let basso = 1
  let alto = 2
  while (alto <= massimo && vale(alto)) {
    basso = alto
    alto *= 2
  }
  if (alto > massimo) {
    if (vale(massimo)) return massimo
    alto = massimo
  }
  while (alto - basso > 1) {
    const m = Math.floor((basso + alto) / 2)
    if (vale(m)) basso = m
    else alto = m
  }
  return basso
}

/**
 * Il numero più piccolo tra 1 e `massimo` per cui `vale` è vera (falsa fino a un punto, poi vera); null se nessuno.
 * Solo per condizioni che una volta vere restano vere: la convenienza di un lotto non lo è (V01), quindi
 * cercaLotto non la usa.
 */
export function piuPiccolo(vale: (n: number) => boolean, massimo: number): number | null {
  if (!(massimo >= 1) || !vale(massimo)) return null
  if (vale(1)) return 1
  let basso = 1 // falso
  let alto = massimo // vero
  while (alto - basso > 1) {
    const m = Math.floor((basso + alto) / 2)
    if (vale(m)) alto = m
    else basso = m
  }
  return alto
}

/** Il lotto è accettabile: rende, ha il margine minimo, si può fare e i dati sono completi. */
export function accettabile(s: ScenarioLotto): boolean {
  const c = s.calcolo
  return s.utile > 0 && s.margine >= INDUSTRIA.margineMinimo && c.eseguibile && !c.prezziMancanti && c.datiCompleti
}

/** Il valore secondo l'obiettivo (più alto = meglio); null se manca il dato che serve. */
export function punteggio(s: ScenarioLotto, obiettivo: ObiettivoLotto): number | null {
  switch (obiettivo) {
    case 'utile':
      return s.utile
    case 'rendimento':
      return s.rendimentoGiorno
    case 'rientro':
      return -(s.giorniCiclo ?? s.giorniProduzione) // prima torna la cassa, meglio è
    case 'pocoLavoro':
      return s.perOraAttiva
  }
}

/**
 * Le quantità da ricalcolare per intero tra 1 e `massimo`. La convenienza NON cresce o cala sempre
 * con i run (un secondo compratore peggiore, le scorte finite, una copia in più, un lavoro in più):
 * un lotto grande che perde non dice niente su quelli più piccoli. Così:
 * - fino a `MOTORE_INDUSTRIA.esplorazioneCompleta` run le provo tutte;
 * - oltre, una ricerca limitata e dichiarata: tutte le prime 32, una griglia che cresce del 15%, il
 *   massimo, le soglie dove i conti cambiano (compratori del book uno per uno, run di ogni copia,
 *   copie inventate, lavori divisi sulle linee, scorte che finiscono) e le quantità vicine (±1).
 */
export function quantitaDaProvare(d: DatiLotto, massimo: number): { quantita: number[]; completa: boolean } {
  const M = MOTORE_INDUSTRIA
  const massimoIntero = Math.floor(massimo)
  if (!(massimoIntero >= 1)) return { quantita: [], completa: true }
  if (massimoIntero <= M.esplorazioneCompleta)
    return { quantita: Array.from({ length: massimoIntero }, (_, i) => i + 1), completa: true }
  const r = d.ricetta
  const q = new Set<number>()
  const metti = (n: number) => {
    for (const x of [Math.floor(n) - 1, Math.floor(n), Math.ceil(n), Math.ceil(n) + 1])
      if (x >= 1 && x <= massimoIntero) q.add(x)
  }
  for (let n = 1; n <= 32; n++) q.add(n)
  for (let n = 32; n < massimoIntero; n = Math.ceil(n * 1.15)) metti(n)
  metti(massimoIntero)
  const perRun = Math.max(1, r.quantita)
  // Compratori: dove finisce ogni ordine d'acquisto, dal prezzo più alto
  if (d.par.modoVendita === 'subito') {
    if (d.par.book) {
      let pezzi = 0
      for (const o of d.par.book.ordini.filter((x) => x.is_buy_order && x.type_id === r.prodotto).sort((a, b) => b.price - a.price)) {
        pezzi += Math.max(0, o.volume_remain)
        metti(pezzi / perRun)
      }
    } else metti(Number(d.prezzi[r.prodotto]?.buy.volume ?? 0) / perRun)
  }
  // Copie: dove finisce ogni copia (un lavoro in più, un'altra ME)
  const mio = d.par.miei?.get(r.blueprint)
  let coperti = 0
  if (mio && !mio.originale)
    for (const x of [...(mio.runCopie?.length ? mio.runCopie : [mio.run])].sort((a, b) => b - a)) metti((coperti += Math.max(0, x)))
  // T2: ogni copia inventata in più (run per copia senza decryptor; le vicine coprono i decryptor)
  const passo = r.invenzione ? Math.max(1, r.invenzione.run) : 0
  for (let k = 1; passo > 0 && k <= 60; k++) metti(coperti + k * passo)
  // Lavori divisi sulle linee (più originali uguali)
  const linee = Math.max(1, Math.floor(d.par.linee ?? 1))
  for (let k = 1; linee > 1 && k <= 60; k++) metti(k * linee)
  // Scorte: dove finiscono (oltre si compra)
  for (const m of r.materiali) {
    const hai = Math.max(0, Math.floor(d.scorte?.get(m.id) ?? 0))
    if (hai > 0 && m.q > 0) metti(hai / m.q)
  }
  return { quantita: [...q].sort((a, b) => a - b), completa: false }
}

/**
 * Cerca il lotto: i limiti (blueprint, linee nell'orizzonte, cassa, materiali in vendita, compratori
 * o domanda), il lotto minimo che rende, e tra le quantità possibili la migliore per l'obiettivo.
 * I limiti fisici e di cassa crescono con i run e si cercano a metà; la convenienza no, e si cerca
 * fra le quantità di quantitaDaProvare (V01). `tetto` è un limite in più dato da chi chiama (il piano:
 * linee e laboratori già presi dai lotti prima).
 */
export function cercaLotto(d: DatiLotto, obiettivo: ObiettivoLotto, tetto?: number): RisultatoLotto {
  const M = MOTORE_INDUSTRIA
  const r = d.ricetta
  const memoria = new Map<number, ScenarioLotto>()
  const scenario = (n: number) => {
    let s = memoria.get(n)
    if (!s) memoria.set(n, (s = valutaLotto(d, n)))
    return s
  }
  const mancano: RisultatoLotto['mancano'] = []
  const limiti: Limite[] = []
  // Fin dove cercare: le linee non producono più di così nell'orizzonte (con margine), e mai oltre runMassimi
  const linee = Math.max(1, Math.floor(d.par.linee ?? 1))
  const soffitto = Math.min(
    M.runMassimi,
    Math.max(1, Math.ceil((2 * d.orizzonteGiorni * GIORNO * linee) / Math.max(1, scenario(1).calcolo.secondi))),
  )
  // Un limite che arriva al soffitto non decide niente: vale come «nessun limite» entro la ricerca
  const fin = (vale: (n: number) => boolean) => {
    const n = piuGrande(vale, soffitto)
    return n >= soffitto ? Infinity : n
  }

  // Blueprint: le copie T1 fanno solo i loro run; l'originale tutti; per il T2 le copie si inventano
  const mio = d.par.miei?.get(r.blueprint) ?? null
  limiti.push({ tipo: 'blueprint', run: mio && !mio.originale && !r.invenzione ? Math.max(0, mio.run) : Infinity, stimato: false })

  // Linee e calendario: la produzione (con i trasporti) deve finire entro l'orizzonte; un lavoro può durare più di un giorno
  limiti.push({ tipo: 'linee', run: fin((n) => scenario(n).giorniProduzione <= d.orizzonteGiorni), stimato: false })

  // Cassa: il picco di spesa è all'inizio (materiali, tasse dei lavori, invenzione)
  if (d.cassa === null) mancano.push('cassa')
  limiti.push({
    tipo: 'budget',
    run: d.cassa === null ? Infinity : fin((n) => scenario(n).cassa <= d.cassa!),
    stimato: false,
  })

  // Materiali: non più di quanto hai qui più quanto è in vendita nell'hub (volume aggregato: una stima)
  const disponibili = (id: number) =>
    Math.max(0, Math.floor(d.scorte?.get(id) ?? 0)) + Math.max(0, Math.floor(Number(d.prezzi[id]?.sell.volume ?? 0)))
  limiti.push({
    tipo: 'materiali',
    run: fin((n) => scenario(n).calcolo.materiali.every((m) => m.quantita <= disponibili(m.id))),
    stimato: true,
  })

  if (d.par.modoVendita === 'subito') {
    // Compratori: tutti quelli che ci sono adesso (con il book di CCP rispettando raggio e quantità minima)
    const tutti = 1e12
    const v = d.par.book
      ? venditaDalBook(r.prodotto, tutti, d.par.book, d.par.tasse.vendita)
      : venditaAggregata(d.prezzi[r.prodotto], tutti, d.par.tasse.vendita)
    limiti.push({ tipo: 'compratori', run: Math.floor(v.vendibili / r.quantita), stimato: !d.par.book })
  } else {
    // Domanda: il lotto si vende con la tua quota delle vendite e la cassa torna entro l'orizzonte
    if (d.vendutiAlGiorno === null) mancano.push('vendite')
    limiti.push({
      tipo: 'domanda',
      run:
        d.vendutiAlGiorno === null
          ? Infinity
          : fin((n) => (scenario(n).giorniCiclo ?? Infinity) <= d.orizzonteGiorni),
      stimato: true,
    })
  }
  if (tetto !== undefined) limiti.push({ tipo: 'calendario', run: Math.max(0, Math.floor(tetto)), stimato: false })

  const stretto = limiti.reduce((a, b) => (b.run < a.run ? b : a))
  const massimo = Math.min(soffitto, stretto.run)
  const vincolo = Number.isFinite(stretto.run) ? stretto.tipo : null

  // La convenienza: tutte le quantità da provare, ognuna ricalcolata per intero
  const { quantita, completa } = quantitaDaProvare(d, massimo)
  const ok = (n: number) => accettabile(scenario(n))
  const valore = (n: number) => punteggio(scenario(n), obiettivo)
  const accettate = quantita.filter(ok)
  let minimo: number | null = accettate[0] ?? null
  // Ricerca limitata: tra la quantità provata prima (che non va) e il minimo trovato non ho provato
  // tutto; cerco a metà, che trova il minimo esatto quando lì la convenienza cresce con i run
  if (!completa && minimo !== null && minimo > 1) {
    let basso = quantita[quantita.indexOf(minimo) - 1] ?? 0
    let alto = minimo
    while (alto - basso > 1) {
      const m = Math.floor((basso + alto) / 2)
      if (ok(m)) alto = m
      else basso = m
    }
    minimo = alto
  }
  // Il migliore per l'obiettivo; se a tutti manca il dato che serve (le vendite), il migliore per utile
  const ripiego = accettate.length > 0 && accettate.every((n) => valore(n) === null)
  const misura = (n: number) => (ripiego ? scenario(n).utile : (valore(n) ?? -Infinity))
  let scelto: number | null = null
  for (const n of accettate) if (scelto === null || misura(n) > misura(scelto)) scelto = n
  // Ricerca limitata: intorno al migliore provo le quantità a metà strada con le vicine, finché ce ne sono
  if (!completa && scelto !== null) {
    let i = 0
    for (let cambiato = true; cambiato && i < 40; i++) {
      cambiato = false
      const provate = [...memoria.keys()].filter((n) => n <= massimo).sort((a, b) => a - b)
      const k = provate.indexOf(scelto)
      for (const vicina of [provate[k - 1], provate[k + 1]]) {
        if (vicina === undefined || Math.abs(vicina - scelto) <= 1) continue
        const m = Math.floor((vicina + scelto) / 2)
        if (ok(m) && misura(m) > misura(scelto)) {
          scelto = m
          cambiato = true
          break
        }
      }
    }
  }
  const provate = [...memoria.keys()].filter((n) => n <= massimo)
  const candidati = provate
    .filter(ok)
    .sort((a, b) => a - b)
    .map(scenario)
  return {
    obiettivo,
    orizzonteGiorni: d.orizzonteGiorni,
    limiti,
    massimo,
    vincolo,
    minimo,
    candidati,
    provate: quantita.length,
    completa,
    scelto: scelto === null ? null : scenario(scelto),
    ripiego,
    mancano,
  }
}

// ---------- alternative dei materiali ----------

export interface Produzione {
  costo: number // materiali (comprati o prodotti a loro volta) e tasse dei lavori
  run: number
  avanzano: number // pezzi prodotti in più del necessario
  oreLinea: number // anche dei componenti prodotti sotto
  componenti: number // componenti prodotti a loro volta, sotto questo
  incompleto: boolean // manca un prezzo o un dato di CCP: il confronto non si fa
}

export interface AlternativaMateriale {
  id: number
  quantita: number
  subito: number | null // comprarli subito (null = non in vendita)
  conOrdine: number | null // ordine d'acquisto un poco sopra il miglior compratore, broker incluso: costa meno ma non sai quando
  scorte: number // pezzi che hai dove costruisci
  produrre: Produzione | null // null = non si costruisce, o ciclo tra componenti
  consiglio: 'scorte' | 'produci' | 'compra'
}

/** Le ricette dei componenti, fino a `profondita` livelli (per leggere i loro prezzi in una volta). */
export function ricetteCollegate(r: Ricetta, perProdotto: Map<number, Ricetta>, profondita = MOTORE_INDUSTRIA.profonditaComponenti): Ricetta[] {
  const viste = new Map<number, Ricetta>()
  const visita = (x: Ricetta, livello: number) => {
    if (livello <= 0) return
    for (const m of x.materiali) {
      const sub = perProdotto.get(m.id)
      if (sub && !viste.has(sub.prodotto) && sub.prodotto !== r.prodotto) {
        viste.set(sub.prodotto, sub)
        visita(sub, livello - 1)
      }
    }
  }
  visita(r, profondita)
  return [...viste.values()]
}

/**
 * Costo per produrre tu `quantita` pezzi di un componente: un lavoro con i tuoi ME e TE (o quelli
 * scelti), materiali comprati o prodotti a loro volta se costa abbastanza meno. I componenti già
 * in lavorazione sopra (`visitati`) non si riprendono: un ciclo si ferma lì.
 */
export function produzione(
  id: number,
  quantita: number,
  d: DatiLotto,
  perProdotto: Map<number, Ricetta>,
  profondita: number,
  visitati: ReadonlySet<number> = new Set(),
): Produzione | null {
  const sub = perProdotto.get(id)
  if (!sub || profondita <= 0 || visitati.has(id) || quantita <= 0) return null
  const run = Math.ceil(quantita / sub.quantita)
  const c = calcola(sub, { ...d.par, run, modoVendita: 'ordine', book: null, linee: 1 }, d.prezzi, d.adjusted)
  const sotto = new Set(visitati).add(id)
  let costo = c.costoLavoro + (c.invenzione?.costo ?? 0)
  let oreLinea = c.secondi / 3600
  let componenti = 0
  // Il prezzo di vendita del componente non serve qui: contano i suoi materiali e i dati di CCP
  let incompleto = c.qualita.mancanze.some((m) => m.tipo !== 'prezzo')
  for (const m of c.materiali) {
    const compra = m.prezzo > 0 ? m.totale : null
    const p = produzione(m.id, m.quantita, d, perProdotto, profondita - 1, sotto)
    if (p && !p.incompleto && (compra === null || p.costo < compra * (1 - MOTORE_INDUSTRIA.convieneProdurre))) {
      costo += p.costo
      oreLinea += p.oreLinea
      componenti += 1 + p.componenti
    } else if (compra !== null) costo += compra
    else incompleto = true
  }
  return { costo, run, avanzano: c.pezzi - quantita, oreLinea, componenti, incompleto }
}

/** Per ogni materiale del lotto: comprarlo subito, con un ordine, usare le scorte o produrlo tu. */
export function alternativeMateriali(d: DatiLotto, c: Calcolo, perProdotto: Map<number, Ricetta>): AlternativaMateriale[] {
  return c.materiali.map((m) => {
    const p = d.prezzi[m.id]
    const migliore = Number(p?.buy.max ?? 0)
    const scorte = Math.max(0, Math.floor(d.scorte?.get(m.id) ?? 0))
    const produrre = produzione(m.id, m.quantita, d, perProdotto, MOTORE_INDUSTRIA.profonditaComponenti)
    const subito = m.prezzo > 0 ? m.totale : null
    const conviene =
      produrre !== null && !produrre.incompleto && (subito === null || produrre.costo < subito * (1 - MOTORE_INDUSTRIA.convieneProdurre))
    return {
      id: m.id,
      quantita: m.quantita,
      subito,
      conOrdine: migliore > 0 ? m.quantita * prezzoSopra(migliore) * (1 + d.par.tasse.broker) : null,
      scorte,
      produrre,
      consiglio: scorte >= m.quantita ? 'scorte' : conviene ? 'produci' : 'compra',
    }
  })
}

// ---------- classifica ----------

export interface Proposta {
  dati: DatiLotto // i dati del lotto: il piano li riusa con le risorse che restano
  lotto: RisultatoLotto
  scelto: ScenarioLotto // il lotto consigliato
  vendutiAlGiorno: number
}

export interface RisultatoRicerca {
  proposte: Proposta[]
  indici: Indici
  nomi: Record<number, string>
  incompleti: number // prodotti esclusi perché manca un dato di CCP (prezzo di riferimento o indice)
  obiettivo: ObiettivoLotto
  orizzonteGiorni: number
}

/**
 * Classifica: per ogni prodotto il lotto migliore entro l'orizzonte, con lo stesso obiettivo del
 * calcolatore. Il primo filtro usa un run solo (veloce); poi ogni candidato si ricalcola per lotti interi.
 */
export async function cercaDaCostruire(
  hub: Hub,
  sistemaProduzione: number,
  cassa: number,
  par: Omit<Parametri, 'run' | 'indici'>,
  scelta: { soloConSkill: boolean; livelloTech: LivelloTech; soloMiei: boolean; obiettivo: ObiettivoLotto; orizzonteGiorni: number },
  avanza: Avanzamento,
  luogoProduzione: number | null = null, // la stazione o struttura esatta, se scelta
): Promise<RisultatoRicerca> {
  const viaggio = viaggioDaHub(hub, sistemaProduzione, luogoProduzione)
  avanza('1/4 · ' + t('Carico le ricette dei blueprint…'))
  const d = await caricaRicette()
  const [adjusted, indici] = await Promise.all([prezziDiRiferimento(), indiciDiCosto(sistemaProduzione)])
  const miei = par.miei
  const ricette = d.ricette.filter(
    (r) =>
      (scelta.livelloTech === 'tutti' || (scelta.livelloTech === 'T2') === (r.tech === 2)) &&
      // I tuoi: il blueprint, o per il T2 quello T1 da cui inventarlo.
      (!scelta.soloMiei || !miei || miei.has(r.blueprint) || (!!r.invenzione && miei.has(r.invenzione.blueprintT1))),
  )

  avanza('2/4 · ' + t('Prezzi di materiali e prodotti…'))
  const prezzi = await prezziPerRicette(hub, ricette, (s) => avanza('2/4 · ' + s))

  // Primo filtro con un run: un calcolo con dati di CCP mancanti non entra (sarebbe ottimista), lo conto.
  // Il margine minimo vale sul lotto intero (con più run gli arrotondamenti pesano meno): qui basta che renda.
  const calcolati = ricette.map((r) => calcola(r, { ...par, run: 1, indici }, prezzi, adjusted))
  const incompleti = calcolati.filter((c) => !c.prezziMancanti && !c.datiCompleti).length
  const candidati = calcolati
    .filter(
      (c) =>
        !c.prezziMancanti &&
        c.datiCompleti &&
        c.eseguibile &&
        c.margine > 0 &&
        c.margine <= INDUSTRIA.margineMassimo &&
        Number(prezzi[c.ricetta.prodotto]?.sell.orderCount ?? 0) >= RICERCA.ordiniMinimiPerLato &&
        (!scelta.soloConSkill || c.skillMancanti.length === 0),
    )
    .sort((a, b) => b.profittoOra - a.profittoOra)
    .slice(0, INDUSTRIA.daVerificare)

  avanza('3/4 · ' + t('Controllo quanto si vende ogni prodotto…'))
  const proposte: Proposta[] = []
  let fatti = 0
  await inParallelo(candidati, 6, async (c) => {
    try {
      const v = await venditeDelProdotto(hub, c.ricetta.prodotto)
      if (v.costante && v.vecchio && v.alGiorno >= INDUSTRIA.vendutiMinimi) {
        const dati: DatiLotto = {
          ricetta: c.ricetta,
          par: { ...par, indici },
          prezzi,
          adjusted,
          orizzonteGiorni: scelta.orizzonteGiorni,
          cassa,
          vendutiAlGiorno: v.alGiorno,
          quotaMercato: INDUSTRIA.quotaMercato,
          ...viaggio,
        }
        const lotto = cercaLotto(dati, scelta.obiettivo)
        const s = lotto.scelto
        if (s && s.margine <= INDUSTRIA.margineMassimo) proposte.push({ dati, lotto, scelto: s, vendutiAlGiorno: v.alGiorno })
      }
    } catch {
      /* prodotto senza storico: lo saltiamo */
    }
    if (++fatti % 10 === 0)
      avanza('3/4 · ' + t('Vendite reali: {fatti}/{totale} oggetti controllati', { fatti, totale: candidati.length }))
  })

  avanza('4/4 · ' + t('Preparo la classifica…'))
  const valore = (p: Proposta) => (p.lotto.ripiego ? p.scelto.utile : (punteggio(p.scelto, scelta.obiettivo) ?? -Infinity))
  proposte.sort((a, b) => valore(b) - valore(a) || b.scelto.utile - a.scelto.utile)
  return {
    proposte: proposte.slice(0, INDUSTRIA.quanti),
    indici,
    nomi: d.nomi,
    incompleti,
    obiettivo: scelta.obiettivo,
    orizzonteGiorni: scelta.orizzonteGiorni,
  }
}
