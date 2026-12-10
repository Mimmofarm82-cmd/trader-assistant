// Motore «Cerca occasioni» per lo station trading:
// compri con un ordine di acquisto appena sopra il migliore,
// rivendi con un ordine di vendita appena sotto il migliore, nella stessa stazione.
// Solo oggetti che si scambiano spesso, perché gli ordini non restino fermi: lo storico (letto una volta al
// giorno) si chiede ai più attivi in stazione, e si verificano gli ordini solo di chi si scambia abbastanza.
//
// Fonti: ESI (elenco oggetti, storico vendite, nomi) e Fuzzwork Market
// (riassunto dei prezzi per stazione, servizio gratuito della community).
import { LOGICA_TRADING, MOTORE_OCCASIONI, RICERCA, SCENARI_TRADING, SCENARIO_RIFERIMENTO, type Hub, type ScenarioTrading } from '../config'
import { perAttivita, perScambi, potenziale, preliminari, sogliaScambi, type Frequente, type Preliminare } from './candidatiOccasioni'
import { storiaMercato } from './storiaMercato'
import { esiGet, esiGetTutte, esiPost, orariEsi } from './esi'
import { normalizzaStoria, type GiornoTrading, type ValutazioneTrading, type TariffeTrading } from './logicaTrading'
import { t } from './lingua'
import { inParallelo } from './mercato'
import { prezzoSopra, prezzoSotto } from './prezzi'
import {
  analizza,
  livelloRischio,
  segnaleGuerraPrezzi,
  type GiornoStorico,
  type Rischio,
  type Segnale,
} from './rischi'
import { type Fattore, type Misure } from './punteggio'
import type { Tasse } from './tasse'
import { salti } from './impostazioni'
import { chiaveCalibrazione } from './apprendimento'
import { leggiCalibrazioni } from './osservazioni'
import { misureStorico, ordineMotore, valutaMotore, scegliLottoMotore, valutazioneCompatibile, type DecisioneMotore, type ProfiloMotore, type ObiettivoMotore } from './motoreOccasioni'
import type { Punteggio } from './punteggio'
import type { Strategia } from './strategie'

export interface Occasione {
  motore?: DecisioneMotore
  typeId: number
  nome: string
  prezzoAcquisto: number // il prezzo a cui piazzare l'ordine di acquisto
  prezzoVendita: number // il prezzo a cui piazzare l'ordine di vendita
  guadagnoUnitario: number // netto, tasse incluse
  margine: number // guadagno / costo
  volumeGiornaliero: number // media degli ultimi 30 giorni nella regione
  pezziAlGiorno: number // nome legacy: quantità PER GIRO, vedere valutazioneTrading.giorniGiro
  profittoGiornaliero: number
  investimento: number // ISK necessari per un giro
  concorrentiAcquisto: number
  concorrentiVendita: number
  merceInVendita: number // pezzi in vendita in stazione, di tutti i venditori
  prezzoSubitoAcquisto: number // per comprare subito: il venditore più economico
  prezzoSubitoVendita: number // per vendere subito: il compratore migliore
  quotaAcquisti: number // parte delle vendite che va agli ordini di acquisto (velocità)
  storia: GiornoStorico[] // ultimi 30 giorni, per il grafico
  media30: number
  variazione7: number
  segnali: Segnale[]
  rischio: Rischio
  misure: Misure // tutto ciò che serve all'algoritmo di scelta
  profittoAtteso: number // profitto stimato corretto per il rischio
  fattori: Fattore[] // cosa ha abbassato il profitto atteso
  prezzi: FontePrezzi
  valutazioneTrading?: ValutazioneTrading // dello scenario applicato
  scenari?: Partial<Record<ScenarioTrading, ValutazioneTrading>> // tutte e tre, per cambiare scenario senza rifare la ricerca
  tariffeTrading?: TariffeTrading
  categoriaTrading?: string
  // Tarata sui tuoi ordini veri in questa stazione (fattore sulla quota personale), se i dati bastano
  // Correzioni dai tuoi riempimenti, una per lato che ha dati sufficienti
  calibrazione?: { acquisto: boolean; fattore: number; affidabilita: 'media' | 'alta'; ordini: number; giorni: number }[]
}

