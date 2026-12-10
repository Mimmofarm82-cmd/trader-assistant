import test from 'node:test'
import assert from 'node:assert/strict'
import { valutaMotore, calcolaLotto, scegliLottoMotore, valoreMotore, latiScambi, ordineMotore, fasciaScambi, giorniRaggiunti, POLITICHE_MOTORE,
  type InputMotore, type ObiettivoMotore } from '../src/lib/motoreOccasioni.ts'
import { pianoMotore, valorePiano, type PartePiano, type CandidatoPiano } from '../src/lib/portafoglioMotore.ts'

const ORA=Date.parse('2026-12-06T12:00:00Z'),G=86_400_000
const p={quotaStazione:.25,quotaPersonale:.05,quotaFlussoAcquisto:.5,giorniAcquistoMassimi:2,giorniVenditaMassimi:3,
  giorniMinimiPerGiro:1,modificheAcquisto:1,modificheVendita:2,scostamentoPerModifica:.005,scontoReinserimento:0,
  commissioneMinima:100,margineMinimo:.04,ribassoStress:.05,massimoPrezzoSuStorico:1.15,giorniAttiviMinimi:25,
  massimoRitardoStoricoGiorni:2,massimaEtaPrezziMs:900000}
const input=(buy=100000,sell=150000,budget=10000000,volume=10000):InputMotore=>({
  dati:{acquisto:buy,vendita:sell,budget,tasse:{broker:.02,vendita:.05},prezziConfermati:true,oraPrezzi:ORA,
    storia:Array.from({length:60},(_,i)=>({data:new Date(Math.floor(ORA/G)*G-(60-i)*G).toISOString().slice(0,10),
      media:(buy+sell)/2,alto:sell,basso:buy*.9,volume}))},parametri:{...p},evidenza:[]})
const dec=(i=input(),obiettivo:ObiettivoMotore='profitto')=>valutaMotore(i,{profilo:'equilibrato',obiettivo},ORA)

