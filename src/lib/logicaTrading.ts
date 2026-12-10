/**
 * Station trading: calcoli puri, nessuna rete, nessun accesso al client o ai dati personali.
 * Le soglie PROVVISORIE sono in config.ts e vengono passate esplicitamente.
 * Il profitto/giorno è uno SCENARIO: ESI non misura il flusso della singola stazione.
 */
export interface ParametriTrading {
  quotaStazione: number
  quotaPersonale: number
  // Quota personale per lato, corretta dai tuoi riempimenti veri (apprendimento): senza, vale quotaPersonale
  quotaPersonaleAcquisto?: number
  quotaPersonaleVendita?: number
  quotaFlussoAcquisto: number
  giorniAcquistoMassimi: number
  giorniVenditaMassimi: number
  giorniMinimiPerGiro: number
  modificheAcquisto: number
  modificheVendita: number
  scostamentoPerModifica: number
  scontoReinserimento: number
  commissioneMinima: number
  margineMinimo: number
  ribassoStress: number
  massimoPrezzoSuStorico: number
  giorniAttiviMinimi: number
  massimoRitardoStoricoGiorni: number
  massimaEtaPrezziMs: number
}

export interface TariffeTrading { broker: number; vendita: number }
export interface GiornoTrading { data: string; media: number; alto: number; basso: number; volume: number; scambi?: number } // scambi: quante compravendite nel giorno (order_count di CCP)
export interface CostiGiro {
  quantita: number
  prezzoAcquistoFinale: number
  prezzoVenditaFinale: number
  acquisto: number
  venditaLorda: number
  brokerAcquisto: number
  brokerVendita: number
  reinserimenti: number
  tassaVendita: number
  capitaleNecessario: number
  netto: number
  rendimento: number
}

export interface DatiTrading {
  acquisto: number
  vendita: number
  budget: number // capitale disponibile PER QUESTO oggetto, già distinto dal saldo totale
  tasse: TariffeTrading
  storia: GiornoTrading[] // storico della REGIONE, non della stazione
  prezziConfermati: boolean
  oraPrezzi: number
  ora?: number
  scambiMinimi?: number // scambi al giorno minimi di questa ricerca (più bassi negli hub piccoli); senza, MOTORE_OCCASIONI.frequenza.scambiMinimi
}

export type MotivoScarto = 'dati' | 'prezzi' | 'storico' | 'frequenza' | 'bolla' | 'lato' | 'lontano' | 'flusso' | 'budget' | 'margine' | 'stress' | 'poco'
export interface ValutazioneTrading {
  ammissibile: boolean
  motivi: MotivoScarto[]
  quantita: number
  volumeRegione: number
  acquistiAlGiornoIpotizzati: number
  venditeAlGiornoIpotizzate: number
  giorniAcquisto: number
  giorniVendita: number
  giorniGiro: number
  profittoGiornaliero: number
  profittoStress: number
  costi: CostiGiro | null
  ipotesi: {
    quotaStazione: number
    quotaPersonale: number
    quotaFlussoAcquisto: number
    quotaPersonaleAcquisto?: number
    quotaPersonaleVendita?: number
  }
}

const GIORNO = 86_400_000
const finito = (n: number) => Number.isFinite(n)
const positivo = (n: number) => finito(n) && n > 0
const frazione = (n: number) => finito(n) && n >= 0 && n < 1
const intero = (n: number) => Number.isSafeInteger(n) && n >= 0
const centesimiSu = (n: number) => Math.ceil((n - 1e-8) * 100) / 100

