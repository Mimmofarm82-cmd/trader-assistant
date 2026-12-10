import { useEffect, useMemo, useRef, useState } from 'react'
import { useRiempiUnaVolta } from './lib/riempiUnaVolta'
import {
  HUB,
  OBIETTIVI,
  PROFILI,
  LOGICA_TRADING,
  MOTORE_OCCASIONI,
  RICERCA,
  TEMPO_TRADING,
  type Hub,
  type NomeProfilo,
  type Obiettivo,
} from './config'
import { salvaPrevisione } from './lib/previsioni'
import { notifica, suonaAvviso } from './lib/avvisi'
import { pubblica, pubblicaOccasioni, type Cosa } from './lib/daFare'
import type { Punteggio } from './lib/punteggio'
import Divisione from './Divisione'
import { useCapitale } from './Capitale'
import { POLITICHE_MOTORE } from './lib/motoreOccasioni'
import DettaglioMotore from './DettaglioMotore'
import Grafico from './Grafico'
import { esiGetTutte, esiPost, formattaBreve, formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { esperienzaPerOggetto, type Esperienza } from './lib/esperienza'
import { aggiornaStorico, transazioniSalvate } from './lib/profitti'
import { locale, t, tx } from './lib/lingua'
import { apriNelGioco, testoFinestraInviata } from './lib/mercato'
import { cercaOccasioni, applicaMotore, applicaStrategiaMotore, punteggioMotore, confrontaMotore, type RapportoRicerca, type FiltriRicerca, type Occasione } from './lib/occasioni'
import FiltriOccasioni, { FILTRI_VUOTI, leggiFiltri } from './FiltriOccasioni'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { leggiNascosti, salvaNascosti } from './lib/nascosti'
import { aggiungiPreferito, togliPreferito, usePreferiti } from './lib/preferiti'
import { mmss, useAdesso } from './lib/orologio'
import { testoPerIlGioco } from './lib/prezzi'
import { tasseDelPersonaggio, type Tasse } from './lib/tasse'
import ModuloOrdine from './ModuloOrdine'
import { useOrdiniLiberi } from './SchedaVendita'
import TempoDisponibile from './TempoDisponibile'
import SoglieOccasione from './SoglieOccasione'
import { adattaAlTempo } from './lib/tempoTrading'
import { applica, type Valori, type Strategia } from './lib/strategie'
import { attivaStrategia, useStrategie } from './lib/strategieSalvate'
import { testoCondizione } from './Strategie'
import { giorniPerRiempire, testoTempo } from './lib/velocita'
import { sonoInLinea, useInLinea } from './lib/rete'

/**
 * Giorni stimati per comprare e per rivendere la quantità consigliata. Conta anche il prezzo:
 * se in pochi giorni qualcuno ha venduto basso come il tuo acquisto (o comprato alto come la
 * tua vendita), l'ordine si riempie solo in quei giorni.
 */
function tempi(o: Occasione) {
  if (o.valutazioneTrading) return {
    compra: o.valutazioneTrading.giorniAcquisto,
    vendi: o.valutazioneTrading.giorniVendita,
  }
  const giorni = o.storia.length || 1
  const giorniBuoniAcquisto = Math.max(0.05, o.storia.filter((g) => g.basso <= o.prezzoAcquisto).length / giorni)
  const giorniBuoniVendita = Math.max(0.05, o.storia.filter((g) => g.alto >= o.prezzoVendita).length / giorni)
  return {
    compra: giorniPerRiempire(o.pezziAlGiorno, 0, o.volumeGiornaliero, o.quotaAcquisti * giorniBuoniAcquisto),
    vendi: giorniPerRiempire(o.pezziAlGiorno, 0, o.volumeGiornaliero, (1 - o.quotaAcquisti) * giorniBuoniVendita),
  }
}
const giro = (o: Occasione) => {
  const x = tempi(o)
  return x.compra + x.vendi
}

/** Affidabilità per le strategie: un'occasione serve a comprare E vendere, quindi vale il lato con meno dati. */
function affidabilitaDueLati(c: Occasione['calibrazione']): 'bassa' | 'media' | 'alta' {
  if (!Array.isArray(c) || c.length < 2) return 'bassa'
  return c.every((x) => x.affidabilita === 'alta') ? 'alta' : 'media'
}

const numeroBreve = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n)
const percentuale = (n: number) =>
  new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(n)

// Occasioni già annunciate: non le ripeto per 6 ore, anche se ricarichi la pagina
const CHIAVE_AVVISATE = 'ta.occasioni-avvisate'
const SEI_ORE = 6 * 3_600_000
function giaAvvisata(typeId: number): boolean {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE_AVVISATE) ?? '{}') as Record<string, number>
    return Date.now() - (v[typeId] ?? 0) < SEI_ORE
  } catch {
    return false
  }
}
function segnaAvvisate(ids: number[]): void {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE_AVVISATE) ?? '{}') as Record<string, number>
    const adesso = Date.now()
    ids.forEach((id) => (v[id] = adesso))
    for (const k of Object.keys(v)) if (adesso - v[k] > SEI_ORE) delete v[k]
    localStorage.setItem(CHIAVE_AVVISATE, JSON.stringify(v))
  } catch {
    /* memoria non disponibile */
  }
}

const milioni = (n: number) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n / 1_000_000) + ' M'

const ETICHETTA_RISCHIO = {
  basso: () => t('Rischio basso'),
  medio: () => t('Rischio medio'),
  alto: () => t('Rischio alto'),
}

const MOTIVI_RICERCA:Record<string,()=>string>={
  dati:()=>t('Dati mancanti, vecchi o non verificati'),prezzi:()=>t('Prezzi non utilizzabili'),incrocio:()=>t('Prezzi incrociati'),
  quotazioni:()=>t('Quotazioni mancanti'),storico:()=>t('Storico insufficiente'),bolla:()=>t('Prezzo fuori dallo storico'),
  flusso:()=>t('Quantità incompatibile con i tempi'),budget:()=>t('Capitale insufficiente'),margine:()=>t('Margine insufficiente'),
  stress:()=>t('Ribasso di prova non sostenibile'),categoria:()=>t('Prodotti fuori dal perimetro'),filtri:()=>t('Filtri di ricerca'),
  prefiltro:()=>t('Prefiltro sui prezzi'),esposizione:()=>t('Ordini già aperti'),
  'lettura-fallita':()=>t('Letture non riuscite'),book:()=>t('Book incompleto o senza entrambi i lati'),
  frequenza:()=>t('Si scambia poco: l’ordine resterebbe fermo'),
  lato:()=>t('Quasi nessuno scambia al tuo prezzo di acquisto o di vendita'),
  lontano:()=>t('Da giorni nessuno scambia ai prezzi degli ordini in stazione'),
  poco:()=>t('Guadagno al giorno troppo piccolo per valere il lavoro'),
  attivita:()=>t('Pochi ordini in stazione: storico non letto'),
}