/** Da dove vengono i prezzi di compra e vendi */
export interface FontePrezzi {
  fonte: 'ccp' | 'fuzzwork' // ccp = ordini veri letti adesso; fuzzwork = riassunto, può avere mezz'ora
  ora: number
  esche: number // ordini-esca ignorati
}

interface OrdineEsi {
  order_id?: number
  location_id: number
  system_id: number
  issued: string
  is_buy_order: boolean
  price: number
  volume_remain: number
  min_volume?: number
  range: string
}

interface LatoFuzzwork {
  max: string
  min: string
  orderCount: string
  volume: string
}
type RispostaFuzzwork = Record<string, { buy: LatoFuzzwork; sell: LatoFuzzwork }>

export type Avanzamento = (testo: string) => void

/** Filtri scelti da te nella ricerca delle occasioni (null = nessun limite). */
export interface FiltriRicerca {
  categoria: string | null // ramo principale del mercato, nome inglese di CCP (es. «Ammunition & Charges»)
  prezzoMin: number | null // prezzo d'acquisto per pezzo, ISK
  prezzoMax: number | null
  margineMin: number | null // frazione: 0,1 = 10%
  pezziGiornoMin: number | null // pezzi venduti al giorno nella regione
  tipi: number[] | null // ricerca per nome: solo questi oggetti, anche se non convengono
}

export const NESSUN_FILTRO: FiltriRicerca = {
  categoria: null,
  prezzoMin: null,
  prezzoMax: null,
  margineMin: null,
  pezziGiornoMin: null,
  tipi: null,
}

/** Ramo principale del mercato di un oggetto (es. «Ships»), o null se non è sul mercato. */
export async function categoriaDi(typeId: number): Promise<string | null> {
  const info = await infoOggetto(typeId)
  return info.market_group_id ? ((await percorsoGruppo(info.market_group_id))[0] ?? null) : null
}

const cache = new Map<string, { quando: number; dati: Occasione[] }>()
const DIECI_MINUTI = 10 * 60_000

export interface RapportoRicerca {
  universo: number; candidati: number; verificati: number; risultati: number
  esclusi: Record<string, number>; erroriRete: number; limiteRaggiunto: boolean
  sogliaScambi: number // scambi al giorno minimi usati (più bassi negli hub piccoli)
}
export interface OpzioniRicerca { signal?: AbortSignal; rapporto?: (r: RapportoRicerca) => void }

