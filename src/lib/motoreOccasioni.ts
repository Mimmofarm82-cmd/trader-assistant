/** Motore 2: un solo riferimento, scenari dichiarati, costi e quantità ricalcolati per ogni lotto.
 * Nessun effetto, rete o stato globale. Le bande sono scenari di sensibilità, NON intervalli statistici.
 */
import { costiGiro, normalizzaStoria, parametriValidi, stressGiro,
  type CostiGiro, type DatiTrading, type GiornoTrading, type ParametriTrading, type ValutazioneTrading } from './logicaTrading.ts'
import { prezzoValido } from './prezzi.ts'
import { applica, eCondizione, type Campo, type Gruppo, type Strategia, type Valori } from './strategie.ts'
import { MOTORE_OCCASIONI } from '../configMotore.ts'

export type ProfiloMotore = 'prudente' | 'equilibrato' | 'aggressivo'
export type ObiettivoMotore = 'scambi' | 'profitto' | 'rendimento' | 'pocoLavoro' | 'velocita'
export type FiduciaMotore = 'bassa' | 'media' | 'alta'

// Limiti di decisione PROVVISORI (in config.ts). Lo stile non aumenta la domanda ipotizzata.
export const POLITICHE_MOTORE = MOTORE_OCCASIONI.politiche

export interface EvidenzaLato {
  acquisto: boolean
  fattore: number
  affidabilita: 'media' | 'alta'
  ordini: number
  giorni: number
}
export interface InputMotore {
  dati: DatiTrading
  parametri: ParametriTrading
  evidenza: EvidenzaLato[]
}
export interface ContestoMotore {
  profilo: ProfiloMotore
  obiettivo: ObiettivoMotore
  /** Una sola applicazione del tempo disponibile al flusso. Non è una probabilità. */
  fattoreTempo?: number
}
export interface LottoMotore {
  quantita: number
  costi: CostiGiro
  stress: CostiGiro
  giorniAcquisto: number
  giorniVendita: number
  giorni: { lento: number; riferimento: number; rapido: number }
  alGiorno: { prudente: number; riferimento: number; favorevole: number }
  modificheAlGiorno: number
  interventiAlGiorno: number
}
export interface DecisioneMotore {
  versione: 2
  input: InputMotore
  contesto: ContestoMotore
  ammissibile: boolean
  motivi: ('dati' | 'prezzi' | 'storico' | 'frequenza' | 'bolla' | 'lato' | 'lontano' | 'flusso' | 'budget' | 'margine' | 'stress' | 'poco')[]
  fiducia: FiduciaMotore
  origineFlussi: { acquisto: 'ipotesi' | 'calibrato'; vendita: 'ipotesi' | 'calibrato' }
  volumeRegione: number
  scambiRegione: number | null // compravendite al giorno nella regione; null = storico senza questo dato
  lati: LatiScambi | null // quanti scambi con i compratori e quanti con i venditori; null = forbice troppo stretta per dirlo
  raggiunti?: Raggiunti | null // giorni con scambi vicino ai tuoi prezzi; null = forbice stretta, controllo non fatto
  flussi: { acquisto: number; vendita: number; lento: number; rapido: number }
  parametriCosti: ParametriTrading
  minimoEconomico: number
  massimo: number
  massimoFlusso?: number // il massimo per i tempi dello scenario lento, prima del capitale
  lotto: LottoMotore | null
  regole?: { strategia: Strategia; categoria: string | null; rischio: 'basso' | 'medio' | 'alto' }
  vincoli?: { compraMax: number | null; vendiMax: number | null }
}

const GIORNO = 86_400_000
const positivo = (x: number) => Number.isFinite(x) && x > 0
const mediana = (x: number[]) => {
  const s = [...x].sort((a,b) => a-b), i = Math.floor(s.length/2)
  return s.length ? s.length % 2 ? s[i] : (s[i-1]+s[i])/2 : 0
}

export interface MisureStorico {
  storia: GiornoTrading[] // ultimi 30 giorni completi
  attivi: GiornoTrading[] // quelli con scambi
  recente: GiornoTrading[] // ultimi 7 giorni completi
  volumeRegione: number // pezzi al giorno
  scambiRegione: number | null // compravendite al giorno
}