test('motore 2: prezzi non confermati, vecchi o futuri non diventano occasioni',()=>{
  for(const profilo of ['prudente','equilibrato','aggressivo'] as const)
    for(const obiettivo of ['profitto','rendimento','velocita','pocoLavoro'] as const)
      for(const extra of [{prezziConfermati:false},{oraPrezzi:ORA-900001},{oraPrezzi:ORA+60001}]){
        const i=input();Object.assign(i.dati,extra)
        assert.equal(valutaMotore(i,{profilo,obiettivo},ORA).ammissibile,false)
      }
})
test('motore 2: prezzi incrociati e tick non validi sono rifiutati',()=>{
  assert.ok(dec(input(10000,15000)).ammissibile)
  assert.equal(dec(input(10000.01,15000)).ammissibile,false)
  assert.equal(dec(input(100000,100000)).ammissibile,false)
})
test('motore 2: dati e tariffe invalidi falliscono, senza valori finanziari inventati',()=>{
  for(const prezzo of [NaN,Infinity,-1])assert.equal(dec(input(prezzo)).ammissibile,false)
  const i=input();i.dati.tasse.vendita=NaN
  assert.equal(dec(i).ammissibile,false)
  i.dati.tasse.vendita=.99
  assert.equal(dec(i).ammissibile,false)
})
test('motore 2: storico insufficiente o obsoleto non è liquidità',()=>{
  const i=input();i.dati.storia=i.dati.storia.slice(-3)
  assert.deepEqual(dec(i).motivi,['storico'])
  const j=input();j.dati.storia=j.dati.storia.slice(0,-10)
  assert.equal(dec(j).ammissibile,false)
})
test('motore 2: il giorno corrente è incompleto, un picco non moltiplica il flusso',()=>{
  const a=dec(),i=input()
  i.dati.storia.push({data:'2026-12-06',media:120000,alto:150000,basso:90000,volume:1e9})
  assert.equal(dec(i).volumeRegione,a.volumeRegione)
  i.dati.storia.at(-2)!.volume=1e9
  assert.equal(dec(i).volumeRegione,a.volumeRegione)
})
test('motore 2: lo stile cambia vincoli e quantità, mai la domanda del mercato',()=>{
  const i=input()
  const ds=(['prudente','equilibrato','aggressivo'] as const).map(profilo=>valutaMotore(i,{profilo,obiettivo:'profitto'},ORA))
  for(const d of ds){assert.equal(d.flussi.acquisto,ds[0].flussi.acquisto);assert.equal(d.flussi.vendita,ds[0].flussi.vendita)}
  assert.ok(ds[0].massimo<=ds[1].massimo&&ds[1].massimo<=ds[2].massimo)
})
test('motore 2: nessuno storico personale significa fiducia bassa, non dati osservati',()=>{
  const d=dec();assert.ok(d.ammissibile);assert.equal(d.fiducia,'bassa')
  assert.deepEqual(d.origineFlussi,{acquisto:'ipotesi',vendita:'ipotesi'})
})
test('motore 2: calibrare gli acquisti non accelera le vendite',()=>{
  const a=dec(),i=input()
  i.evidenza=[{acquisto:true,fattore:2,affidabilita:'alta',ordini:5,giorni:20}]
  const b=dec(i)
  assert.equal(b.flussi.acquisto,a.flussi.acquisto*2)
  assert.equal(b.flussi.vendita,a.flussi.vendita)
  assert.equal(b.fiducia,'bassa')
})
test('motore 2: fiducia alta richiede evidenza di entrambi i lati',()=>{
  const i=input();i.evidenza=[true,false].map(acquisto=>({acquisto,fattore:1,affidabilita:'alta',ordini:5,giorni:20}))
  assert.equal(dec(i).fiducia,'alta')
  i.evidenza[1].ordini=3;i.evidenza[1].giorni=5
  assert.equal(dec(i).fiducia,'media')
  i.evidenza[1].ordini=0
  assert.equal(dec(i).fiducia,'bassa')
})
test('motore 2: tutte le quantità mantengono ordine degli scenari e costi riconciliati',()=>{
  const d=dec()
  for(let q=d.minimoEconomico;q<=d.massimo;q++){
    const l=calcolaLotto(d,q);assert.ok(l)
    assert.ok(l.giorni.rapido<=l.giorni.riferimento&&l.giorni.riferimento<=l.giorni.lento)
    assert.ok(l.alGiorno.prudente<=l.alGiorno.riferimento&&l.alGiorno.riferimento<=l.alGiorno.favorevole)
    assert.ok(l.costi.capitaleNecessario<=d.input.dati.budget)
    assert.equal(l.alGiorno.riferimento,l.costi.netto/l.giorni.riferimento)
    assert.equal(l.alGiorno.prudente,l.stress.netto/l.giorni.lento)
    assert.ok(l.stress.reinserimenti>=l.costi.reinserimenti)
  }
})
test('motore 2: piccoli lotti sconvenienti non eliminano il lotto economico',()=>{
  const d=dec(input(1,1.5,10000,1000000))
  assert.ok(d.ammissibile);assert.ok(d.minimoEconomico>1)
  assert.equal(calcolaLotto(d,d.minimoEconomico-1),null)
  assert.ok(calcolaLotto(d,d.minimoEconomico))
})
test('motore 2: il tempo disponibile si applica al flusso una sola volta',()=>{
  const a=dec(),b=valutaMotore(input(),{profilo:'equilibrato',obiettivo:'pocoLavoro',fattoreTempo:.5},ORA)
  const q=Math.min(a.massimo,b.massimo)
  assert.equal(b.flussi.acquisto,a.flussi.acquisto/2)
  assert.equal(calcolaLotto(b,q)!.giorniAcquisto,calcolaLotto(a,q)!.giorniAcquisto*2)
  assert.equal(calcolaLotto(b,q)!.costi.netto,calcolaLotto(a,q)!.costi.netto)
})
test('motore 2: classifica sceglie una quantità per l’obiettivo, non sempre il massimo',()=>{
  const d=dec(input(),'velocita'),l=scegliLottoMotore(d)!
  assert.ok(l.quantita<d.massimo)
  assert.ok(valoreMotore(l,'velocita')>=valoreMotore(d.lotto!,'velocita'))
})
test('motore 2: il calcolo non modifica gli input e resta riproducibile',()=>{
  const i=input(),prima=structuredClone(i)
  assert.deepEqual(dec(i),dec(i));assert.deepEqual(i,prima)
})