/** Scoperta ampia e verifica ESI. Fuzzwork è solo un indice: non autorizza mai un acquisto. */
export async function cercaOccasioni(
  hub: Hub, budget: number, tasse: Tasse, avanza: Avanzamento, forza=false,
  filtri: FiltriRicerca=NESSUN_FILTRO, tipiGiaImpegnati: ReadonlySet<number>=new Set(), opzioni: OpzioniRicerca={},
): Promise<Occasione[]> {
  const { signal }=opzioni
  const attivo=()=>signal?.throwIfAborted()
  attivo()
  if (!Number.isFinite(budget)||budget<=0) throw new RangeError(t('Inserisci un capitale valido.'))
  const calibrazioni=leggiCalibrazioni()
  const chiave=`v4:${hub.stazione}:${budget}:${tasse.vendita}:${tasse.broker}:${JSON.stringify(filtri)}:${[...tipiGiaImpegnati].sort().join(',')}:${JSON.stringify([...calibrazioni])}`
  const c=cache.get(chiave)
  if (!forza&&c&&Date.now()-c.quando<DIECI_MINUTI) return c.dati
  const fr=MOTORE_OCCASIONI.frequenza
  const rapporto:RapportoRicerca={universo:0,candidati:0,verificati:0,risultati:0,esclusi:{},erroriRete:0,limiteRaggiunto:false,
    // Cercando per nome si guarda l'oggetto scelto anche se si scambia meno: la soglia è la più bassa
    sogliaScambi:filtri.tipi?fr.scambiMinimiHubPiccoli:fr.scambiMinimi}
  const scarta=(motivo:string)=>{rapporto.esclusi[motivo]=(rapporto.esclusi[motivo]??0)+1}
  avanza(t('1/5 · Leggo gli oggetti della regione…'))
  const tipi=filtri.tipi??await esiGetTutte<number>(`/markets/${hub.regione}/types`,false,signal)
  rapporto.universo=tipi.length
  const prezzi:RispostaFuzzwork={}
  const blocchi:number[][]=[]
  for(let i=0;i<tipi.length;i+=1000)blocchi.push(tipi.slice(i,i+1000))
  await inParallelo(blocchi,3,async b=>{
    attivo()
    const r=await fetch(`https://market.fuzzwork.co.uk/aggregates/?station=${hub.stazione}&types=${b.join(',')}`,{signal})
    if(!r.ok)throw new Error(t('Il servizio prezzi (Fuzzwork) ha risposto {stato}',{stato:r.status}))
    Object.assign(prezzi,await r.json())
  })
  const tutti=preliminari(prezzi,tasse,budget,{impegnati:tipiGiaImpegnati,perNome:!!filtri.tipi,margineMassimo:RICERCA.margineMassimo},scarta)
  // Storico di CCP: letto una volta al giorno per oggetto (storiaMercato), convertito una volta per ricerca
  const ora=Date.now()
  const storie=new Map<number,GiornoTrading[]>()
  const leggiStoria=async(typeId:number)=>{
    let s=storie.get(typeId)
    if(!s){
      s=normalizzaStoria((await storiaMercato(hub.regione,typeId)).map(g=>({data:g.date,media:g.average,alto:g.highest,basso:g.lowest,volume:g.volume,scambi:g.order_count})),ora)
      storie.set(typeId,s)
    }
    return s
  }
  let candidati:Preliminare[]
  if(filtri.tipi)candidati=tutti
  else{
    // 1. Solo oggetti che si scambiano spesso, perché un ordine non resti fermo. Lo storico si legge ai più
    //    attivi in stazione (più ordini su entrambi i lati); gli altri quasi mai si scambiano abbastanza.
    const daLeggere=perAttivita(tutti).slice(0,RICERCA.storieDaLeggere)
    for(let i=daLeggere.length;i<tutti.length;i++)scarta('attivita')
    avanza(t('2/5 · Leggo quanto si scambia ogni oggetto…'))
    const quota=LOGICA_TRADING.quotaStazione*LOGICA_TRADING.quotaPersonale*(1-LOGICA_TRADING.quotaFlussoAcquisto)
    const misurati:{x:Preliminare;m:ReturnType<typeof misureStorico>}[]=[]
    let letti=0
    await inParallelo(daLeggere,8,async x=>{
      attivo()
      try{
        const m=misureStorico(await leggiStoria(x.typeId),ora)
        if(m.attivi.length<LOGICA_TRADING.giorniAttiviMinimi)scarta('storico')
        else misurati.push({x,m})
      }catch(e){attivo();rapporto.erroriRete++;scarta('lettura-fallita');if(e instanceof DOMException&&e.name==='AbortError')throw e}
      finally{letti++;if(letti%50===0||letti===daLeggere.length)avanza(t('Letti {fatti}/{totale} storici',{fatti:letti,totale:daLeggere.length}))}
    })
    attivo()
    // Negli hub piccoli pochi oggetti arrivano a 50 scambi al giorno: la soglia scende fino a far entrare i più scambiati
    rapporto.sogliaScambi=sogliaScambi(misurati.flatMap(({m})=>m.scambiRegione===null?[]:[m.scambiRegione]),
      fr.scambiMinimi,fr.scambiMinimiHubPiccoli,fr.oggetti)
    const frequenti:Frequente[]=[]
    for(const {x,m} of misurati){
      if(m.scambiRegione!==null&&m.scambiRegione<rapporto.sogliaScambi)scarta('frequenza')
      else if(m.volumeRegione<(filtri.pezziGiornoMin??0))scarta('filtri')
      else frequenti.push({p:x,scambi:m.scambiRegione??0,valore:potenziale(x,m.volumeRegione,quota,budget,RICERCA.margineMassimo)})
    }
    // 2. Fra questi, i più scambiati (a parità chi può far girare più ISK al giorno); poi il filtro per
    //    categoria, a blocchi
    const ordine=perScambi(frequenti).map(x=>x.p)
    const selezionati:Preliminare[]=[]
    for(let i=0;i<ordine.length&&selezionati.length<RICERCA.candidatiDaVerificare;i+=24){
      const blocco=ordine.slice(i,i+24)
      const ammessi=new Set<number>()
      await inParallelo(blocco,4,async x=>{
        attivo()
        if(!filtri.categoria||(await categoriaDi(x.typeId).catch(()=>null))===filtri.categoria)ammessi.add(x.typeId)
      })
      selezionati.push(...blocco.filter(x=>ammessi.has(x.typeId)))
    }
    candidati=selezionati.slice(0,RICERCA.candidatiDaVerificare)
    rapporto.limiteRaggiunto=tutti.length>daLeggere.length||ordine.length>candidati.length
  }
  rapporto.candidati=candidati.length
  avanza(t('3/5 · Verifico gli ordini veri dei più scambiati…'))
  const risultati:Occasione[]=[]
  await inParallelo(candidati,4,async k=>{
    attivo()
    try {
      if(!await prodottoNormale(k.typeId)){scarta('categoria');return}
      attivo()
      const percorso=`/markets/${hub.regione}/orders?type_id=${k.typeId}&order_type=all`
      const [storia,ordini]=await Promise.all([leggiStoria(k.typeId),esiGetTutte<OrdineEsi>(percorso,false,signal)])
      attivo()
      const distanze=new Map<number,number>()
      const sistemi=[...new Set(ordini.filter(x=>x.is_buy_order&&x.location_id!==hub.stazione&&x.system_id!==hub.sistema&&/^\d+$/.test(x.range)).map(x=>x.system_id))]
      await inParallelo(sistemi,3,async id=>{attivo();distanze.set(id,await salti(id,hub.sistema))})
      attivo()
      const vivo=prezziVivi(ordini,hub,0,distanze)
      if(!vivo){scarta('book');return}
      const acquisto=prezzoSopra(vivo.migliorAcquisto),vendita=prezzoSotto(vivo.migliorVendita)
      if(acquisto>=vivo.migliorVendita||vendita<=vivo.migliorAcquisto||vendita<=acquisto){scarta('incrocio');return}
      if((filtri.prezzoMin!==null&&acquisto<filtri.prezzoMin)||(filtri.prezzoMax!==null&&acquisto>filtri.prezzoMax)){scarta('filtri');return}
      const evidenza=([true,false] as const).flatMap(acquisto=>{
        const x=calibrazioni.get(chiaveCalibrazione(k.typeId,hub.stazione,acquisto))
        return x&&x.affidabilita!=='bassa'?[{acquisto,fattore:x.fattore,affidabilita:x.affidabilita,ordini:x.ordini,giorni:x.giorni}]:[]
      })
      const input={dati:{acquisto,vendita,budget,tasse,storia,prezziConfermati:true,oraPrezzi:orariEsi(percorso)?.dati.getTime()??0,
        scambiMinimi:rapporto.sogliaScambi},parametri:parametriScenario('prudente'),evidenza}
      // Mantengo la materia prima anche se un profilo più stretto la scarterà nella pagina.
      const motore=valutaMotore(input,{profilo:'aggressivo',obiettivo:'profitto'})
      if(!motore.ammissibile||!motore.lotto){scarta(motore.motivi[0]??'non-valutabile');return}
      const v=valutazioneCompatibile(motore),c=motore.lotto.costi
      if(motore.volumeRegione<(filtri.pezziGiornoMin??0)||c.rendimento<(filtri.margineMin??0)){scarta('filtri');return}
      const a=analizza(storia,acquisto,vendita,motore.volumeRegione,vivo.merceInVendita,vivo.venditori)
      const cambi=ordini.filter(x=>x.location_id===hub.stazione&&Date.parse(x.issued)>Date.now()-3_600_000).length
      const s=segnaleGuerraPrezzi(cambi)
      if(s)a.segnali.push(s)
      const o:Occasione={typeId:k.typeId,nome:'',motore,prezzoAcquisto:acquisto,prezzoVendita:vendita,
        guadagnoUnitario:c.netto/v.quantita,margine:c.rendimento,volumeGiornaliero:motore.volumeRegione,
        pezziAlGiorno:v.quantita,profittoGiornaliero:v.profittoGiornaliero,investimento:c.capitaleNecessario,
        concorrentiAcquisto:vivo.compratori,concorrentiVendita:vivo.venditori,merceInVendita:vivo.merceInVendita,
        prezzoSubitoAcquisto:vivo.migliorVendita,prezzoSubitoVendita:vivo.migliorAcquisto,quotaAcquisti:LOGICA_TRADING.quotaFlussoAcquisto,
        storia,media30:a.media30,variazione7:a.variazione7,segnali:a.segnali,
        rischio:livelloRischio(a.segnali),profittoAtteso:motore.lotto.alGiorno.prudente,fattori:[],
        prezzi:{fonte:'ccp',ora:input.dati.oraPrezzi,esche:0},valutazioneTrading:v,tariffeTrading:tasse,
        categoriaTrading:await categoriaDi(k.typeId)??'unknown',calibrazione:evidenza,
        misure:{profittoStimato:v.profittoGiornaliero,pezziAlGiorno:v.quantita/v.giorniGiro,investimento:c.capitaleNecessario,
          prezzoAcquisto:acquisto,prezzoVendita:vendita,massimo30:a.massimo30,minimo30:a.minimo30,altoTipico:a.altoTipico,
          variazione7:a.variazione7,instabilita:a.instabilita,giorniDiMerce:a.giorniDiMerce,cambiUltimaOra:cambi}}
      risultati.push(o)
    } catch(e) {attivo();rapporto.erroriRete++;scarta('lettura-fallita');if(e instanceof DOMException&&e.name==='AbortError')throw e}
    finally {rapporto.verificati++;avanza(t('Verificati {fatti}/{totale} candidati',{fatti:rapporto.verificati,totale:candidati.length}))}
  })
  attivo()
  avanza(t('4/5 · Ordino le occasioni verificate…'))
  risultati.sort((a,b)=>b.profittoAtteso-a.profittoAtteso||a.typeId-b.typeId)
  if(risultati.length){
    const nomi=await esiPost<{id:number;name:string}[]>('/universe/names',risultati.map(o=>o.typeId))
    attivo()
    const m=new Map(nomi.map(x=>[x.id,x.name]))
    risultati.forEach(o=>{o.nome=m.get(o.typeId)??t('Oggetto {id}',{id:o.typeId})})
  }
  rapporto.risultati=risultati.length
  opzioni.rapporto?.(rapporto)
  avanza(t('5/5 · Ricerca completata.'))
  cache.set(chiave,{quando:Date.now(),dati:risultati})
  return risultati
}

