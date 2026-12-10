/** Portafoglio 2: un solo capitale condiviso; l'obiettivo confronta l'intero piano.
 * Ricerca deterministica fra quantità intere, con limite di lavoro e riferimento greedy fattibile.
 */
import { calcolaLotto, costoLotto, quantitaCandidate, POLITICHE_MOTORE, valoreMotore,
  type DecisioneMotore, type LottoMotore, type ObiettivoMotore } from './motoreOccasioni.ts'
import type { Esposizione } from './logicaTrading.ts'
import type { Limite } from './ottimizza.ts'
import { MOTORE_OCCASIONI } from '../configMotore.ts'

export interface CandidatoPiano { typeId:number; gruppo:string; motore:DecisioneMotore }
export interface PartePiano { typeId:number; gruppo:string; lotto:LottoMotore; limitatoDa?:Limite }
export interface PianoMotore {
  parti:PartePiano[]; investito:number; profitto:number; profittoGreedy:number
  esatto:boolean; passi:number; obiettivo:ObiettivoMotore
}
const somma=(p:PartePiano[],f:(l:LottoMotore)=>number)=>p.reduce((s,x)=>s+f(x.lotto),0)
export function valorePiano(p:PartePiano[],obiettivo:ObiettivoMotore):number {
  if (!p.length) return -Infinity
  const profitto=somma(p,l=>l.alGiorno.prudente), capitale=somma(p,l=>l.costi.capitaleNecessario)
  if (obiettivo==='rendimento') return profitto/capitale
  if (obiettivo==='velocita') return -somma(p,l=>l.costi.capitaleNecessario*l.giorni.lento)/capitale
  if (obiettivo==='pocoLavoro') return profitto/somma(p,l=>l.interventiAlGiorno)
  return profitto
}
export function pianoMotore(candidati:CandidatoPiano[], cash:number, esposizioni:Esposizione[],
  slotLiberi:number|null, massimoOggetti:number|null=null, passiMassimi=MOTORE_OCCASIONI.passiPiano,
  avanza?:(passi:number,massimo:number)=>void):PianoMotore {
  const attivi=[...new Map(candidati.filter(x=>x.motore.ammissibile).map(x=>[x.typeId,x])).values()]
  const obiettivo=attivi[0]?.motore.contesto.obiettivo??'profitto'
  const vuoto=():PianoMotore=>({parti:[],investito:0,profitto:0,profittoGreedy:0,esatto:true,passi:0,obiettivo})
  if (!Number.isFinite(cash)||cash<0 || esposizioni.some(x=>!Number.isFinite(x.capitaleACosto)||x.capitaleACosto<0))
    throw new RangeError('Capitale del piano non valido')
  if (slotLiberi===null) return vuoto()
  if (!Number.isSafeInteger(slotLiberi)||slotLiberi<0 ||
      (massimoOggetti!==null&&(!Number.isSafeInteger(massimoOggetti)||massimoOggetti<0)) ||
      !Number.isSafeInteger(passiMassimi)||passiMassimi<1) throw new RangeError('Limiti del piano non validi')
  if (!attivi.length) return vuoto()
  const profilo=attivi[0].motore.contesto.profilo, politica=POLITICHE_MOTORE[profilo]
  if (attivi.some(x=>x.motore.contesto.profilo!==profilo||x.motore.contesto.obiettivo!==obiettivo))
    throw new RangeError('Un piano deve avere un solo obiettivo e una sola politica')
  const impegnato=esposizioni.reduce((s,x)=>s+x.capitaleACosto,0), patrimonio=cash+impegnato
  const investibile=1-MOTORE_OCCASIONI.quotaLiquida
  const disponibile=Math.max(0,Math.min(cash*investibile,patrimonio*investibile-impegnato))
  const massimoParti=Math.min(Math.floor(slotLiberi/2),massimoOggetti??Infinity)
  if (!massimoParti||!disponibile) return vuoto()
  const tipo=new Map<number,number>(),gruppo=new Map<string,number>()
  for (const x of esposizioni) {
    tipo.set(x.typeId,(tipo.get(x.typeId)??0)+x.capitaleACosto)
    gruppo.set(x.gruppo,(gruppo.get(x.gruppo)??0)+x.capitaleACosto)
  }
  const ignoto=gruppo.get('unknown')??0
  const limiteGruppo=(g:string)=>Math.max(0,patrimonio*politica.quotaGruppo-(gruppo.get(g)??0)-(g==='unknown'?0:ignoto))
  const limite=(c:CandidatoPiano)=>Math.max(0,Math.min(disponibile,
    patrimonio*politica.quotaOggetto-(tipo.get(c.typeId)??0),limiteGruppo(c.gruppo)))
  const opzioni=new Map<number,PartePiano[]>()
  const tetti=new Map<number,number>() // quantità massima per i limiti di oggetto, categoria e capitale
  for (const c of attivi) {
    let lo=0,hi=c.motore.massimo
    while(lo<hi) {
      const q=lo+Math.ceil((hi-lo)/2)
      if(costoLotto(c.motore,q).capitaleNecessario<=limite(c))lo=q;else hi=q-1
    }
    const min=c.motore.minimoEconomico
    tetti.set(c.typeId,lo)
    if(lo<min)continue
    const qs=quantitaCandidate(c.motore,lo)
    const lista=[...qs].filter(q=>q>=min&&q<=lo).flatMap(q=>{
      const lotto=calcolaLotto(c.motore,q)
      return lotto?[{typeId:c.typeId,gruppo:c.gruppo,lotto}]:[]
    })
    if(lista.length)opzioni.set(c.typeId,lista)
  }
  const ordine=attivi.filter(c=>opzioni.has(c.typeId)).sort((a,b)=>{
    const best=(c:CandidatoPiano)=>Math.max(...opzioni.get(c.typeId)!.map(x=>valoreMotore(x.lotto,obiettivo)))
    return best(b)-best(a)||a.typeId-b.typeId
  })
  const fattibile=(p:PartePiano[],x:PartePiano)=>p.length<massimoParti &&
    somma(p,l=>l.costi.capitaleNecessario)+x.lotto.costi.capitaleNecessario<=disponibile+1e-8 &&
    p.filter(y=>y.gruppo===x.gruppo).reduce((s,y)=>s+y.lotto.costi.capitaleNecessario,0)+x.lotto.costi.capitaleNecessario<=limiteGruppo(x.gruppo)+1e-8
  const meglioDi=(a:PartePiano[],b:PartePiano[])=>{
    const va=valorePiano(a,obiettivo),vb=valorePiano(b,obiettivo)
    const eps=1e-10*Math.max(1,Math.abs(va),Number.isFinite(vb)?Math.abs(vb):0)
    if(va>vb+eps)return true
    if(Math.abs(va-vb)>eps)return false
    const pa=somma(a,l=>l.alGiorno.prudente),pb=somma(b,l=>l.alGiorno.prudente)
    if(pa>pb+1e-8)return true
    return Math.abs(pa-pb)<=1e-8 && somma(a,l=>l.costi.capitaleNecessario)<somma(b,l=>l.costi.capitaleNecessario)-1e-8
  }
  const greedy:PartePiano[]=[]
  for(const c of ordine) {
    let scelta:PartePiano|null=null
    for(const x of opzioni.get(c.typeId)!)if(fattibile(greedy,x)&&(!scelta||meglioDi([...greedy,x],[...greedy,scelta])))scelta=x
    if(scelta&&(!greedy.length||meglioDi([...greedy,scelta],greedy)))greedy.push(scelta)
  }
  let migliore=[...greedy],passi=0,interrotta=false
  const selezione:PartePiano[]=[]
  const coda=new Array(ordine.length+1).fill(0)
  for(let i=ordine.length-1;i>=0;i--)coda[i]=coda[i+1]+Math.max(...opzioni.get(ordine[i].typeId)!.map(x=>x.lotto.alGiorno.prudente))
  const cerca=(i:number)=>{
    if(interrotta)return
    if(++passi>passiMassimi){interrotta=true;return}
    if(avanza&&passi%2000===0)avanza(passi,passiMassimi)
    if(selezione.length&&meglioDi(selezione,migliore))migliore=[...selezione]
    if(i===ordine.length||selezione.length===massimoParti)return
    if((obiettivo==='profitto'||obiettivo==='scambi')&&somma(selezione,l=>l.alGiorno.prudente)+coda[i]<somma(migliore,l=>l.alGiorno.prudente)-1e-8)return
    const lista=opzioni.get(ordine[i].typeId)!
    for(let k=lista.length-1;k>=0;k--)if(fattibile(selezione,lista[k])){
      selezione.push(lista[k]);cerca(i+1);selezione.pop()
      if(interrotta)break
    }
    cerca(i+1)
  }
  cerca(0)
  // Che cosa ha fermato la quantità di ogni parte: il flusso (o i tempi), un limite di quota, il
  // capitale rimasto, oppure l'obiettivo (un lotto più grande non migliorava il piano).
  const perTipo=new Map(attivi.map(c=>[c.typeId,c]))
  const capitaleUsato=somma(migliore,l=>l.costi.capitaleNecessario)
  for(const x of migliore){
    const c=perTipo.get(x.typeId)!,q=x.lotto.quantita
    if(q>=(c.motore.massimoFlusso??c.motore.massimo)){x.limitatoDa='volumi';continue}
    if(q>=c.motore.massimo){x.limitatoDa='oggetto';continue} // il capitale per oggetto della ricerca
    const tetto=tetti.get(x.typeId)??q
    if(q>=tetto){
      const quotaOggetto=patrimonio*politica.quotaOggetto-(tipo.get(c.typeId)??0)
      const quotaGruppo=limiteGruppo(c.gruppo)
      x.limitatoDa=disponibile<=Math.min(quotaOggetto,quotaGruppo)?'capitale':quotaGruppo<quotaOggetto?'categoria':'oggetto'
      continue
    }
    let piuGrande:number
    try{piuGrande=costoLotto(c.motore,q+1).capitaleNecessario-x.lotto.costi.capitaleNecessario}catch{piuGrande=Infinity}
    x.limitatoDa=capitaleUsato+piuGrande>disponibile+1e-8?'capitale':'resa-marginale'
  }
  return {parti:migliore,investito:somma(migliore,l=>l.costi.capitaleNecessario),
    profitto:somma(migliore,l=>l.alGiorno.prudente),profittoGreedy:somma(greedy,l=>l.alGiorno.prudente),
    esatto:!interrotta,passi,obiettivo}
}