const candidati=(obiettivo:ObiettivoMotore):CandidatoPiano[]=>[1,2,3].map((id)=>({typeId:id,gruppo:id===3?'B':'A',
  motore:dec(input(100,220,1500+id*100,10000),obiettivo)}))
test('portafoglio 2: capitale unico, riserva, categorie e due slot per oggetto',()=>{
  const r=pianoMotore(candidati('profitto'),10000,[],4)
  assert.ok(r.parti.length>0&&r.parti.length<=2)
  assert.equal(r.investito,r.parti.reduce((s,x)=>s+x.lotto.costi.capitaleNecessario,0))
  assert.ok(r.investito<=8000)
  for(const x of r.parti)assert.ok(x.lotto.costi.capitaleNecessario<=2000)
  for(const g of ['A','B'])assert.ok(r.parti.filter(x=>x.gruppo===g).reduce((s,x)=>s+x.lotto.costi.capitaleNecessario,0)<=4500)
})
test('portafoglio 2: slot mancanti o tempo zero non autorizzano un piano',()=>{
  for(const slots of [null,0,1])assert.equal(pianoMotore(candidati('profitto'),10000,[],slots).parti.length,0)
  assert.equal(pianoMotore(candidati('profitto'),10000,[],10,0).parti.length,0)
})
test('portafoglio 2: esposizioni già presenti riducono le quote',()=>{
  const r=pianoMotore(candidati('profitto'),10000,[{typeId:1,gruppo:'A',capitaleACosto:15000}],10)
  assert.equal(r.parti.some(x=>x.typeId===1),false)
  assert.equal(r.parti.some(x=>x.gruppo==='A'),false)
})
test('portafoglio 2: identico con input riordinato e nessun tipo ripetuto',()=>{
  const c=candidati('profitto')
  assert.deepEqual(pianoMotore(c,10000,[],10),pianoMotore([...c].reverse(),10000,[],10))
  const r=pianoMotore([...c,...c],10000,[],10)
  assert.equal(new Set(r.parti.map(x=>x.typeId)).size,r.parti.length)
})
for(const obiettivo of ['profitto','rendimento','velocita','pocoLavoro'] as const)test(`portafoglio 2: obiettivo ${obiettivo} coincide con ricerca esaustiva nei casi piccoli`,()=>{
  const c=candidati(obiettivo),r=pianoMotore(c,10000,[],4)
  let migliore=-Infinity
  const rec=(i:number,scelte:PartePiano[])=>{
    migliore=Math.max(migliore,valorePiano(scelte,obiettivo))
    if(i===c.length||scelte.length===2)return
    rec(i+1,scelte)
    const x=c[i]
    for(let q=1;q<=x.motore.massimo;q++){
      const lotto=calcolaLotto(x.motore,q)
      if(!lotto||lotto.costi.capitaleNecessario>2000)continue
      const tutti=[...scelte,{typeId:x.typeId,gruppo:x.gruppo,lotto}]
      if(tutti.reduce((s,y)=>s+y.lotto.costi.capitaleNecessario,0)>8000)continue
      if(tutti.filter(y=>y.gruppo===x.gruppo).reduce((s,y)=>s+y.lotto.costi.capitaleNecessario,0)>4500)continue
      rec(i+1,tutti)
    }
  }
  rec(0,[])
  assert.ok(r.esatto)
  assert.ok(Math.abs(valorePiano(r.parti,obiettivo)-migliore)<1e-8)
})
test('portafoglio 2: il limite di lavoro è esplicito, non peggiora il riferimento fattibile',()=>{
  const r=pianoMotore(candidati('profitto'),10000,[],4,null,1)
  assert.equal(r.esatto,false);assert.ok(r.profitto>=r.profittoGreedy)
})
test('portafoglio 2: un patrimonio incerto non diventa budget zero silenzioso',()=>{
  assert.throws(()=>pianoMotore(candidati('profitto'),Infinity,[],4),RangeError)
  assert.throws(()=>pianoMotore(candidati('profitto'),10000,[{typeId:4,gruppo:'B',capitaleACosto:NaN}],4),RangeError)
})
test('motore 2: i limiti di rischio restano ordinati',()=>{
  assert.ok(POLITICHE_MOTORE.prudente.quotaOggetto<POLITICHE_MOTORE.aggressivo.quotaOggetto)
})