/** Unica valutazione per l'interfaccia e le automazioni di sola lettura. */
export function applicaMotore(o:Occasione,profilo:ProfiloMotore,obiettivo:ObiettivoMotore,fattoreTempo=1,ora=Date.now(),limiteBudget?:number):Occasione|null {
  if(!o.motore)return conScenario(o,SCENARIO_RIFERIMENTO)
  const input=limiteBudget===undefined?o.motore.input:{...o.motore.input,dati:{...o.motore.input.dati,budget:Math.min(o.motore.input.dati.budget,limiteBudget)}}
  const d=valutaMotore(input,{profilo,obiettivo,fattoreTempo},ora)
  if(!d.ammissibile||!d.lotto)return null
  d.lotto=scegliLottoMotore(d)
  if(!d.lotto)return null
  return occasioneConDecisione(o,d)
}
function occasioneConDecisione(o:Occasione,d:DecisioneMotore):Occasione {
  const v=valutazioneCompatibile(d),c=d.lotto!.costi
  return {...o,motore:d,valutazioneTrading:v,pezziAlGiorno:v.quantita,profittoGiornaliero:v.profittoGiornaliero,
    investimento:c.capitaleNecessario,guadagnoUnitario:c.netto/v.quantita,margine:c.rendimento,profittoAtteso:d.lotto!.alGiorno.prudente,
    misure:{...o.misure,profittoStimato:v.profittoGiornaliero,pezziAlGiorno:v.quantita/v.giorniGiro,investimento:c.capitaleNecessario}}
}
export function applicaStrategiaMotore(o:Occasione,strategia:Strategia,vincoli?:DecisioneMotore['vincoli']):Occasione|null {
  if(!o.motore)return o
  const d={...o.motore,vincoli,regole:{strategia,categoria:o.categoriaTrading??null,rischio:o.rischio}}
  d.lotto=scegliLottoMotore(d)
  return d.lotto?occasioneConDecisione(o,d):null
}
export function punteggioMotore(o:Occasione):Punteggio {
  const l=o.motore?.lotto
  const atteso=l?.alGiorno.prudente??o.profittoAtteso,interventi=l?.interventiAlGiorno??0
  return {atteso,rendimento:o.investimento>0?atteso/o.investimento:0,interventi,
    perIntervento:interventi>0?atteso/interventi:0,fattori:[],bonus:null}
}
export function confrontaMotore(a:Occasione,b:Occasione,obiettivo:ObiettivoMotore):number {
  return (a.motore?.lotto&&b.motore?.lotto?ordineMotore(a.motore,b.motore,obiettivo):b.profittoAtteso-a.profittoAtteso)||a.typeId-b.typeId
}