export function parametriValidi(p: ParametriTrading): boolean {
  return positivo(p.quotaStazione) && p.quotaStazione <= 1 &&
    positivo(p.quotaPersonale) && p.quotaPersonale <= 1 &&
    (p.quotaPersonaleAcquisto === undefined || (positivo(p.quotaPersonaleAcquisto) && p.quotaPersonaleAcquisto <= 1)) &&
    (p.quotaPersonaleVendita === undefined || (positivo(p.quotaPersonaleVendita) && p.quotaPersonaleVendita <= 1)) &&
    positivo(p.quotaFlussoAcquisto) && p.quotaFlussoAcquisto < 1 &&
    positivo(p.giorniAcquistoMassimi) && positivo(p.giorniVenditaMassimi) &&
    positivo(p.giorniMinimiPerGiro) && intero(p.modificheAcquisto) && intero(p.modificheVendita) &&
    p.modificheAcquisto <= 100 && p.modificheVendita <= 100 &&
    frazione(p.scostamentoPerModifica) && frazione(p.scontoReinserimento) &&
    finito(p.commissioneMinima) && p.commissioneMinima >= 0 &&
    frazione(p.margineMinimo) && frazione(p.ribassoStress) &&
    p.massimoPrezzoSuStorico >= 1 && finito(p.massimoPrezzoSuStorico) &&
    intero(p.giorniAttiviMinimi) && p.giorniAttiviMinimi <= 30 &&
    intero(p.massimoRitardoStoricoGiorni) && positivo(p.massimaEtaPrezziMs)
}

/** Fee CCP per l'intera quantità RIMANENTE, non per l'unità già venduta. */
export function costoReinserimento(
  vecchioPrezzo: number, nuovoPrezzo: number, rimanenti: number,
  broker: number, sconto: number, minimo: number,
): number {
  if (!positivo(vecchioPrezzo) || !positivo(nuovoPrezzo) || !intero(rimanenti) ||
      !frazione(broker) || !frazione(sconto) || !finito(minimo) || minimo < 0)
    throw new RangeError('Dati reinserimento non validi')
  if (rimanenti === 0 || vecchioPrezzo === nuovoPrezzo) return 0
  return centesimiSu(Math.max(minimo,
    rimanenti * (Math.max(0, broker * (nuovoPrezzo - vecchioPrezzo)) + (1 - sconto) * broker * nuovoPrezzo)))
}

/** Scenario prudente: tutte le modifiche previste avvengono prima dei riempimenti. */
export function costiGiro(
  acquisto: number, vendita: number, quantita: number,
  tasse: TariffeTrading, p: ParametriTrading,
): CostiGiro {
  if (!positivo(acquisto) || !positivo(vendita) || !intero(quantita) || quantita === 0 ||
      !frazione(tasse.broker) || !frazione(tasse.vendita) || tasse.broker + tasse.vendita >= 1 || !parametriValidi(p))
    throw new RangeError('Dati del giro non validi')
  let compra = acquisto, vendi = vendita, reinserimenti = 0
  for (let i = 0; i < p.modificheAcquisto; i++) {
    const nuovo = compra * (1 + p.scostamentoPerModifica)
    reinserimenti += costoReinserimento(compra, nuovo, quantita, tasse.broker, p.scontoReinserimento, p.commissioneMinima)
    compra = nuovo
  }
  for (let i = 0; i < p.modificheVendita; i++) {
    const nuovo = vendi * (1 - p.scostamentoPerModifica)
    reinserimenti += costoReinserimento(vendi, nuovo, quantita, tasse.broker, p.scontoReinserimento, p.commissioneMinima)
    vendi = nuovo
  }
  // Gli scostamenti sono uno stress di prezzo continuo, NON prezzi da copiare nel gioco.
  const brokerAcquisto = centesimiSu(Math.max(p.commissioneMinima, acquisto * quantita * tasse.broker))
  const brokerVendita = centesimiSu(Math.max(p.commissioneMinima, vendita * quantita * tasse.broker))
  const comprato = centesimiSu(compra * quantita)
  const venditaLorda = vendi * quantita
  const tassaVendita = centesimiSu(venditaLorda * tasse.vendita)
  const capitaleNecessario = centesimiSu(comprato + brokerAcquisto + brokerVendita + reinserimenti)
  const netto = Math.floor((venditaLorda - tassaVendita - capitaleNecessario) * 100) / 100
  if (![comprato, venditaLorda, capitaleNecessario, netto].every(finito) ||
      Math.max(comprato, venditaLorda, capitaleNecessario) * 100 > Number.MAX_SAFE_INTEGER)
    throw new RangeError('Importi fuori dalla precisione supportata')
  return { quantita, prezzoAcquistoFinale: compra, prezzoVenditaFinale: vendi, acquisto: comprato,
    venditaLorda, brokerAcquisto, brokerVendita, reinserimenti, tassaVendita,
    capitaleNecessario, netto, rendimento: netto / capitaleNecessario }
}