/**
 * Pezzi e compravendite al giorno nella regione. Divisori di calendario e mediana: il più basso dei tre,
 * così una fiammata isolata non conta. Le compravendite (order_count di CCP) dicono quanto spesso si muove il
 * mercato: un oggetto da 1.000 pezzi al giorno in 3 scambi lascia un ordine fermo per ore.
 */
export function misureStorico(storiaGrezza: GiornoTrading[], ora: number): MisureStorico {
  const ieri = Math.floor(ora/GIORNO)*GIORNO-GIORNO
  const storia = normalizzaStoria(storiaGrezza, ora).filter(g => Date.parse(g.data) >= ieri-29*GIORNO)
  const attivi = storia.filter(g => g.volume > 0)
  const recente = storia.filter(g => Date.parse(g.data) >= ieri-6*GIORNO)
  const volumeRegione = Math.min(storia.reduce((s,g)=>s+g.volume,0)/30,
    recente.reduce((s,g)=>s+g.volume,0)/7, mediana(attivi.map(g=>g.volume)))
  const conScambi = attivi.length > 0 && attivi.every(g => Number.isFinite(g.scambi) && g.scambi! >= 0)
  const scambiRegione = conScambi ? Math.min(storia.reduce((s,g)=>s+(g.scambi ?? 0),0)/30,
    recente.reduce((s,g)=>s+(g.scambi ?? 0),0)/7, mediana(attivi.map(g=>g.scambi!))) : null
  return { storia, attivi, recente, volumeRegione, scambiRegione }
}

/** Quota degli scambi con i compratori (riempiono il tuo ordine di acquisto) e con i venditori (il tuo di vendita). */
export interface LatiScambi { acquisto: number; vendita: number }

/**
 * Da che lato si è scambiato negli ultimi 7 giorni: dove cade il prezzo medio (pesato sui pezzi) fra il tuo
 * prezzo di acquisto e quello di vendita. Vicino alla vendita: quasi tutti comprano dai venditori e pochi vendono
 * ai compratori. Solo con una forbice larga: se è stretta, il prezzo che si muove nei giorni confonde la stima.
 */
export function latiScambi(recente: GiornoTrading[], acquisto: number, vendita: number, forbiceMinima: number): LatiScambi | null {
  if (!(vendita > acquisto) || (vendita-acquisto)/vendita < forbiceMinima) return null
  const pezzi = recente.reduce((s,g)=>s+g.volume,0)
  if (!(pezzi > 0)) return null
  const media = recente.reduce((s,g)=>s+g.media*g.volume,0)/pezzi
  const lato = Math.min(1, Math.max(0, (media-acquisto)/(vendita-acquisto)))
  return { acquisto: 1-lato, vendita: lato }
}

/**
 * In quanti degli ultimi 7 giorni si è scambiato vicino ai tuoi prezzi: il prezzo più basso del giorno entro un
 * quarto della forbice dal tuo prezzo di acquisto (qualcuno ha venduto così in basso), il più alto entro un quarto
 * dal tuo di vendita. null con una forbice stretta, dove conta di più il prezzo che si muove nei giorni.
 */
export function giorniRaggiunti(recente: GiornoTrading[], acquisto: number, vendita: number, forbiceMinima: number,
  tolleranza: number): Raggiunti | null {
  if (!(vendita > acquisto) || (vendita-acquisto)/vendita < forbiceMinima) return null
  const margine = (vendita-acquisto)*tolleranza, attivi = recente.filter(g => g.volume > 0)
  return { acquisto: attivi.filter(g => g.basso <= acquisto+margine).length,
    vendita: attivi.filter(g => g.alto >= vendita-margine).length, giorni: attivi.length }
}

/** Giorni (fra gli ultimi 7 con scambi) in cui si è scambiato vicino al tuo prezzo di acquisto e a quello di vendita. */
export interface Raggiunti { acquisto: number; vendita: number; giorni: number }

