// SOLO TEST: prezzi e personaggio fittizi, nessun accesso al gioco o a un account reale.
import { createRoot } from 'react-dom/client'
import { createElement } from 'react'
import '../src/index.css'
import '../src/App.css'

const lingua=new URLSearchParams(location.search).get('lingua')==='en'?'en':'it'
const archivio=new Map<string,string>()
Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:(k:string)=>archivio.get(k)??null,
  setItem:(k:string,v:string)=>archivio.set(k,String(v)),removeItem:(k:string)=>archivio.delete(k),clear:()=>archivio.clear(),
  key:(i:number)=>[...archivio.keys()][i]??null,get length(){return archivio.size}}})
localStorage.setItem('ta.impostazioni',JSON.stringify({lingua,hubIndice:0,profilo:'equilibrato',obiettivo:'profitto',
  scenarioTrading:'ottimistico',fondiPersonali:{'123456':5000000},avvisoOccasioni:false,avvisoSonoro:false,notifiche:false}))
localStorage.setItem('ta.sessione',JSON.stringify({characterId:123456,characterName:'Demo locale',
  accessToken:'token-fittizio-non-valido',refreshToken:'nessuno',scadenza:Date.now()+3600000}))
const originale=window.fetch.bind(window)
const merci=[{id:34,buy:100000,sell:150000,volume:10000,nome:'Modulo A — simulato'},
  {id:35,buy:50000,sell:70000,volume:50000,nome:'Modulo B — simulato'},
  {id:36,buy:250000,sell:340000,volume:5000,nome:'Modulo C — simulato'}]
window.fetch=async (input,init)=>{
  const u=new URL(String(input),location.origin)
  if(!u.hostname.includes('esi.evetech.net')&&!u.hostname.includes('fuzzwork.co.uk'))return originale(input,init)
  const signal=init?.signal
  signal?.throwIfAborted()
  const delay=Number((window as unknown as {ritardoDemo?:number}).ritardoDemo??0)
  if(delay)await new Promise<void>((ok,ko)=>{const t=setTimeout(ok,delay);signal?.addEventListener('abort',()=>{clearTimeout(t);ko(new DOMException('Aborted','AbortError'))},{once:true})})
  let data:unknown
  const header={'X-Pages':'1','Last-Modified':new Date(Date.now()-60000).toUTCString(),'Expires':new Date(Date.now()+300000).toUTCString()}
  if(u.hostname.includes('fuzzwork'))data=Object.fromEntries(merci.map(m=>[m.id,{buy:{max:String(m.buy),min:String(m.buy-1000),orderCount:'3',volume:'100000'},sell:{min:String(m.sell),max:String(m.sell+1000),orderCount:'3',volume:'100000'}}]))
  else if(u.pathname.endsWith('/skills'))data={total_sp:1000000,skills:[16622,3446,3443,3444].map(skill_id=>({skill_id,active_skill_level:5,trained_skill_level:5,skillpoints_in_skill:256000}))}
  else if(u.pathname.endsWith('/wallet/transactions')||u.pathname.endsWith('/wallet/journal')||u.pathname.endsWith('/standings'))data=[]
  else if(u.pathname.includes('/characters/')&&u.pathname.endsWith('/orders'))data=[]
  else if(u.pathname.includes('/markets/')&&u.pathname.endsWith('/types'))data=merci.map(m=>m.id)
  else if(u.pathname.includes('/history')){
    const m=merci.find(x=>x.id===Number(u.searchParams.get('type_id')))!,oggi=Math.floor(Date.now()/86400000)*86400000
    data=Array.from({length:60},(_,i)=>({date:new Date(oggi-(60-i)*86400000).toISOString().slice(0,10),
      volume:m.volume,average:(m.buy+m.sell)/2,highest:m.sell,lowest:m.buy*.9}))
  }else if(u.pathname.includes('/markets/')&&u.pathname.endsWith('/orders')){
    const m=merci.find(x=>x.id===Number(u.searchParams.get('type_id')))!
    data=[true,false].flatMap(is_buy_order=>[0,1,2].map(n=>({order_id:m.id*10+n+(is_buy_order?0:3),type_id:m.id,
      location_id:60003760,system_id:30000142,price:is_buy_order?m.buy-n*1000:m.sell+n*1000,
      is_buy_order,volume_remain:1000,min_volume:1,range:'station',issued:new Date(Date.now()-7200000).toISOString()})))
  }else if(u.pathname.includes('/universe/types/'))data={published:true,market_group_id:1}
  else if(u.pathname.includes('/markets/groups/'))data={name:'Ship Equipment'}
  else if(u.pathname.endsWith('/universe/names'))data=JSON.parse(String(init?.body??'[]')).map((id:number)=>({id,name:merci.find(m=>m.id===id)?.nome??'Demo'}))
  else if(u.pathname.endsWith('/universe/ids'))data={inventory_types:[{id:34,name:merci[0].nome}]}
  else throw new Error('Endpoint non simulato: '+u.pathname)
  return new Response(JSON.stringify(data),{headers:header})
}
const {default:Occasioni}=await import('../src/Occasioni')
createRoot(document.getElementById('root')!).render(<main style={{maxWidth:1050,margin:'auto',padding:16}}>
  <p role="note">{lingua==='it'?'AMBIENTE DI PROVA — prezzi e personaggio simulati':'TEST ENVIRONMENT — simulated prices and character'}</p>
  {createElement(Occasioni,{characterId:123456,saldo:25000000})}
</main>)