/** Ribasso DOPO il piano: conserva le fee già pagate e aggiunge il nuovo reinserimento. */
export function stressGiro(base: CostiGiro, tasse: TariffeTrading, p: ParametriTrading): CostiGiro {
  const prezzo = base.prezzoVenditaFinale * (1 - p.ribassoStress)
  const extra = p.ribassoStress > 0 ? costoReinserimento(base.prezzoVenditaFinale, prezzo,
    base.quantita, tasse.broker, p.scontoReinserimento, p.commissioneMinima) : 0
  const venditaLorda = prezzo * base.quantita
  const tassaVendita = centesimiSu(venditaLorda * tasse.vendita)
  const capitaleNecessario = centesimiSu(base.capitaleNecessario + extra)
  const netto = Math.floor((venditaLorda - tassaVendita - capitaleNecessario) * 100) / 100
  return { ...base, prezzoVenditaFinale: prezzo, venditaLorda, tassaVendita,
    reinserimenti: base.reinserimenti + extra, capitaleNecessario, netto, rendimento: netto / capitaleNecessario }
}

function mediana(v: number[]): number {
  if (!v.length) return 0
  const s = [...v].sort((a, b) => a - b), m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Ordina, deduplica e scarta giorni futuri/incompleti; non inventa prezzi mancanti. */
export function normalizzaStoria(storia: GiornoTrading[], ora: number): GiornoTrading[] {
  const oggi = new Date(ora).toISOString().slice(0, 10)
  const giorni = new Map<string, GiornoTrading>()
  for (const g of storia) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(g.data) || !finito(Date.parse(g.data)) ||
        new Date(g.data).toISOString().slice(0, 10) !== g.data || g.data >= oggi ||
        !positivo(g.media) || !positivo(g.alto) || !positivo(g.basso) || g.basso > g.media || g.media > g.alto ||
        !intero(g.volume)) continue
    giorni.set(g.data, g)
  }
  return [...giorni.values()].sort((a, b) => a.data.localeCompare(b.data))
}