/** Controlli di integrità invarianti rispetto a stile, obiettivo e strategia personale. */
export function valutaMotore(input: InputMotore, contesto: ContestoMotore, ora = Date.now()): DecisioneMotore {
  const { dati: d, parametri: p, evidenza } = input
  const politica = POLITICHE_MOTORE[contesto.profilo]
  const fattoreTempo = contesto.fattoreTempo ?? 1
  const lato = (acquisto: boolean) => evidenza.find(x => x.acquisto === acquisto &&
    (x.affidabilita === 'media' || x.affidabilita === 'alta') && x.ordini >= 3 && x.giorni >= 5 && positivo(x.fattore))
  const buy = lato(true), sell = lato(false)
  const fiducia = buy && sell ? buy.affidabilita === 'alta' && sell.affidabilita === 'alta' && buy.ordini>=5 && sell.ordini>=5 && buy.giorni>=14 && sell.giorni>=14 ? 'alta' : 'media' : 'bassa'
  const bande = MOTORE_OCCASIONI.bande[fiducia]
  const parametriCosti = { ...p, margineMinimo: Math.max(p.margineMinimo, politica?.margine ?? 1),
    ribassoStress: Math.max(p.ribassoStress, politica?.ribasso ?? 1) }
  const r: DecisioneMotore = { versione: 2, input, contesto, ammissibile: false, motivi: [], fiducia,
    origineFlussi: { acquisto: buy ? 'calibrato' : 'ipotesi', vendita: sell ? 'calibrato' : 'ipotesi' },
    volumeRegione: 0, scambiRegione: null, lati: null, raggiunti: null, flussi: { acquisto: 0, vendita: 0, lento: bande[0], rapido: bande[1] },
    parametriCosti, minimoEconomico: 0, massimo: 0, lotto: null }
  const scarta = (m: DecisioneMotore['motivi'][number]) => { r.motivi.push(m); return r }
  if (!politica || !['scambi','profitto','rendimento','pocoLavoro','velocita'].includes(contesto.obiettivo) ||
      !parametriValidi(p) || !positivo(d.budget) || !Number.isFinite(ora) ||
      (d.scambiMinimi !== undefined && !(d.scambiMinimi >= 0)) ||
      !positivo(fattoreTempo) || fattoreTempo > 1 ||
      !Number.isFinite(d.tasse.broker) || d.tasse.broker < 0 || !Number.isFinite(d.tasse.vendita) || d.tasse.vendita < 0 ||
      d.tasse.broker+d.tasse.vendita >= 1) return scarta('dati')
  if (!d.prezziConfermati || !Number.isFinite(d.oraPrezzi) || d.oraPrezzi > ora+60_000 ||
      ora-d.oraPrezzi > p.massimaEtaPrezziMs) return scarta('dati')
  if (!positivo(d.acquisto) || !positivo(d.vendita) || d.vendita <= d.acquisto ||
      !prezzoValido(d.acquisto) || !prezzoValido(d.vendita)) return scarta('prezzi')
  const ieri = Math.floor(ora/GIORNO)*GIORNO-GIORNO
  const { storia, attivi, recente, volumeRegione, scambiRegione } = misureStorico(d.storia, ora)
  if (attivi.length < p.giorniAttiviMinimi || !storia.length ||
      ieri-Date.parse(storia.at(-1)!.data) > p.massimoRitardoStoricoGiorni*GIORNO) return scarta('storico')
  // Divisori di calendario; la mediana limita una fiammata isolata, senza inventare scambi locali.
  r.volumeRegione = volumeRegione
  r.scambiRegione = scambiRegione
  if (scambiRegione !== null && scambiRegione < (d.scambiMinimi ?? MOTORE_OCCASIONI.frequenza.scambiMinimi)) return scarta('frequenza')
  if (d.vendita > mediana(attivi.map(g=>g.alto))*p.massimoPrezzoSuStorico ||
      d.vendita > Math.max(...attivi.map(g=>g.alto))) return scarta('bolla')

  // Con una forbice larga, quanti scambi riempiono il tuo ordine di acquisto e quanti quello di vendita
  const { forbiceMinima, quotaMinima } = MOTORE_OCCASIONI.lati
  r.lati = latiScambi(recente, d.acquisto, d.vendita, forbiceMinima)
  if (r.lati && Math.min(r.lati.acquisto, r.lati.vendita) < quotaMinima) return scarta('lato')
  const pr = MOTORE_OCCASIONI.raggiunti
  r.raggiunti = giorniRaggiunti(recente, d.acquisto, d.vendita, pr.forbiceMinima, pr.tolleranza)
  if (r.raggiunti && Math.min(r.raggiunti.acquisto, r.raggiunti.vendita) < pr.giorniMinimi) return scarta('lontano')

  // Gli estremi giornalieri non misurano il volume al tuo prezzo: NON diventano probabilità di fill.
  // La quota del lato stimata può solo rallentare il flusso, mai accelerarlo.
  const quota = (e: EvidenzaLato | undefined) => Math.min(1, p.quotaPersonale*(e?.fattore ?? 1))
  // Se ai tuoi prezzi si scambia solo in alcuni giorni, il flusso è solo quella parte dei giorni
  const parteGiorni = (n: number | undefined) => r.raggiunti && r.raggiunti.giorni > 0 ? Math.min(1, (n ?? 0)/r.raggiunti.giorni) : 1
  const latoAcquisto = Math.min(p.quotaFlussoAcquisto, r.lati?.acquisto ?? 1)*parteGiorni(r.raggiunti?.acquisto)
  const latoVendita = Math.min(1-p.quotaFlussoAcquisto, r.lati?.vendita ?? 1)*parteGiorni(r.raggiunti?.vendita)
  r.flussi.acquisto = r.volumeRegione*p.quotaStazione*latoAcquisto*quota(buy)*fattoreTempo
  r.flussi.vendita = r.volumeRegione*p.quotaStazione*latoVendita*quota(sell)*fattoreTempo
  const perPezzoLento = 1/(r.flussi.acquisto*bande[0])+1/(r.flussi.vendita*bande[0])
  const maxFlusso = Math.floor(politica.giorniLenti/perPezzoLento)
  if (!Number.isSafeInteger(maxFlusso) || maxFlusso < 1) return scarta('flusso')
  r.massimoFlusso = maxFlusso
  let lo=0, hi=Math.min(maxFlusso, Math.floor(d.budget/d.acquisto))
  if (!Number.isSafeInteger(hi)) return scarta('dati')
  while (lo<hi) {
    const q=lo+Math.ceil((hi-lo)/2)
    try { if (costoLotto(r,q).capitaleNecessario<=d.budget) lo=q; else hi=q-1 }
    catch { hi=q-1 }
  }
  r.massimo=lo
  if (lo<1) return scarta('budget')
  const grande = calcolaLotto(r,lo)
  if (!grande) {
    const c=costoLotto(r,lo)
    return scarta(c.netto<=0 || c.rendimento<parametriCosti.margineMinimo ? 'margine' : 'stress')
  }
  // Costo monotono distinto dalla redditività: piccoli lotti nulli NON eliminano lotti grandi.
  let minimo=1, massimo=lo
  while (minimo<massimo) {
    const q=minimo+Math.floor((massimo-minimo)/2)
    if (calcolaLotto(r,q)) massimo=q; else minimo=q+1
  }
  r.minimoEconomico=minimo
  // Il lotto più grande è quello che guadagna di più al giorno: se nemmeno lui arriva al minimo, non vale il lavoro
  if (grande.alGiorno.prudente < profittoMinimo(r)) return scarta('poco')
  r.lotto=grande
  r.ammissibile=true
  return r
}