test('motore 2: senza modifiche previste resta il lavoro di inserire i due ordini',()=>{
  const i=input();i.parametri.modificheAcquisto=0;i.parametri.modificheVendita=0
  const d=dec(i,'pocoLavoro'),l=d.lotto!
  assert.ok(d.ammissibile)
  assert.equal(l.modificheAlGiorno,0)
  assert.equal(l.interventiAlGiorno,2/l.giorni.riferimento)
  assert.ok(Number.isFinite(valoreMotore(l,'pocoLavoro')))
})

test('strategie del motore 2: riducono il lotto prima di scartare un oggetto',()=>{
  const d=dec()
  d.regole={strategia:{id:'s',nome:'Rotazione',gruppo:{tipo:'tutte',regole:[{campo:'durata',op:'<=',valore:2}]}},categoria:'Ship Equipment',rischio:'basso'}
  assert.ok(d.lotto!.giorni.lento>2)
  const l=scegliLottoMotore(d)
  assert.ok(l);assert.ok(l.giorni.lento<=2);assert.ok(l.quantita<d.massimo)
})

test('strategie del motore 2: trovano una fascia stretta di capitale fuori dai campioni geometrici',()=>{
  // Giro di 3 giorni al massimo (dal 10/12/2026): serve un mercato più grande per un lotto oltre i 64 pezzi
  const d=dec(input(100000,150000,10000000,40000)),q=47,l=calcolaLotto(d,q)!
  assert.ok(d.massimo-d.minimoEconomico>64)
  const capitale=l.costi.capitaleNecessario
  d.regole={strategia:{id:'s',nome:'Fascia stretta',gruppo:{tipo:'tutte',regole:[
    {campo:'capitale',op:'>=',valore:capitale},{campo:'capitale',op:'<=',valore:capitale}]}},categoria:'Ship Equipment',rischio:'basso'}
  assert.equal(scegliLottoMotore(d)!.quantita,q)
})

test('strategie del motore 2: il piano mantiene i vincoli quando cambia le quantità',()=>{
  const d=dec()
  d.regole={strategia:{id:'s',nome:'Breve',gruppo:{tipo:'tutte',regole:[{campo:'durata',op:'<=',valore:2}]}},categoria:'Ship Equipment',rischio:'basso'}
  d.lotto=scegliLottoMotore(d)
  const r=pianoMotore([{typeId:1,gruppo:'A',motore:d}],10000000,[],4)
  assert.ok(r.parti.length>0)
  for(const x of r.parti)assert.ok(x.lotto.giorni.lento<=2)
})