export function valutaTrading(d: DatiTrading, p: ParametriTrading): ValutazioneTrading {
  const ora = d.ora ?? Date.now()
  const r: ValutazioneTrading = { ammissibile: false, motivi: [], quantita: 0, volumeRegione: 0,
    acquistiAlGiornoIpotizzati: 0, venditeAlGiornoIpotizzate: 0, giorniAcquisto: Infinity,
    giorniVendita: Infinity, giorniGiro: Infinity, profittoGiornaliero: 0, profittoStress: 0, costi: null,
    ipotesi: { quotaStazione: p.quotaStazione, quotaPersonale: p.quotaPersonale, quotaFlussoAcquisto: p.quotaFlussoAcquisto,
      quotaPersonaleAcquisto: p.quotaPersonaleAcquisto, quotaPersonaleVendita: p.quotaPersonaleVendita } }
  const scarta = (m: MotivoScarto) => { r.motivi.push(m); return r }
  if (!parametriValidi(p) || !finito(ora) || !positivo(d.budget) ||
      !frazione(d.tasse.broker) || !frazione(d.tasse.vendita)) return scarta('dati')
  if (!d.prezziConfermati || !finito(d.oraPrezzi) || d.oraPrezzi > ora + 60_000 ||
      ora - d.oraPrezzi > p.massimaEtaPrezziMs) return scarta('dati')
  if (!positivo(d.acquisto) || !positivo(d.vendita) || d.vendita <= d.acquisto) return scarta('prezzi')
  const ieriMs = Math.floor(ora / GIORNO) * GIORNO - GIORNO
  const da30 = new Date(ieriMs - 29 * GIORNO).toISOString().slice(0, 10)
  const da7 = new Date(ieriMs - 6 * GIORNO).toISOString().slice(0, 10)
  const storia = normalizzaStoria(d.storia, ora).filter((g) => g.data >= da30)
  const attivi = storia.filter((g) => g.volume > 0)
  const ultimo = storia.at(-1)
  if (!ultimo || attivi.length < p.giorniAttiviMinimi ||
      ieriMs - Date.parse(ultimo.data) > p.massimoRitardoStoricoGiorni * GIORNO) return scarta('storico')
  const u7 = storia.filter((g) => g.data >= da7)
  // Divisori di calendario: un giorno senza transazioni vale volume zero.
  r.volumeRegione = Math.min(storia.reduce((s, g) => s + g.volume, 0) / 30,
    u7.reduce((s, g) => s + g.volume, 0) / 7)
  const tipico = mediana(attivi.map((g) => g.alto))
  if (!positivo(tipico) || d.vendita > tipico * p.massimoPrezzoSuStorico) return scarta('bolla')
  const toccatoAcquisto = attivi.filter((g) => g.basso <= d.acquisto).length / 30
  const toccatoVendita = attivi.filter((g) => g.alto >= d.vendita).length / 30
  // Sono IPOTESI, non fill probability: gli estremi giornalieri non identificano i due lati del flusso.
  // Ogni lato con la sua quota personale: i dati degli acquisti non accelerano le vendite.
  const flussoStazione = r.volumeRegione * p.quotaStazione
  r.acquistiAlGiornoIpotizzati = flussoStazione * (p.quotaPersonaleAcquisto ?? p.quotaPersonale) * p.quotaFlussoAcquisto * toccatoAcquisto
  r.venditeAlGiornoIpotizzate = flussoStazione * (p.quotaPersonaleVendita ?? p.quotaPersonale) * (1 - p.quotaFlussoAcquisto) * toccatoVendita
  const massimoFlusso = Math.floor(Math.min(
    r.acquistiAlGiornoIpotizzati * p.giorniAcquistoMassimi,
    r.venditeAlGiornoIpotizzate * p.giorniVenditaMassimi))
  if (massimoFlusso < 1) return scarta('flusso')
  // Ricerca binaria: le commissioni minime rendono errato dividere solo per il prezzo unitario.
  let basso = 0, alto = Math.min(massimoFlusso, Math.floor(d.budget / d.acquisto))
  if (!intero(alto)) return scarta('dati')
  while (basso < alto) {
    const q = basso + Math.ceil((alto - basso) / 2)
    try {
      if (costiGiro(d.acquisto, d.vendita, q, d.tasse, p).capitaleNecessario <= d.budget) basso = q
      else alto = q - 1
    } catch { alto = q - 1 }
  }
  r.quantita = basso
  if (r.quantita < 1) return scarta('budget')
  r.costi = costiGiro(d.acquisto, d.vendita, r.quantita, d.tasse, p)
  r.giorniAcquisto = r.quantita / r.acquistiAlGiornoIpotizzati
  r.giorniVendita = r.quantita / r.venditeAlGiornoIpotizzate
  r.giorniGiro = Math.max(p.giorniMinimiPerGiro, r.giorniAcquisto + r.giorniVendita)
  r.profittoGiornaliero = r.costi.netto / r.giorniGiro
  r.profittoStress = stressGiro(r.costi, d.tasse, p).netto
  if (r.costi.netto <= 0 || r.costi.rendimento < p.margineMinimo) r.motivi.push('margine')
  if (r.profittoStress < 0) r.motivi.push('stress')
  r.ammissibile = r.motivi.length === 0
  return r
}

export interface CandidatoCapitale {
  typeId: number; gruppo: string; costo: number; quantitaMassima: number; priorita: number
  costoTotale?: (quantita: number) => number // monotono: tiene conto delle commissioni minime
}
export interface Esposizione { typeId: number; gruppo: string; capitaleACosto: number }
export interface LimitiCapitale { riserva: number; quotaOggetto: number; quotaGruppo: number; quotaTotale: number; slotPerOggetto: number }