/** ISK al giorno (scenario prudente) sotto i quali un lotto non vale il lavoro: una parte del capitale per oggetto,
 *  fino a un tetto (il lavoro di un ordine non cresce col capitale). */
export const profittoMinimo = (d: DecisioneMotore) =>
  Math.min(d.input.dati.budget*MOTORE_OCCASIONI.profittoMinimo.quota, MOTORE_OCCASIONI.profittoMinimo.massimo)

export function costoLotto(d: DecisioneMotore, q: number): CostiGiro {
  return costiGiro(d.input.dati.acquisto,d.input.dati.vendita,q,d.input.dati.tasse,d.parametriCosti)
}

/** La stessa funzione governa scheda, filtri, classifica e portafoglio. */
export function calcolaLotto(d: DecisioneMotore, q: number): LottoMotore | null {
  if (!Number.isSafeInteger(q) || q<1 || (d.massimo>0 && q>d.massimo) ||
      !positivo(d.flussi.acquisto) || !positivo(d.flussi.vendita)) return null
  try {
    const costi=costoLotto(d,q), stress=stressGiro(costi,d.input.dati.tasse,d.parametriCosti)
    if (costi.capitaleNecessario>d.input.dati.budget || costi.netto<=0 ||
        costi.rendimento<d.parametriCosti.margineMinimo || stress.netto<0) return null
    const giorniAcquisto=q/d.flussi.acquisto, giorniVendita=q/d.flussi.vendita
    const somma=giorniAcquisto+giorniVendita, min=d.parametriCosti.giorniMinimiPerGiro
    const giorni={ lento: Math.max(min,somma/d.flussi.lento), riferimento: Math.max(min,somma),
      rapido: Math.max(min,somma/d.flussi.rapido) }
    if (giorni.lento>POLITICHE_MOTORE[d.contesto.profilo].giorniLenti+1e-8) return null
    if(d.vincoli?.compraMax!==undefined&&d.vincoli.compraMax!==null&&giorniAcquisto/d.flussi.lento>d.vincoli.compraMax+1e-8)return null
    if(d.vincoli?.vendiMax!==undefined&&d.vincoli.vendiMax!==null&&giorniVendita/d.flussi.lento>d.vincoli.vendiMax+1e-8)return null
    const lotto:LottoMotore = { quantita:q,costi,stress,giorniAcquisto,giorniVendita,giorni,
      alGiorno:{ prudente:stress.netto/giorni.lento,riferimento:costi.netto/giorni.riferimento,favorevole:costi.netto/giorni.rapido },
      modificheAlGiorno:(d.parametriCosti.modificheAcquisto+d.parametriCosti.modificheVendita)/giorni.riferimento,
      interventiAlGiorno:(2+d.parametriCosti.modificheAcquisto+d.parametriCosti.modificheVendita)/giorni.riferimento }
    if(d.regole&&!applica(d.regole.strategia.gruppo,valoriLotto(d,lotto)).passa)return null
    return lotto
  } catch { return null }
}