// ---------- prezzi in tempo reale ----------

export interface PrezziVivi {
  migliorAcquisto: number // il miglior ordine di acquisto che fa davvero concorrenza a te
  migliorVendita: number
  compratori: number
  venditori: number
  merceInVendita: number
  esche: number
}

/**
 * Dai veri ordini della regione: i prezzi da battere nella stazione dell'hub.
 * - In vendita contano gli ordini nella stazione.
 * - In acquisto contano anche gli ordini fuori stazione che arrivano fin lì (raggio «region»,
 *   o un raggio più ampio della stazione nello stesso sistema): si prendono la stessa merce.
 * - Anche i piccoli ordini e gli acquisti con min_volume elevato restano nel book:
 *   non si presume che un ordine piccolo sia falso. Un min_volume alto può rendere
 *   la quotazione prudente, mai autorizzare a ignorare una vendita immediatamente eseguibile.
 */
export function prezziVivi(ordini: OrdineEsi[], hub: Hub, _volumeGiornaliero: number,
  distanze: ReadonlyMap<number, number> = new Map()): PrezziVivi | null {
  const validi = ordini.filter((x) => Number.isFinite(x.price) && x.price > 0 &&
    Number.isSafeInteger(x.volume_remain) && x.volume_remain > 0 && Number.isFinite(Date.parse(x.issued)))
  const vendite = validi.filter((x) => !x.is_buy_order && x.location_id === hub.stazione)
  // Per i raggi numerici da altri sistemi servirebbe la distanza esatta: senza
  // tale dato non dichiarare questo book completo/verificato.
  if (validi.some((x) => x.is_buy_order && x.location_id !== hub.stazione &&
      x.system_id !== hub.sistema && /^\d+$/.test(x.range) && Number(x.range) > 0 && !distanze.has(x.system_id))) return null
  const acquisti = validi.filter(
    (x) =>
      x.is_buy_order &&
      (x.location_id === hub.stazione ||
        x.range === 'region' ||
        (x.system_id === hub.sistema && x.range !== 'station') ||
        (/^\d+$/.test(x.range) && distanze.has(x.system_id) && distanze.get(x.system_id)! <= Number(x.range))),
  )
  // Anche UN pezzo al prezzo migliore è un ordine reale. Ignorarlo può far
  // suggerire un acquisto che incrocia subito una vendita, distruggendo il margine.
  const veroVendita = vendite
  const veroAcquisto = acquisti
  if (!veroVendita.length || !veroAcquisto.length) return null
  const migliorVendita = Math.min(...veroVendita.map((x) => x.price))
  const migliorAcquisto = Math.max(...veroAcquisto.map((x) => x.price))
  const esche =
    vendite.filter((x) => x.price < migliorVendita).length + acquisti.filter((x) => x.price > migliorAcquisto).length
  return {
    migliorAcquisto,
    migliorVendita,
    compratori: veroAcquisto.length,
    venditori: veroVendita.length,
    merceInVendita: vendite.reduce((s, x) => s + x.volume_remain, 0),
    esche,
  }
}