test('strategie del motore 2: una categoria ignota non soddisfa neppure un filtro di esclusione',()=>{
  const d=dec()
  d.regole={strategia:{id:'s',nome:'No navi',gruppo:{tipo:'tutte',regole:[{campo:'categoria',op:'!=',valore:'Ships'}]}},categoria:null,rischio:'basso'}
  assert.equal(scegliLottoMotore(d),null)
})

test('filtri manuali: il limite del tempo riduce il lotto e resta valido nel piano',()=>{
  const d=dec()
  d.vincoli={compraMax:2,vendiMax:null}
  d.lotto=scegliLottoMotore(d)
  assert.ok(d.lotto)
  assert.ok(d.lotto.quantita<d.massimo)
  const r=pianoMotore([{typeId:1,gruppo:'A',motore:d}],10000000,[],4)
  assert.ok(r.parti.length>0)
  for(const x of r.parti)assert.ok(x.lotto.giorniAcquisto/d.flussi.lento<=2+1e-8)
})

test('portafoglio 2: ogni parte dice che cosa ha fermato la quantità', ()=>{
  // Capitale grande: le quantità si fermano per i tempi o per l'obiettivo, mai per un capitale che c'è
  const largo=pianoMotore(candidati('profitto'),1e9,[],20)
  assert.ok(largo.parti.length>0)
  for(const x of largo.parti){
    assert.ok(x.limitatoDa,'motivo presente')
    assert.notEqual(x.limitatoDa,'capitale')
    if(x.limitatoDa==='volumi')assert.ok(x.lotto.quantita>=dec(input(100,220,1500+x.typeId*100,10000)).massimo)
  }
  // Capitale piccolo: almeno una parte è fermata da capitale o quote
  const stretto=pianoMotore(candidati('profitto'),8000,[],20)
  assert.ok(stretto.parti.length>0)
  assert.ok(stretto.parti.some(x=>x.limitatoDa==='capitale'||x.limitatoDa==='oggetto'||x.limitatoDa==='categoria'))
})

// ---------- 10/12/2026: solo oggetti che si scambiano spesso, giri brevi ----------

const conScambi=(i:InputMotore,scambi:(k:number)=>number)=>{i.dati.storia=i.dati.storia.map((g,k)=>({...g,scambi:scambi(k)}));return i}

test('frequenza: con meno di 50 compravendite al giorno l’ordine resterebbe fermo (prima: ammesso)',()=>{
  const poche=dec(conScambi(input(),()=>30))
  assert.deepEqual(poche.motivi,['frequenza'])
  assert.equal(poche.scambiRegione,30)
  const tante=dec(conScambi(input(),()=>80))
  assert.ok(tante.ammissibile)
  assert.equal(tante.scambiRegione,80)
})

test('frequenza: un giorno di fiammata non basta, e uno storico senza il dato (decisioni vecchie) non viene scartato',()=>{
  // 59 giorni con 20 scambi e ieri 5.000: il valore più basso fra media 30, media 7 e mediana resta basso
  const d=dec(conScambi(input(),k=>k===59?5000:20))
  assert.deepEqual(d.motivi,['frequenza'])
  const senza=dec()
  assert.ok(senza.ammissibile)
  assert.equal(senza.scambiRegione,null)
})

test('giri brevi: il lotto si compra e rivende al massimo in 2, 3 o 5 giorni secondo lo stile (prima 5, 10, 15)',()=>{
  assert.deepEqual((['prudente','equilibrato','aggressivo'] as const).map(p=>POLITICHE_MOTORE[p].giorniLenti),[2,3,5])
  const i=conScambi(input(100000,150000,2e7,2000),()=>200)
  for(const profilo of ['prudente','equilibrato','aggressivo'] as const){
    const d=valutaMotore(i,{profilo,obiettivo:'profitto'},ORA)
    assert.ok(d.ammissibile,profilo)
    assert.ok(d.lotto!.giorni.lento<=POLITICHE_MOTORE[profilo].giorniLenti+1e-9,profilo)
  }
})