export function valoriLotto(d:DecisioneMotore,l:LottoMotore):Valori {
  return {categoria:d.regole?.categoria??null,rischio:d.regole?.rischio??null,affidabilita:d.fiducia,
    margine:l.costi.rendimento*100,volume:d.volumeRegione,capitale:l.costi.capitaleNecessario,
    durata:l.giorni.lento,profitto:l.alGiorno.prudente,cambi:l.modificheAlGiorno}
}

/** Quantità campionate, punti di cambio del tempo minimo e soglie delle strategie E/O. */
export function quantitaCandidate(d:DecisioneMotore,massimo=d.massimo):number[] {
  const min=d.minimoEconomico,qs=new Set<number>([min,massimo])
  if(massimo<min)return []
  for(const [limite,flusso] of [[d.vincoli?.compraMax,d.flussi.acquisto],[d.vincoli?.vendiMax,d.flussi.vendita]]){
    if(typeof limite==='number'&&Number.isFinite(limite)&&typeof flusso==='number'){
      const q=Math.floor(limite*flusso*d.flussi.lento)
      for(const x of [q-1,q,q+1])qs.add(x)
    }
  }
  if(massimo-min<=64)for(let q=min;q<=massimo;q++)qs.add(q)
  else {
    for(let q=min;q<massimo;q=Math.max(q+1,Math.ceil(q*1.5)))qs.add(q)
    const giorno=1/d.flussi.acquisto+1/d.flussi.vendita
    for(const f of [1,d.flussi.lento,d.flussi.rapido]){
      const q=d.parametriCosti.giorniMinimiPerGiro*f/giorno
      for(const x of [Math.floor(q)-1,Math.floor(q),Math.ceil(q),Math.ceil(q)+1])qs.add(x)
    }
    if(d.regole){
      const senza={...d,regole:undefined,vincoli:undefined}
      const valore=(campo:Campo,q:number)=>{const l=calcolaLotto(senza,q);return l?valoriLotto(senza,l)[campo]:null}
      const visita=(g:Gruppo)=>{for(const r of g.regole){
        if(!eCondizione(r)){visita(r);continue}
        if(typeof r.valore!=='number'||!['capitale','durata','profitto','cambi','margine'].includes(r.campo))continue
        const a=valore(r.campo,min),b=valore(r.campo,massimo)
        if(typeof a!=='number'||typeof b!=='number'||a===b)continue
        const crescente=b>a,target=r.valore
        let lo=min,hi=massimo
        while(lo<hi){const q=lo+Math.floor((hi-lo)/2),v=valore(r.campo,q)
          if(typeof v!=='number')break
          if(crescente?v>=target:v<=target)hi=q;else lo=q+1
        }
        for(const q of [lo-1,lo,lo+1])qs.add(q)
      }}
      visita(d.regole.strategia.gruppo)
    }
  }
  return [...qs].filter(q=>Number.isSafeInteger(q)&&q>=min&&q<=massimo).sort((a,b)=>a-b)
}