/**
 * cash = SALDO LIQUIDO: non sottrarre di nuovo l'escrow già detratto dal gioco.
 * posizioni = escrow + merci a COSTO, mai al prezzo di vendita sperato.
 */
export function allocaCapitale(candidati: CandidatoCapitale[], cash: number, posizioni: Esposizione[],
  slotLiberi: number | null, limiti: LimitiCapitale) {
  if (!finito(cash) || cash < 0 || !frazione(limiti.riserva) ||
      !positivo(limiti.quotaOggetto) || limiti.quotaOggetto > 1 ||
      !positivo(limiti.quotaGruppo) || limiti.quotaGruppo > 1 ||
      !positivo(limiti.quotaTotale) || limiti.quotaTotale > 1 ||
      !intero(limiti.slotPerOggetto) || limiti.slotPerOggetto < 1 ||
      (slotLiberi !== null && !intero(slotLiberi)) ||
      posizioni.some((x) => !intero(x.typeId) || !finito(x.capitaleACosto) || x.capitaleACosto < 0))
    throw new RangeError('Dati capitale non validi')
  const impegnato = posizioni.reduce((s, x) => s + x.capitaleACosto, 0)
  const patrimonioTrading = cash + impegnato
  const riservaISK = cash * limiti.riserva
  let disponibile = Math.max(0, Math.min(cash - riservaISK, patrimonioTrading * limiti.quotaTotale - impegnato))
  const perOggetto = new Map<number, number>(), perGruppo = new Map<string, number>()
  for (const p of posizioni) {
    perOggetto.set(p.typeId, (perOggetto.get(p.typeId) ?? 0) + p.capitaleACosto)
    perGruppo.set(p.gruppo, (perGruppo.get(p.gruppo) ?? 0) + p.capitaleACosto)
  }
  const parti: { typeId: number; quantita: number; capitale: number }[] = []
  // Slot ignoti: nessuna proposta eseguibile; mai assumere ordini infiniti.
  const massimo = slotLiberi === null ? 0 : Math.floor(slotLiberi / limiti.slotPerOggetto)
  const visti = new Set<number>()
  for (const c of [...candidati].sort((a, b) => b.priorita - a.priorita || a.typeId - b.typeId)) {
    if (parti.length >= massimo) break
    if (visti.has(c.typeId) || !positivo(c.priorita) || !positivo(c.costo) || !intero(c.quantitaMassima)) continue
    visti.add(c.typeId)
    const quota = Math.max(0, Math.min(disponibile,
      patrimonioTrading * limiti.quotaOggetto - (perOggetto.get(c.typeId) ?? 0),
      patrimonioTrading * limiti.quotaGruppo - (perGruppo.get(c.gruppo) ?? 0)))
    let basso = 0, alto = c.quantitaMassima
    while (basso < alto) {
      const q = basso + Math.ceil((alto - basso) / 2)
      const costo = c.costoTotale ? c.costoTotale(q) : q * c.costo
      if (positivo(costo) && costo <= quota) basso = q
      else alto = q - 1
    }
    const quantita = basso
    if (quantita < 1) continue
    const capitale = c.costoTotale ? c.costoTotale(quantita) : quantita * c.costo
    disponibile -= capitale
    perOggetto.set(c.typeId, (perOggetto.get(c.typeId) ?? 0) + capitale)
    perGruppo.set(c.gruppo, (perGruppo.get(c.gruppo) ?? 0) + capitale)
    parti.push({ typeId: c.typeId, quantita, capitale })
  }
  const investito = parti.reduce((s, p) => s + p.capitale, 0)
  return { parti, investito, liberi: cash - investito, riservaISK, slotDaVerificare: slotLiberi === null }
}

/** Convenienza marginale: non modificare un ordine solo per essere primo. */
export function convieneModificare(costo: number, guadagnoAggiuntivoScenario: number, margineSicurezza: number): boolean {
  return finito(costo) && costo >= 0 && positivo(guadagnoAggiuntivoScenario) &&
    finito(margineSicurezza) && margineSicurezza >= 1 && guadagnoAggiuntivoScenario > costo * margineSicurezza
}