export default function Occasioni({
  characterId,
  saldo,
}: {
  characterId: number
  saldo: number | null
}) {
  const imp = useImpostazioni()
  const capitaleLetto = useCapitale(characterId, saldo)
  const ordiniLiberi = useOrdiniLiberi(characterId)
  const richiestaRicerca = useRef<{id:number;controller:AbortController}|null>(null)
  const sequenzaRicerca = useRef(0)
  const [rapporto, setRapporto] = useState<RapportoRicerca|null>(null)
  const hubIndice = imp.hubIndice
  const setHubIndice = (i: number) => cambiaImpostazioni({ hubIndice: i })
  const [budgetMilioni, setBudgetMilioni] = useState<string>('')
  const capitaleRichiesto=Number(budgetMilioni.replace(',','.'))*1_000_000
  const capitaleRicerca=capitaleLetto.cap?Math.min(capitaleRichiesto,capitaleLetto.cap.spendibile):0
  const budget=capitaleRicerca*POLITICHE_MOTORE[imp.profilo].quotaOggetto
  const [tasse, setTasse] = useState<Tasse | null>(null)
  const [occasioni, setOccasioni] = useState<Occasione[] | null>(null)
  const [avanzamento, setAvanzamento] = useState<string | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [erroreBudget, setErroreBudget] = useState(false)
  const [nascosti, setNascosti] = useState<number[]>(() => leggiNascosti())

  const nascondi = (typeId: number) => {
    const nuovi = [...nascosti, typeId]
    setNascosti(nuovi)
    salvaNascosti(nuovi)
  }
  const mostraTutti = () => {
    setNascosti([])
    salvaNascosti([])
  }
  const [escludiRischiose, setEscludiRischiose] = useState(true)
  // Filtri: salvati come li hai scritti; il nome serve una volta e non si salva
  const testiFiltri = { ...FILTRI_VUOTI, ...imp.filtriOccasioni }
  const [nome, setNome] = useState('')
  const [erroreNome, setErroreNome] = useState<string | null>(null)
  const [sbagliati, setSbagliati] = useState<ReturnType<typeof leggiFiltri>['sbagliati']>([])
  const [perNome, setPerNome] = useState(false) // l'ultima ricerca era per nome
  const compraMax = testiFiltri.compraMax === '' ? Infinity : Number(testiFiltri.compraMax)
  const vendiMax = testiFiltri.vendiMax === '' ? Infinity : Number(testiFiltri.vendiMax)
  const margineMin=leggiFiltri(testiFiltri).filtri.margineMin
  const nonNascoste = useMemo(
    () => occasioni?.filter((o) => !nascosti.includes(o.typeId)),
    [occasioni, nascosti],
  )
  const rischioseEscluse = escludiRischiose
    ? (nonNascoste?.filter((o) => o.rischio === 'alto').length ?? 0)
    : 0
  // I tuoi affari: rilette a ogni ricerca, così contano anche le vendite più recenti
  const esperienze = useMemo(
    () => (tasse && occasioni ? esperienzaPerOggetto(transazioniSalvate(), tasse) : new Map<number, Esperienza>()),
    [tasse, occasioni],
  )
  // Algoritmo di scelta: punteggio secondo lo stile, ordine secondo l'obiettivo, quantità e tempi
  // secondo lo scenario dei volumi (provvisorio). Lo stesso conto serve al confronto fra scenari.
  const archivioStrategie = useStrategie()
  const strategia = archivioStrategie.elenco.find((s) => s.id === archivioStrategie.attiva) ?? null
  const oraValutazione = Math.floor(useAdesso()/60_000)*60_000
  const { scelte: valutate, esclusiStrategia, esclusiMotore } = useMemo(() => {
    let esclusiStrategia=0,esclusiMotore=0
    const elenco:{o:Occasione;p:Punteggio}[]=[]
    for(const originale of nonNascoste??[]){
      let o=applicaMotore(originale,imp.profilo,imp.obiettivo,1,oraValutazione,budget)
      if(o&&imp.obiettivo==='pocoLavoro'){
        const adattamento=adattaAlTempo(o.motore?.lotto?.interventiAlGiorno??1,imp.tempoTrading,TEMPO_TRADING)
        o=applicaMotore(originale,imp.profilo,imp.obiettivo,adattamento.fattore,oraValutazione,budget)
      }
      if(!o){esclusiMotore++;continue}
      if(!perNome&&escludiRischiose&&o.rischio==='alto'){esclusiMotore++;continue}
      if(!perNome){
        const vincoli:Strategia={id:'vincoli-ricerca',nome:'Vincoli della ricerca',gruppo:{tipo:'tutte',regole:[
          {campo:'volume',op:'>=',valore:0},...(strategia?[strategia.gruppo]:[]),
          ...(margineMin!==null?[{campo:'margine' as const,op:'>=' as const,valore:margineMin*100}]:[])]}}
        o=applicaStrategiaMotore(o,vincoli,{compraMax:Number.isFinite(compraMax)?compraMax:null,vendiMax:Number.isFinite(vendiMax)?vendiMax:null})
        if(!o){if(strategia)esclusiStrategia++;else esclusiMotore++;continue}
      }
      const p=punteggioMotore(o)
      if(strategia&&!perNome){
        const valori:Valori={categoria:o.categoriaTrading??null,margine:o.margine*100,volume:o.volumeGiornaliero,
          capitale:o.investimento,durata:o.motore?.lotto?.giorni.lento??null,profitto:p.atteso,cambi:o.motore?.lotto?.modificheAlGiorno??p.interventi,
          affidabilita:affidabilitaDueLati(o.calibrazione),rischio:o.rischio}
        const r=applica(strategia.gruppo,valori)
        if(!r.passa){esclusiStrategia++;continue}
        p.strategia={nome:strategia.nome,spiegazioni:r.spiegazioni}
      }
      elenco.push({o,p})
    }
    elenco.sort((a,b)=>confrontaMotore(a.o,b.o,imp.obiettivo))
    return {scelte:elenco,esclusiStrategia,esclusiMotore}
  },[nonNascoste,imp.profilo,imp.obiettivo,imp.tempoTrading,escludiRischiose,perNome,compraMax,vendiMax,strategia,oraValutazione,budget,margineMin])
  const visibili = occasioni ? valutate.slice(0,RICERCA.quanti) : undefined
  // Prezzi troppo vecchi per decidere: le occasioni spariscono dalla classifica, e lo dico
  const prezziScaduti = (nonNascoste ?? []).filter(
    (o) => o.motore && oraValutazione - o.motore.input.dati.oraPrezzi > LOGICA_TRADING.massimaEtaPrezziMs,
  ).length

  // Le ultime occasioni servono anche a «Cosa fare adesso» (reinvestire gli ISK liberi)
  useEffect(() => {
    if (occasioni) pubblicaOccasioni(valutate)
  }, [occasioni, valutate])

  // Avviso nuove occasioni: quelle sopra la soglia vanno in «Cosa fare adesso»; le nuove suonano
  useEffect(() => {
    if (!imp.avvisoOccasioni || !occasioni) {
      pubblica('occasioni', [])
      return
    }
    const buone = valutate.filter((x) => x.p.atteso >= imp.sogliaOccasioni)
    const cose: Cosa[] = buone.slice(0, 3).map(({ o, p }) => ({
      id: `occasione-${o.typeId}`,
      fonte: 'occasioni',
      priorita: 2,
      icona: '💡',
      titolo: t('Occasione: {nome}', { nome: o.nome }),
      dettaglio: t('{isk} al giorno di profitto atteso. Ordine di acquisto a {prezzo} ISK per {n} pezzi.', {
        isk: formattaIsk(p.atteso),
        prezzo: formattaIsk(o.prezzoAcquisto).replace(' ISK', ''),
        n: formattaNumero(o.pezziAlGiorno),
      }),
      valore: p.atteso,
      apri: { typeId: o.typeId, prezzo: o.prezzoAcquisto, quantita: o.pezziAlGiorno },
      vai: { etichetta: t('Vedi l’occasione'), dove: { gruppo: 'trading', schedaTrading: 'stazione' } },
    }))
    pubblica('occasioni', cose)
    const nuove = buone.filter((x) => !giaAvvisata(x.o.typeId))
    if (nuove.length) {
      segnaAvvisate(nuove.map((x) => x.o.typeId))
      if (imp.avvisoSonoro) suonaAvviso()
      if (imp.notifiche)
        notifica(
          nuove.length === 1 ? t('Nuova occasione') : t('{n} nuove occasioni', { n: nuove.length }),
          nuove.map((x) => `${x.o.nome}: ${formattaIsk(x.p.atteso)}`).join(', '),
          undefined,
          '#/trading/stazione',
        )
    }
  }, [valutate, occasioni, imp.avvisoOccasioni, imp.sogliaOccasioni, imp.avvisoSonoro, imp.notifiche])

  useEffect(() => {
    let viva=true
    setTasse(null)
    richiestaRicerca.current?.controller.abort()
    richiestaRicerca.current=null
    setOccasioni(null)
    setRapporto(null)
    setAvanzamento(null)
    tasseDelPersonaggio(characterId,(HUB[hubIndice]??HUB[0]).stazione)
      .then(x=>{if(viva)setTasse(x)}).catch((e:Error)=>{if(viva)setErrore(e.message)})
    return ()=>{viva=false;richiestaRicerca.current?.controller.abort();richiestaRicerca.current=null}
  },[characterId,hubIndice])
  useRiempiUnaVolta(capitaleLetto.cap!==null,()=>
    setBudgetMilioni(v=>v===''?String(Math.max(0,Math.floor(capitaleLetto.cap!.spendibile/1_000_000))):v))
  const [ultimaRicerca, setUltimaRicerca] = useState<number | null>(null)
  const { inLinea } = useInLinea()
  const [automatico, setAutomatico] = useState(true)
  const adesso = useAdesso()
  const intervallo = RICERCA.aggiornaOgniMinuti * 60_000
  const mancano = ultimaRicerca === null ? null : ultimaRicerca + intervallo - adesso

  const cerca = async (daSolo = false) => {
    if (!tasse) return
    // Offline non cerco: le quotazioni salvate non diventano occasioni nuove
    if (!sonoInLinea()) return daSolo ? undefined : setErrore(t('Sei offline: la ricerca si può rifare quando torna la connessione.'))
    if (!Number.isFinite(budget) || !(budget > 0)) {
      setErrore(t('Inserisci un capitale valido e attendi la lettura del capitale spendibile.'))
      setErroreBudget(true)
      document.getElementById('budget')?.focus()
      return
    }
    const { filtri: daTesti, sbagliati: male } = leggiFiltri(testiFiltri)
    setSbagliati(male)
    if (male.length) {
      setErrore(t('Correggi i filtri segnati in rosso.'))
      return
    }
    richiestaRicerca.current?.controller.abort()
    const controller=new AbortController(),id=++sequenzaRicerca.current
    richiestaRicerca.current={id,controller}
    const corrente=()=>richiestaRicerca.current?.id===id&&!controller.signal.aborted
    let filtri: FiltriRicerca = daTesti
    setErrore(null)
    setErroreNome(null)
    if (nome.trim()) {
      try {
        const r = await esiPost<{ inventory_types?: { id: number; name: string }[] }>('/universe/ids', [nome.trim()],false,controller.signal)
        if(!corrente())return
        const tipi = r?.inventory_types ?? []
        if (!tipi.length) {
          setErroreNome(t('Non trovo «{nome}»: scrivi il nome esatto in inglese, come nel gioco.', { nome: nome.trim() }))
          return
        }
        filtri = { ...filtri, tipi: tipi.map((x) => x.id) }
      } catch (e) {
        if(corrente())setErrore((e as Error).message)
        return
      }
    }
    setErrore(null)
    setErroreBudget(false)
    // Nell'aggiornamento automatico la lista vecchia resta visibile finché arriva la nuova.
    if (!daSolo) setOccasioni(null)
    setAvanzamento(t('Avvio la ricerca…'))
    try {
      // Sempre dati freschi: sia il clic sia l'aggiornamento automatico rifanno la ricerca.
      const storico=await aggiornaStorico(characterId,false,controller.signal)
      controller.signal.throwIfAborted()
      if(!storico.completo.transazioni||!storico.completo.registro)throw new Error(t('Storico incompleto: rileggi i dati prima di proporre nuovi investimenti.'))
      const aperti = await esiGetTutte<{ type_id: number }>(`/characters/${characterId}/orders`, true,controller.signal)
      controller.signal.throwIfAborted()
      const r = await cercaOccasioni(HUB[hubIndice], budget, tasse, testo=>{if(corrente())setAvanzamento(testo)}, true, filtri,
        new Set(aperti.map((o) => o.type_id)),{signal:controller.signal,rapporto:r=>{if(corrente())setRapporto(r)}})
      if(!corrente())return
      setOccasioni(r)
      setPerNome(!!filtri.tipi)
    } catch (e) {
      if(corrente())setErrore((e as Error).message)
    } finally {
      if(corrente()){setAvanzamento(null);setUltimaRicerca(Date.now());richiestaRicerca.current=null}
    }
  }

  // Con l'avviso acceso la prima ricerca parte da sola, poi si ripete ogni 10 minuti
  useEffect(() => {
    if (imp.avvisoOccasioni && inLinea && tasse && budget > 0 && ultimaRicerca === null && avanzamento === null) cerca(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imp.avvisoOccasioni, inLinea, tasse, budget, ultimaRicerca, avanzamento])

  // Allo zero del conto alla rovescia la ricerca riparte da sola.
  useEffect(() => {
    if (automatico && inLinea && mancano !== null && mancano <= 0 && avanzamento === null) cerca(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [automatico, inLinea, mancano, avanzamento])

  return (
    <section className="occasioni">
      <h2>{t('Cerca occasioni')}</h2>
      <p className="tenue">
        {tx(
          'Station trading: compri con un ordine di acquisto e rivendi con un ordine di vendita nella stessa stazione. Ti mostro le {quanti} occasioni migliori per l’obiettivo scelto, calcolate sul {prudente}: tempi più lenti e un ribasso di prova. Solo prodotti normali del mercato che si scambiano spesso (almeno {scambi} volte al giorno nella regione; negli hub piccoli, dove pochi oggetti ci arrivano, fino a {minimo}), perché i tuoi ordini non restino fermi, con prezzi verificati sugli ordini veri di CCP: niente SKIN, oggetti da evento o legacy.',
          { quanti: RICERCA.quanti, scambi: MOTORE_OCCASIONI.frequenza.scambiMinimi, minimo: MOTORE_OCCASIONI.frequenza.scambiMinimiHubPiccoli, prudente: <b>{t('risultato prudente')}</b> },
        )}
      </p>

      {/* Ogni occasione usa due ordini (acquisto e rivendita): senza ordini liberi resta solo da guardare */}
      {ordiniLiberi && (ordiniLiberi.liberi < 2 ? (
        <p className="avviso-ordini" role="status">
          <strong>{ordiniLiberi.liberi === 0
            ? t('Non hai ordini liberi (0 su {massimi}).', { massimi: ordiniLiberi.massimi })
            : t('Ti resta 1 ordine libero su {massimi}.', { massimi: ordiniLiberi.massimi })}</strong>{' '}
          {t('Ogni occasione ne usa 2, uno per comprare e uno per rivendere: puoi guardarle, ma per metterle in gioco chiudi prima qualche ordine o allena le skill Trade (+4 ordini per livello), Retail (+8), Wholesale (+16) o Tycoon (+32).')}
        </p>
      ) : (
        <p className="tenue piccolo" role="status">
          {t('Ordini liberi: {liberi} su {massimi}. Ogni occasione ne usa 2, uno per comprare e uno per rivendere.', ordiniLiberi)}
        </p>
      ))}

      <div className="filtri">
        <label>
          <span className="etichetta">{t('Stazione')}</span>
          <select value={hubIndice} onChange={(e) => setHubIndice(Number(e.target.value))}>
            {HUB.map((h, i) => (
              <option key={h.stazione} value={i}>
                {h.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={`etichetta ${erroreBudget ? 'da-correggere' : ''}`}>
            {t('Capitale totale per la ricerca (milioni ISK)')} {erroreBudget && <em>{t('da correggere')}</em>}
          </span>
          <input
            id="budget"
            name="budget"
            inputMode="decimal"
            value={budgetMilioni}
            onChange={(e) => {
              setBudgetMilioni(e.target.value)
              setErroreBudget(false)
            }}
            aria-invalid={erroreBudget || undefined}
          />
        </label>
        <button className="primario" onClick={() => cerca()} disabled={!tasse || avanzamento !== null || !inLinea}>
          {avanzamento ? t('Cerco…') : ultimaRicerca ? t('Cerca di nuovo') : t('Trova le migliori 10')}
        </button>
      </div>

      <FiltriOccasioni
        valori={testiFiltri}
        cambia={(v) => {
          cambiaImpostazioni({ filtriOccasioni: v })
          setSbagliati([])
        }}
        sbagliati={sbagliati}
        nome={nome}
        cambiaNome={(s) => {
          setNome(s)
          setErroreNome(null)
        }}
        erroreNome={erroreNome}
      />

      <AvvisoOccasioni />

      {!inLinea && ultimaRicerca !== null && occasioni && (
        <p className="negativo" role="status">
          📴{' '}
          {t('Offline: questi risultati sono delle {ora} e non si aggiornano. Non sono occasioni nuove: ricontrolla quando torna la connessione.', {
            ora: new Date(ultimaRicerca).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
          })}
        </p>
      )}

      {ultimaRicerca !== null && (
        <div className="countdown">
          <div>
            <span className="etichetta">
              {automatico ? t('Prossimo aggiornamento tra') : t('Aggiornamento automatico spento')}
            </span>
            {automatico && (
              <span className={`conto grande ${mancano !== null && mancano < 60_000 ? 'quasi' : ''}`}>
                {avanzamento ? t('in corso…') : mmss(mancano ?? 0)}
              </span>
            )}
          </div>
          <label className="interruttore">
            <input
              type="checkbox"
              checked={automatico}
              onChange={(e) => setAutomatico(e.target.checked)}
            />
            {t('Aggiorna da solo ogni {minuti} minuti', { minuti: RICERCA.aggiornaOgniMinuti })}
          </label>
          {automatico && avanzamento === null && mancano !== null && (
            <div
              className="barra"
              role="progressbar"
              aria-label={t('Tempo al prossimo aggiornamento')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round((1 - Math.max(0, mancano) / intervallo) * 100)}
            >
              <div style={{ width: `${(1 - Math.max(0, mancano) / intervallo) * 100}%` }} />
            </div>
          )}
        </div>
      )}

      <div className="scelta">
        <div>
          <span className="etichetta">{t('Limiti di rischio')}</span>
          <div className="segmenti" role="radiogroup" aria-label={t('Stile di trading')}>
            {(Object.keys(PROFILI) as NomeProfilo[]).map((k) => (
              <button
                key={k}
                role="radio"
                aria-checked={imp.profilo === k}
                className={imp.profilo === k ? 'attiva' : ''}
                onClick={() => cambiaImpostazioni({ profilo: k })}
              >
                {PROFILI[k].etichetta}
              </button>
            ))}
          </div>
          <p className="tenue piccolo">{t('Massimo {quota} per oggetto; rientro nello scenario lento entro {giorni} giorni.',{
            quota:percentuale(POLITICHE_MOTORE[imp.profilo].quotaOggetto),giorni:POLITICHE_MOTORE[imp.profilo].giorniLenti})}</p>
        </div>
        <div>
          <span className="etichetta">{t('Obiettivo')}</span>
          <div className="segmenti" role="radiogroup" aria-label={t('Obiettivo')}>
            {(Object.keys(OBIETTIVI) as Obiettivo[]).map((k) => (
              <button
                key={k}
                role="radio"
                aria-checked={imp.obiettivo === k}
                className={imp.obiettivo === k ? 'attiva' : ''}
                onClick={() => cambiaImpostazioni({ obiettivo: k })}
              >
                {OBIETTIVI[k].etichetta}
              </button>
            ))}
          </div>
          <p className="tenue piccolo">{OBIETTIVI[imp.obiettivo].descrizione}</p>
          {imp.obiettivo === 'pocoLavoro' && <TempoDisponibile />}
        </div>
        <div>
          <label>
            <span className="etichetta">{t('Strategia personale')}</span>
            <select value={archivioStrategie.attiva ?? ''} onChange={(e) => attivaStrategia(e.target.value || null)}>
              <option value="">{t('Nessuna')}</option>
              {archivioStrategie.elenco.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                </option>
              ))}
            </select>
          </label>
          <p className="tenue piccolo">
            {strategia
              ? t('La strategia «{n}» ha escluso {e} occasioni fra quelle che avevano passato i controlli. Le crei e modifichi in Trading → Strategie.', { n: strategia.nome, e: esclusiStrategia })
              : t('Le strategie si creano in Trading → Strategie.')}
          </p>
        </div>
        <div className="riferimento-motore">
          <strong>{t('Un solo riferimento, tre esiti da confrontare')}</strong>
          <p className="tenue piccolo">{t('Classifica e piano usano lo scenario prudente e l’obiettivo scelto. Ogni scheda mostra anche il riferimento e lo scenario favorevole; nessun selettore aumenta il profitto usato per decidere.')}</p>
          <p className="tenue piccolo">{t('Senza riempimenti personali sufficienti i volumi restano ipotesi e la fiducia è bassa. I dati degli acquisti e delle vendite restano separati.')}</p>
        </div>
      </div>

      <p className="stazione-gioco">
        {tx('Nella finestra «Select Station» del gioco scegli: {stazione}', {
          stazione: <b>{(HUB[hubIndice] ?? HUB[0]).nomeStazione}</b>,
        })}
      </p>

      {tasse && (
        <p className="tenue piccolo">
          {t('Le tue tasse: vendita {vendita} (Accounting {accounting}), broker {broker} (Broker Relations {broker_relations}).', {
            vendita: percentuale(tasse.vendita),
            accounting: tasse.accounting,
            broker: percentuale(tasse.broker),
            broker_relations: tasse.brokerRelations,
          })}{' '}
          {tasse.standing
            ? t('Il broker tiene conto dei tuoi standing: {corp} con la corporazione della stazione, {fazione} con la fazione.', {
                corp: tasse.standing.corp.toLocaleString(locale, { maximumFractionDigits: 2 }),
                fazione: tasse.standing.fazione.toLocaleString(locale, { maximumFractionDigits: 2 }),
              })
            : t('Gli standing, che abbassano il broker, non sono ancora letti: rifai il login per dare il permesso. Intanto la stima è prudente.')}
        </p>
      )}

      {capitaleLetto.cap && <p className="tenue piccolo">{t('Spendibile dopo il fondo nave: {isk}. Il piano conserva inoltre il 20% liquido.',{isk:formattaIsk(capitaleLetto.cap.spendibile)})}</p>}
      {rapporto && <p className="tenue piccolo" role="status">{t('Universo: {universo}; candidati verificati: {verificati}; dati validi: {risultati}; esclusi dai limiti attuali: {esclusi}.',{
        universo:rapporto.universo,verificati:rapporto.verificati,risultati:rapporto.risultati,esclusi:esclusiMotore})}{' '}
        {rapporto.limiteRaggiunto&&t('Ricerca limitata a un campione di candidati: non è una scansione completa del mercato.')}{' '}
        {rapporto.sogliaScambi<MOTORE_OCCASIONI.frequenza.scambiMinimi&&!perNome&&t('In questo hub pochi oggetti si scambiano almeno {normale} volte al giorno: ho cercato fra quelli che si scambiano almeno {soglia} volte.',
          {normale:MOTORE_OCCASIONI.frequenza.scambiMinimi,soglia:rapporto.sogliaScambi})}{' '}
        {rapporto.erroriRete>0&&t('Letture fallite: {n}. Copertura parziale.',{n:rapporto.erroriRete})}</p>}
      {avanzamento && (
        <div className="avanzamento" role="status">
          <span className="rotella" aria-hidden="true" /> {avanzamento}{' '}
          <button onClick={()=>{richiestaRicerca.current?.controller.abort();richiestaRicerca.current=null;setAvanzamento(null);setUltimaRicerca(Date.now())}}>{t('Annulla ricerca')}</button>
        </div>
      )}

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}

      <label className="interruttore">
        <input
          type="checkbox"
          checked={escludiRischiose}
          onChange={(e) => setEscludiRischiose(e.target.checked)}
        />
        {t('Escludi le occasioni ad alto rischio')}
        {rischioseEscluse > 0 && (
          <span className="tenue piccolo">{t('({n} escluse)', { n: rischioseEscluse })}</span>
        )}
      </label>

      {prezziScaduti>0 && !avanzamento && (
        <p className="avviso-copertura" role="status">
          {prezziScaduti === 1
            ? t('1 occasione non è più mostrata: i suoi prezzi hanno più di {minuti} minuti. Premi «Cerca di nuovo» per rileggerli.', { minuti: Math.round(LOGICA_TRADING.massimaEtaPrezziMs / 60_000) })
            : t('{n} occasioni non sono più mostrate: i loro prezzi hanno più di {minuti} minuti. Premi «Cerca di nuovo» per rileggerli.', { n: prezziScaduti, minuti: Math.round(LOGICA_TRADING.massimaEtaPrezziMs / 60_000) })}
        </p>
      )}
      {visibili?.length===0 && prezziScaduti===0 && <p className="tenue" role="status">{t('Nessuna operazione supera i controlli attuali. Controlla copertura, costi e vincoli prima di cambiare i filtri.')}</p>}
      {visibili?.length===0 && prezziScaduti===0 && !perNome && hubIndice!==0 && (
        <p className="tenue">{t('In questo hub oggi niente supera i controlli. A Jita si scambia molto di più: prova a cercare lì.')}{' '}
          <button onClick={()=>setHubIndice(0)}>{t('Passa a Jita')}</button></p>
      )}
      {rapporto&&Object.keys(rapporto.esclusi).length>0&&<details className="pannello">
        <summary>{t('Perché alcuni candidati sono stati esclusi?')}</summary>
        <ul>{Object.entries(rapporto.esclusi).sort(([a],[b])=>a.localeCompare(b)).map(([motivo,n])=><li key={motivo}>
          {(MOTIVI_RICERCA[motivo]??MOTIVI_RICERCA.dati)()}: {formattaNumero(n)}</li>)}</ul>
      </details>}

      {visibili && visibili.length > 0 && <Divisione characterId={characterId} saldo={saldo} occasioni={imp.obiettivo==='scambi'?visibili:valutate} capitaleRicerca={capitaleRicerca} />}

      <ol className="elenco">
        {visibili?.map(({ o, p }, i) => (
          <Scheda
            key={o.typeId}
            o={o}
            p={p}
            obiettivo={imp.obiettivo}
            budget={budget}
            posizione={i + 1}
            esperienza={esperienze.get(o.typeId)}
            hub={HUB[hubIndice] ?? HUB[0]}
            tasse={tasse}
            onNascondi={() => nascondi(o.typeId)}
            onScelta={() =>
              salvaPrevisione(o, p, (HUB[hubIndice] ?? HUB[0]).stazione, imp.profilo, imp.obiettivo)
            }
          />
        ))}
      </ol>

      {nascosti.length > 0 && (
        <p className="tenue piccolo">
          {t('Oggetti che hai nascosto: {n}.', { n: nascosti.length })}{' '}
          <button className="collegamento" onClick={mostraTutti}>
            {t('Mostrali di nuovo')}
          </button>
        </p>
      )}

      {visibili && visibili.length > 0 && (
        <p className="tenue piccolo">
          {t(
            'Il riferimento usa una quota personale ipotizzata di {quota} del flusso attribuito alla stazione. Il risultato prudente include ribasso e tempi più lenti. Le bande sono ipotesi di sensibilità, non probabilità misurate.',
            { quota: percentuale(LOGICA_TRADING.quotaPersonale) },
          )}
        </p>
      )}
    </section>
  )
}

/** Tre modi di fare lo stesso affare: con due ordini, comprando subito o vendendo subito. */
function OrdineOSubito({ o, tasse }: { o: Occasione; tasse: Tasse }) {
  const x = tempi(o)
  const modi = [
    {
      nome: t('Ordine di acquisto + ordine di vendita'),
      perPezzo: o.guadagnoUnitario,
      tempo: x.compra + x.vendi,
    },
    {
      nome: t('Compri subito + ordine di vendita'),
      perPezzo: o.prezzoVendita * (1 - tasse.broker - tasse.vendita) - o.prezzoSubitoAcquisto,
      tempo: x.vendi,
    },
    {
      nome: t('Ordine di acquisto + vendi subito'),
      perPezzo: o.prezzoSubitoVendita * (1 - tasse.vendita) - o.prezzoAcquisto * (1 + tasse.broker),
      tempo: x.compra,
    },
  ]
  return (
    <details className="subito">
      <summary className="piccolo">⚡ {t('Con ordine o subito? Confronta guadagno e tempo')}</summary>
      <div className="scorri-lato">
        <table className="velocita-tabella">
          <thead>
            <tr>
              <th scope="col">{t('Come')}</th>
              <th scope="col">{t('Guadagno per pezzo')}</th>
              <th scope="col">{t('Per {n} pezzi', { n: formattaNumero(o.pezziAlGiorno) })}</th>
              <th scope="col">{t('Tempo')}</th>
            </tr>
          </thead>
          <tbody>
            {modi.map((m) => (
              <tr key={m.nome}>
                <th scope="row">{m.nome}</th>
                <td className={`numero ${m.perPezzo < 0 ? 'negativo' : 'positivo'}`}>{formattaIsk(m.perPezzo)}</td>
                <td className={`numero ${m.perPezzo < 0 ? 'negativo' : 'positivo'}`}>
                  {formattaIsk(m.perPezzo * o.pezziAlGiorno)}
                </td>
                <td>{testoTempo(m.tempo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="tenue piccolo">
        {t('Comprare o vendere subito non paga la commissione del broker su quel lato, ma prendi il prezzo peggiore. Nello station trading di solito mangia quasi tutto il margine: conviene solo se il margine è largo o se ti serve liberare ISK.')}
      </p>
    </details>
  )
}

/** Interruttore e soglia per l'avviso delle nuove occasioni */
export function AvvisoOccasioni() {
  const imp = useImpostazioni()
  const [testo, setTesto] = useState(() => String(imp.sogliaOccasioni / 1_000_000).replace('.', ','))
  const valore = Number(testo.trim().replace(',', '.'))
  const valido = testo.trim() !== '' && valore > 0
  return (
    <div className="pannello blocco avviso-occasioni">
      <label className="interruttore">
        <input
          type="checkbox"
          checked={imp.avvisoOccasioni}
          onChange={(e) => cambiaImpostazioni({ avvisoOccasioni: e.target.checked })}
        />
        🔔 {t('Cerca da solo e avvisami quando c’è un’occasione buona')}
      </label>
      <label>
        <span className={`etichetta ${valido ? '' : 'da-correggere'}`}>
          {t('Profitto atteso minimo (milioni ISK al giorno)')} {!valido && <em>{t('da correggere')}</em>}
        </span>
        <input
          inputMode="decimal"
          value={testo}
          aria-invalid={!valido || undefined}
          onChange={(e) => {
            setTesto(e.target.value)
            const n = Number(e.target.value.trim().replace(',', '.'))
            if (e.target.value.trim() && n > 0) cambiaImpostazioni({ sogliaOccasioni: n * 1_000_000 })
          }}
        />
      </label>
      <p className="tenue piccolo">
        {imp.avvisoOccasioni
          ? t('Acceso: la ricerca riparte ogni {minuti} minuti anche mentre sei in altre schede. Le occasioni sopra la soglia finiscono in «Cosa fare adesso», nella pagina Inizio.', {
              minuti: RICERCA.aggiornaOgniMinuti,
            })
          : t('Spento: cerco solo quando premi il pulsante.')}{' '}
        {t('Suono e notifiche si accendono in Impostazioni.')}
      </p>
    </div>
  )
}

export function Scheda({
  o,
  p,
  obiettivo,
  budget,
  posizione,
  esperienza,
  hub,
  tasse,
  onNascondi,
  onScelta,
}: {
  o: Occasione
  p: Punteggio
  obiettivo: Obiettivo
  budget: number
  posizione: number
  esperienza?: Esperienza
  hub: Hub
  tasse: Tasse | null
  onNascondi: () => void
  onScelta: () => void // hai copiato il prezzo d'acquisto: salvo la previsione
}) {
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const [modulo, setModulo] = useState<'acquisto' | 'vendita' | null>(null)
  const avvisa = (testo: string) => {
    setMessaggio(testo)
    setTimeout(() => setMessaggio(null), 6000)
  }
  const copiaQuantita = async () => {
    try {
      await navigator.clipboard.writeText(String(o.pezziAlGiorno))
      avvisa(t('Quantità copiata: incollala nel campo Quantity con Ctrl+V'))
    } catch {
      avvisa(t('Non riesco a copiare: scrivi la quantità a mano'))
    }
  }
  const copia = async (prezzo: number, acquisto: boolean) => {
    try {
      await navigator.clipboard.writeText(testoPerIlGioco(prezzo))
      avvisa(
        acquisto
          ? t('Prezzo di acquisto copiato: incollalo nel gioco con Ctrl+V')
          : t('Prezzo di vendita copiato: incollalo nel gioco con Ctrl+V'),
      )
    } catch {
      avvisa(t('Non riesco a copiare: scrivi il prezzo a mano'))
    }
  }
  const apri = async () => {
    try {
      await apriNelGioco(o.typeId)
      avvisa(testoFinestraInviata())
    } catch (e) {
      avvisa((e as Error).message)
    }
  }
  const migliore = posizione === 1
  const preferito = usePreferiti().ids.includes(o.typeId)

  return (
    <li className={`occasione ${migliore ? 'la-migliore' : ''}`}>
      <div className="posizione" aria-hidden="true">
        {posizione}
      </div>
      <img src={iconaOggetto(o.typeId)} alt="" width={48} height={48} />
      <div className="ordine-corpo">
        <div className="ordine-riga">
          {migliore && <div className="bollino">★ {t('Migliore occasione')}</div>}
          <span className={`rischio rischio-${o.rischio}`}>{ETICHETTA_RISCHIO[o.rischio]()}</span>
        </div>
        <strong className="nome">{o.nome}</strong>
        {o.motore && <DettaglioMotore decisione={o.motore} />}
        {obiettivo === 'scambi' && typeof o.motore?.scambiRegione === 'number' && (
          <div className="metrica">
            {formattaNumero(Math.round(o.motore.scambiRegione))}{' '}
            <span className="tenue piccolo">{t('scambi al giorno nella regione')}</span>
          </div>
        )}
        {obiettivo === 'rendimento' && (
          <div className="metrica">
            {percentuale(p.rendimento)}{' '}
            <span className="tenue piccolo">{t('al giorno sul capitale investito')}</span>
          </div>
        )}
        {obiettivo === 'velocita' && (
          <div className="metrica">
            {testoTempo(o.motore?.lotto?.giorni.lento??giro(o))} <span className="tenue piccolo">{t('per comprare e rivendere tutto')}</span>
          </div>
        )}
        {obiettivo === 'pocoLavoro' && !p.tempo && (
          <div className="metrica">
            {formattaIsk(p.perIntervento)}{' '}
            <span className="tenue piccolo">
              {o.motore?t('per intervento pianificato ({n} operazioni al giorno)',{n:numeroBreve(p.interventi)}):t('per intervento (circa {n} cambi di prezzo al giorno)', { n: p.interventi })}
            </span>
          </div>
        )}
        {obiettivo === 'pocoLavoro' && p.tempo && (
          <>
            <div className="metrica">
              {formattaIsk(p.atteso * p.tempo.fattore)}{' '}
              <span className="tenue piccolo">{t('al giorno con il tempo che hai')}</span>
            </div>
            <div className="tenue piccolo">
              {p.tempo.adatta
                ? t('Chiede circa {s} cambi di prezzo al giorno, tu ne fai {q}: adatto. Giro completo: {giro}.', {
                    s: numeroBreve(p.tempo.servono),
                    q: numeroBreve(p.tempo.possibili),
                    giro: testoTempo(giro(o)),
                  })
                : t('Chiede circa {s} cambi di prezzo al giorno, tu ne fai {q}: tengo il {quota} del profitto atteso. Giro completo: {giro}.', {
                    s: numeroBreve(p.tempo.servono),
                    q: numeroBreve(p.tempo.possibili),
                    quota: percentuale(p.tempo.fattore),
                    giro: testoTempo(giro(o)),
                  })}{' '}
              {t("I cambi al giorno sono una stima dai cambi di prezzo dell'ultima ora.")}
            </div>
          </>
        )}
        <div className="profitto">
          {formattaIsk(p.atteso)} <span className="tenue piccolo">{o.motore?t('al giorno · scenario prudente'):t('al giorno · profitto atteso')}</span>
        </div>
        {Array.isArray(o.calibrazione) &&
          o.calibrazione.map((c) => {
            const v = {
              f: new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(c.fattore),
              a: c.affidabilita === 'alta' ? t('alta') : t('media'),
              n: c.ordini,
              g: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(c.giorni),
            }
            return (
              <div key={String(c.acquisto)} className="tenue piccolo">
                📈{' '}
                {c.acquisto
                  ? t('Acquisti tarati sui tuoi ordini in questa stazione: quota personale ×{f} (affidabilità {a}: {n} ordini, {g} giorni).', v)
                  : t('Vendite tarate sui tuoi ordini in questa stazione: quota personale ×{f} (affidabilità {a}: {n} ordini, {g} giorni).', v)}
              </div>
            )
          })}
        {p.strategia && (
          <div className="tenue piccolo">
            🎯 {t('Strategia «{n}»:', { n: p.strategia.nome })}{' '}
            {p.strategia.spiegazioni.map((x) => `${x.ok ? '✓' : '✗'} ${testoCondizione(x.condizione)}`).join(' · ')}
          </div>
        )}
        {!o.motore && (
        <details className="perche">
          <summary>
            {p.atteso > o.profittoGiornaliero
              ? t('Perché questo numero? Stimato {stima}, sale al {quota} grazie ai tuoi affari', {
                  stima: formattaIsk(o.profittoGiornaliero),
                  quota: percentuale(p.atteso / o.profittoGiornaliero),
                })
              : t('Perché questo numero? Stimato {stima}, ne resta il {quota} dopo i rischi', {
                  stima: formattaIsk(o.profittoGiornaliero),
                  quota: percentuale(o.profittoGiornaliero > 0 ? p.atteso / o.profittoGiornaliero : 0),
                })}
          </summary>
          {p.bonus && (
            <p className="piccolo">
              <b>{t('I tuoi affari')}</b> +{percentuale(p.bonus.valore - 1)} <span className="tenue">({p.bonus.spiegazione})</span>
            </p>
          )}
          {p.fattori.length === 0 ? (
            <p className="piccolo">{t('Nessun rischio rilevato: il profitto atteso coincide con la stima.')}</p>
          ) : (
            <ul>
              {p.fattori.map((f) => (
                <li key={f.chiave}>
                  <b>{f.nome}</b> −{percentuale(1 - f.valore)}{' '}
                  <span className="tenue">({f.spiegazione})</span>
                </li>
              ))}
            </ul>
          )}
        </details>
        )}
        <SoglieOccasione o={o} budget={budget} />
        <div className="ordine-riga dati">
          <span>{tx('Compra a {prezzo}', { prezzo: <b>{formattaIsk(o.prezzoAcquisto)}</b> })}</span>
          <span>{tx('Vendi a {prezzo}', { prezzo: <b>{formattaIsk(o.prezzoVendita)}</b> })}</span>
          <span>
            {tx('Quantità consigliata {n}', { n: <b>{formattaNumero(o.pezziAlGiorno)} {t('pz')}</b> })}
          </span>
        </div>
        <div className="ordine-riga dati tenue">
          <span>{t('Margine netto {pct}', { pct: percentuale(o.margine) })}</span>
          <span>{t('Scambiati nella regione: {n}/giorno', { n: formattaNumero(Math.round(o.volumeGiornaliero)) })}</span>
          <span>{t('Quantità per giro: {n} pezzi', { n: formattaNumero(o.pezziAlGiorno) })}</span>
          <span>{t('Investi {isk}', { isk: milioni(o.investimento) })}</span>
          <span>
            {t('Concorrenti {acquisto} in acquisto, {vendita} in vendita', {
              acquisto: o.concorrentiAcquisto,
              vendita: o.concorrentiVendita,
            })}
          </span>
        </div>
        {o.valutazioneTrading?.costi && (
          <p className="piccolo tenue">
            {t('Scenario provvisorio: quota stazione {stazione}, quota personale {personale}. Tempi non garantiti.', {
              stazione: percentuale(o.valutazioneTrading.ipotesi.quotaStazione),
              personale: percentuale(o.valutazioneTrading.ipotesi.quotaPersonale),
            })}{' '}
            {t('Ribasso di prova: profitto residuo {isk} per giro.', { isk: formattaIsk(o.valutazioneTrading.profittoStress) })}{' '}
            {t('Riserva per modifiche ordine: {isk}.', { isk: formattaIsk(o.valutazioneTrading.costi.reinserimenti) })}
          </p>
        )}
        <div className="ordine-riga dati piccolo">
          <span>
            ⏱ {tx('Compri in {tempo}', { tempo: <b>{testoTempo(tempi(o).compra)}</b> })}
          </span>
          <span>{tx('rivendi in {tempo}', { tempo: <b>{testoTempo(tempi(o).vendi)}</b> })}</span>
        </div>
        {tasse && !o.motore && <OrdineOSubito o={o} tasse={tasse} />}
        {o.motore && <p className="tenue piccolo">{t('Questa scheda simula un singolo lotto. Per distribuire il capitale usa il piano condiviso; non sommare i profitti delle schede.')}</p>}
        <p className="piccolo tenue fonte-prezzi">
          {o.prezzi.fonte === 'ccp'
            ? '🟢 ' +
              t('Prezzi del mercato CCP, dati delle {ora}.', {
                ora: new Date(o.prezzi.ora).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
              })
            : '🟡 ' + t('Prezzi dal riassunto di Fuzzwork: possono avere fino a mezz’ora.')}
          {o.prezzi.esche > 0 && ' ' + t('Ignorati {n} ordini-esca con pochissimi pezzi.', { n: o.prezzi.esche })}
        </p>
        {!o.motore && esperienza && esperienza.vendite > 0 && (
          <p className={`piccolo tuoi-affari ${esperienza.netto < 0 ? 'negativo' : 'positivo'}`}>
            📒{' '}
            {esperienza.netto < 0
              ? t('L’hai già trattato: ci hai perso {isk} ISK in {n} vendite (margine reale {pct}).', {
                  isk: formattaBreve(-esperienza.netto),
                  n: esperienza.vendite,
                  pct: percentuale(esperienza.margine),
                })
              : t('L’hai già trattato: +{isk} ISK in {n} vendite (margine reale {pct}).', {
                  isk: formattaBreve(esperienza.netto),
                  n: esperienza.vendite,
                  pct: percentuale(esperienza.margine),
                })}
          </p>
        )}
        <Grafico
          storia={o.storia}
          acquisto={o.prezzoAcquisto}
          vendita={o.prezzoVendita}
          variazione7={o.variazione7}
        />
        {o.segnali.length > 0 && (
          <ul className="segnali">
            {o.segnali.map((s) => (
              <li key={s.testo} className={`segnale ${s.gravita}`}>
                <span aria-hidden="true">{s.gravita === 'pericolo' ? '⛔' : '⚠️'}</span>{' '}
                <span className="visivamente-nascosto">
                  {s.gravita === 'pericolo' ? t('Pericolo:') : t('Attenzione:')}{' '}
                </span>
                {s.testo}
              </li>
            ))}
          </ul>
        )}
        {tasse && (
          <div className="azioni prepara">
            <button
              aria-pressed={modulo === 'acquisto'}
              className={modulo === 'acquisto' ? 'attiva' : ''}
              onClick={() => setModulo(modulo === 'acquisto' ? null : 'acquisto')}
            >
              📝 {t('Prepara l’ordine di acquisto')}
            </button>
            <button
              aria-pressed={modulo === 'vendita'}
              className={modulo === 'vendita' ? 'attiva' : ''}
              onClick={() => setModulo(modulo === 'vendita' ? null : 'vendita')}
            >
              📝 {t('Prepara l’ordine di vendita')}
            </button>
          </div>
        )}
        {tasse && modulo && (
          <ModuloOrdine
            key={modulo}
            lato={modulo}
            typeId={o.typeId}
            nome={o.nome}
            hub={hub}
            prezzo={modulo === 'acquisto' ? o.prezzoAcquisto : o.prezzoVendita}
            quantita={o.pezziAlGiorno}
            tasse={tasse}
            media={o.media30}
            onChiudi={() => setModulo(null)}
            onCopiaPrezzo={modulo === 'acquisto' ? onScelta : undefined}
          />
        )}
        <div className="azioni">
          <button onClick={apri}>{t('Apri nel gioco')}</button>
          <button
            className="primario"
            onClick={() => {
              onScelta()
              copia(o.prezzoAcquisto, true)
            }}
          >
            {t('Copia prezzo acquisto')}
          </button>
          <button onClick={copiaQuantita}>{t('Copia quantità')}</button>
          <button onClick={() => copia(o.prezzoVendita, false)}>{t('Copia prezzo vendita')}</button>
          <button
            aria-pressed={preferito}
            onClick={() => (preferito ? togliPreferito(o.typeId) : aggiungiPreferito(o.typeId))}
          >
            {preferito ? '⭐ ' + t('Nei preferiti') : '☆ ' + t('Aggiungi ai preferiti')}
          </button>
          <button className="nascondi" onClick={onNascondi} title={t('Non mostrarmi più questo oggetto')}>
            {t('Nascondi')}
          </button>
        </div>
        {messaggio && (
          <div className="messaggio" role="status">
            {messaggio}
          </div>
        )}
      </div>
    </li>
  )
}