/**
 * Fascia di scambi al giorno: 0 sotto il doppio del minimo (50–100), poi 1 (100–200), 2 (200–400), 3 (400–800),
 * 4 (800–1.600)… Ogni fascia raddoppia: 900 e 1.200 scambi al giorno sono «tanti» allo stesso modo.
 */
export function fasciaScambi(scambi: number | null): number {
  // Fasce che raddoppiano attorno a 50 scambi al giorno: … 12,5-25 (-2), 25-50 (-1), 50-100 (0), 100-200 (1) …
  const base = MOTORE_OCCASIONI.frequenza.scambiMinimi
  return scambi !== null && scambi > 0 ? Math.floor(Math.log2(scambi/base)) : -99
}

/**
 * Ordine della classifica fra due decisioni con un lotto (negativo = a prima). «Più scambiati»: prima la fascia
 * di scambi al giorno più alta, nella stessa fascia il profitto (così un oggetto da 750 scambi e 4.700 ISK al
 * giorno non passa davanti a uno da 470 scambi e 2,8 milioni); gli altri obiettivi con il loro valore.
 */
export function ordineMotore(a: DecisioneMotore, b: DecisioneMotore, obiettivo: ObiettivoMotore): number {
  if (!a.lotto || !b.lotto) return 0
  if (obiettivo === 'scambi') return fasciaScambi(b.scambiRegione ?? null)-fasciaScambi(a.scambiRegione ?? null) ||
    b.lotto.alGiorno.prudente-a.lotto.alGiorno.prudente
  return valoreMotore(b.lotto,obiettivo)-valoreMotore(a.lotto,obiettivo)
}

/** Valore di un lotto per l'obiettivo; «Più scambiati» sceglie la quantità come «Profitto al giorno». */
export function valoreMotore(l: LottoMotore, obiettivo: ObiettivoMotore): number {
  if (obiettivo==='rendimento') return l.alGiorno.prudente/l.costi.capitaleNecessario
  if (obiettivo==='velocita') return -l.giorni.lento
  if (obiettivo==='pocoLavoro') return l.alGiorno.prudente/l.interventiAlGiorno
  return l.alGiorno.prudente
}

/** Quantità adatta all'obiettivo prima della classifica, non solo il massimo acquistabile. */
export function scegliLottoMotore(d: DecisioneMotore): LottoMotore | null {
  if (!d.ammissibile || !d.lotto) return null
  let migliore:LottoMotore|null=null
  for(const q of quantitaCandidate(d)){
    const l=calcolaLotto(d,q)
    if(!l||l.alGiorno.prudente<profittoMinimo(d))continue
    if(!migliore){migliore=l;continue}
    const a=valoreMotore(l,d.contesto.obiettivo),b=valoreMotore(migliore,d.contesto.obiettivo)
    if(a>b+1e-12 || (Math.abs(a-b)<=1e-12&&l.alGiorno.prudente>migliore.alGiorno.prudente+1e-8))migliore=l
  }
  return migliore
}

/** Adattatore per le schermate storiche: nessun percorso ricalcola una formula diversa. */
export function valutazioneCompatibile(d: DecisioneMotore, l=d.lotto): ValutazioneTrading {
  const p=d.input.parametri
  return { ammissibile:d.ammissibile && l!==null,motivi:d.motivi,quantita:l?.quantita??0,volumeRegione:d.volumeRegione,
    acquistiAlGiornoIpotizzati:d.flussi.acquisto,venditeAlGiornoIpotizzate:d.flussi.vendita,
    giorniAcquisto:l?.giorniAcquisto??Infinity,giorniVendita:l?.giorniVendita??Infinity,giorniGiro:l?.giorni.riferimento??Infinity,
    profittoGiornaliero:l?.alGiorno.riferimento??0,profittoStress:l?.stress.netto??0,costi:l?.costi??null,
    ipotesi:{quotaStazione:p.quotaStazione,quotaPersonale:p.quotaPersonale,quotaFlussoAcquisto:p.quotaFlussoAcquisto} }
}