const conMedia=(i:InputMotore,media:number)=>{i.dati.storia=i.dati.storia.map(g=>({...g,media,alto:Math.max(g.alto,media),basso:Math.min(g.basso,media)}));return i}

test('lati: se tutti si scambiano vicino al prezzo di vendita, il tuo ordine di acquisto non si riempie (prima: ammesso)',()=>{
  // Come su Jita il 10/12/2026: acquisto a 504.400, vendita a 4.590.000, scambi a 4,8 milioni
  const d=dec(conMedia(input(504400,4590000,1e9),4800000))
  assert.deepEqual(d.motivi,['lato'])
  assert.deepEqual(d.lati,{acquisto:0,vendita:1})
  // E al contrario: tutti vendono ai compratori, nessuno compra al tuo prezzo di vendita
  assert.deepEqual(dec(conMedia(input(100000,150000),100500)).motivi,['lato'])
})

test('lati: la quota stimata rallenta il flusso, non lo accelera mai',()=>{
  const base=dec(),meta=base.flussi.acquisto
  assert.deepEqual(base.lati,{acquisto:.5,vendita:.5})
  // Prezzo medio a tre quarti della forbice: un quarto dei pezzi va ai compratori, metà flusso di acquisto
  const d=dec(conMedia(input(),137500))
  assert.deepEqual(d.lati,{acquisto:.25,vendita:.75})
  assert.ok(Math.abs(d.flussi.acquisto-meta/2)<1e-9)
  assert.ok(Math.abs(d.flussi.vendita-base.flussi.vendita)<1e-9)
})

test('lati: con una forbice stretta il prezzo che si muove confonderebbe la stima, e non si usa',()=>{
  // Come il Tritanium: acquisto 3,74, vendita 3,88, scambi a 3,89 perché il prezzo sta scendendo
  assert.equal(latiScambi([{data:'2026-12-05',media:3.89,alto:3.91,basso:3.84,volume:1e9}],3.74,3.88,.25),null)
  const d=dec(conMedia(input(100000,130000),130500)) // forbice del 23%
  assert.equal(d.lati,null)
  assert.ok(d.ammissibile)
})

test('più scambiati: prima chi si scambia più volte al giorno, anche se guadagna meno (con «Profitto» l’ordine è l’opposto)',()=>{
  const conta=(n:number,buy:number,sell:number)=>valutaMotore(conScambi(input(buy,sell,1e7),()=>n),{profilo:'equilibrato',obiettivo:'scambi'},ORA)
  const tanti=conta(900,10000,15000),pochi=conta(120,100000,150000)
  assert.ok(tanti.ammissibile&&pochi.ammissibile)
  assert.ok(pochi.lotto!.alGiorno.prudente>tanti.lotto!.alGiorno.prudente)
  assert.ok(ordineMotore(tanti,pochi,'scambi')<0)
  assert.ok(ordineMotore(tanti,pochi,'profitto')>0)
  // Nella stessa fascia (400–800 scambi) decide il profitto: 470 scambi che rendono di più prima di 750
  const fascia=conta(470,100000,150000),fasciaPoco=conta(750,10000,15000)
  assert.ok(fascia.lotto!.alGiorno.prudente>fasciaPoco.lotto!.alGiorno.prudente)
  assert.ok(ordineMotore(fascia,fasciaPoco,'scambi')<0)
  assert.deepEqual([49,50,99,100,399,400,800,1600].map(fasciaScambi),[-1,0,0,1,2,3,4,5])
})

test('prezzi raggiunti: se da giorni nessuno scambia vicino al tuo prezzo di acquisto, niente occasione (prima: ammessa)',()=>{
  // Come Magnetic Field Stabilizer II a Dodixie il 10/12/2026: acquisto a 451.200, vendita a 855.400, scambi a 746.000
  const i=input(451200,855400,1e8)
  i.dati.storia=i.dati.storia.map((g,k)=>k<50?{...g,media:800000,basso:740000,alto:870000}:{...g,media:746000,basso:745900,alto:748000})
  const d=dec(i)
  assert.deepEqual(d.motivi,['lontano'])
  assert.deepEqual(d.raggiunti,{acquisto:0,vendita:0,giorni:7})
  // La stima dei lati da sola lo lasciava passare: il 27% dei pezzi «venduto agli ordini di acquisto»
  assert.ok(d.lati!.acquisto>.1)
})