// ---------- gruppi di mercato ----------

const percorsiGruppi = new Map<number, Promise<string[]>>()

/** Il percorso di un gruppo di mercato, es. ["Ship Equipment", "Hull & Armor", …]. */
export function percorsoGruppo(id: number): Promise<string[]> {
  let p = percorsiGruppi.get(id)
  if (!p) {
    p = esiGet<{ name: string; parent_group_id?: number }>(`/markets/groups/${id}`).then(
      async (g) => [...(g.parent_group_id ? await percorsoGruppo(g.parent_group_id) : []), g.name],
    )
    p.catch(()=>percorsiGruppi.delete(id))
    percorsiGruppi.set(id, p)
  }
  return p
}

export interface InfoOggetto {
  published: boolean
  market_group_id?: number
  volume?: number
  packaged_volume?: number // volume imballato in m³: quello che conta nella stiva
}

const infoOggetti = new Map<number, Promise<InfoOggetto>>()

/** Dati dell'oggetto da ESI (una sola lettura per oggetto). */
export function infoOggetto(typeId: number): Promise<InfoOggetto> {
  let p = infoOggetti.get(typeId)
  if (!p) {
    p = esiGet<InfoOggetto>(`/universe/types/${typeId}`)
    p.catch(() => infoOggetti.delete(typeId))
    infoOggetti.set(typeId, p)
  }
  return p
}