test('prezzi raggiunti: se si scambia ai tuoi prezzi solo in 2 giorni su 7, il flusso è 2/7',()=>{
  const base=dec()
  assert.deepEqual(base.raggiunti,{acquisto:7,vendita:7,giorni:7})
  const i=input()
  i.dati.storia=i.dati.storia.map((g,k)=>k>=53&&k<58?{...g,basso:120000}:g)
  const d=dec(i)
  assert.deepEqual(d.raggiunti,{acquisto:2,vendita:7,giorni:7})
  assert.ok(Math.abs(d.flussi.acquisto-base.flussi.acquisto*2/7)<1e-9)
  assert.ok(Math.abs(d.flussi.vendita-base.flussi.vendita)<1e-9)
  // Con una forbice stretta il controllo non si fa
  assert.equal(giorniRaggiunti([{data:'2026-12-05',media:3.89,alto:3.91,basso:3.84,volume:1e9}],3.74,3.88,.1,.25),null)
})

test('guadagno minimo: sotto lo 0,05% al giorno del capitale per oggetto l’occasione non vale il lavoro',()=>{
  const ok=dec()
  assert.ok(ok.ammissibile)
  assert.ok(ok.lotto!.alGiorno.prudente>=10000000*.0005)
  // 1.000 pezzi al giorno: circa 28.000 ISK al giorno. Con 10 M per oggetto (minimo 5.000) passa
  const piccolo=dec(input(100000,150000,1e7,1000))
  assert.ok(piccolo.ammissibile)
  assert.ok(piccolo.lotto!.alGiorno.prudente<50000)
  // con 400 M per oggetto il minimo arriva al tetto di 50.000 ISK al giorno: non vale il lavoro
  assert.deepEqual(dec(input(100000,150000,4e8,1000)).motivi,['poco'])
})

test('guadagno minimo con un tetto: con molto capitale non sale oltre 50.000 ISK al giorno (prima: «poco»)',()=>{
  // 3.000 pezzi al giorno: circa 83.000 ISK al giorno. Senza tetto, con 400 M per oggetto il minimo era 200.000
  const d=dec(input(100000,150000,4e8,3000))
  assert.ok(d.ammissibile)
  assert.ok(d.lotto!.alGiorno.prudente>50000&&d.lotto!.alGiorno.prudente<4e8*.0005)
  // anche con 100 miliardi per oggetto il minimo resta 50.000
  assert.ok(dec(input(100000,150000,1e11,3000)).ammissibile)
})

test('soglia di scambi della ricerca: negli hub piccoli un oggetto da 30 scambi al giorno passa (prima: «frequenza»)',()=>{
  const da30=()=>conScambi(input(),()=>30)
  assert.deepEqual(dec(da30()).motivi,['frequenza'])
  const i=da30();i.dati.scambiMinimi=20
  assert.ok(dec(i).ammissibile)
  const j=da30();j.dati.scambiMinimi=40
  assert.deepEqual(dec(j).motivi,['frequenza'])
  for(const x of [-1,NaN]){const k=da30();k.dati.scambiMinimi=x;assert.deepEqual(dec(k).motivi,['dati'])}
  // Le fasce continuano sotto 50: 25-50 e 12,5-25, così fra i meno scambiati vince ancora chi si scambia di più
  assert.deepEqual([20,30,49,50,0].map(fasciaScambi),[-2,-1,-1,0,-99])
  assert.equal(fasciaScambi(null),-99)
})