const esitiProdotti = new Map<number, boolean>()

export async function prodottoNormale(typeId: number): Promise<boolean> {
  const noto = esitiProdotti.get(typeId)
  if (noto !== undefined) return noto
  let esito = false
  try {
    const info = await infoOggetto(typeId)
    if (info.published && info.market_group_id) {
      const percorso = await percorsoGruppo(info.market_group_id)
      esito = !percorso.some((nome) => RICERCA.gruppiEsclusi.includes(nome))
    }
  } catch(e) {
    // Un guasto di rete non deve diventare una esclusione permanente dalla ricerca.
    esitiProdotti.delete(typeId)
    throw e
  }
  esitiProdotti.set(typeId, esito)
  return esito
}

/** Parametri del motore per uno scenario dei volumi (tutti provvisori). */
export const parametriScenario = (nome: ScenarioTrading, fattori = { acquisto: 1, vendita: 1 }) => ({
  ...LOGICA_TRADING,
  ...SCENARI_TRADING[nome],
  quotaPersonaleAcquisto: Math.min(1, SCENARI_TRADING[nome].quotaPersonale * fattori.acquisto),
  quotaPersonaleVendita: Math.min(1, SCENARI_TRADING[nome].quotaPersonale * fattori.vendita),
})

/**
 * L'occasione vista con uno scenario dei volumi: quantità, tempi e profitto di quello scenario.
 * null se in quello scenario non passa i controlli (flusso, margine, ribasso di prova…).
 */
export function conScenario(o: Occasione, nome: ScenarioTrading): Occasione | null {
  const v = o.scenari?.[nome]
  if (o.motore) return applicaMotore(o, o.motore.contesto.profilo, o.motore.contesto.obiettivo)
  if (!o.scenari) return o // ricerca vecchia, senza scenari
  if (!v?.ammissibile || !v.costi) return null
  return {
    ...o,
    valutazioneTrading: v,
    pezziAlGiorno: v.quantita, // nome legacy: quantità PER GIRO
    profittoGiornaliero: v.profittoGiornaliero,
    investimento: v.costi.capitaleNecessario,
    guadagnoUnitario: v.costi.netto / v.quantita,
    margine: v.costi.rendimento,
    misure: {
      ...o.misure,
      profittoStimato: v.profittoGiornaliero,
      pezziAlGiorno: v.quantita / v.giorniGiro,
      investimento: v.costi.capitaleNecessario,
    },
  }
}
