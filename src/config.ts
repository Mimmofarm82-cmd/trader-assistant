// Valori di configurazione. Le tasse sono quelle note a fine 2025
// (wiki EVE University): PROVVISORIE, da ricontrollare se CCP le cambia.

// Il programma è gratis per tutti; chi vuole può sostenerlo con ISK (regole CCP, Developer
// License Agreement 4.4). Personaggio confermato da Domenico il 04/12/2026.
import { t } from './lib/lingua'

export const DONAZIONI = {
  personaggio: 'Don Mimmo Asteroide',
}

export const TASSE = {
  venditaBase: 0.075, // sales tax base
  riduzioneAccounting: 0.11, // -11% della tassa per ogni livello di Accounting
  brokerBase: 0.03, // broker fee base nelle stazioni NPC
  riduzioneBrokerRelations: 0.003, // -0,3 punti per livello di Broker Relations
  riduzioneStandingFazione: 0.0003, // -0,03 punti per ogni punto di standing con la fazione della stazione
  riduzioneStandingCorp: 0.0002, // -0,02 punti per ogni punto di standing con la corporazione della stazione
  brokerMinimo: 0.01, // la commissione nelle stazioni NPC non scende sotto l'1%
}

// Il modulo «come nel gioco» per mettere un ordine. PROVVISORI: durata proposta e commissione minima
// (nel gioco la commissione broker non scende sotto 100 ISK).
export const ORDINE = {
  durataGiorni: 90,
  commissioneMinima: 100,
}

// Nel gioco, dopo aver cambiato il prezzo di un ordine, bisogna aspettare
// 5 minuti prima di poterlo cambiare di nuovo.
export const ATTESA_MODIFICA_MS = 5 * 60_000

export const SKILL = {
  // Fino a che livello un account Alpha può allenare ogni skill (dati di CCP, file di Fuzzwork)
  limitiAlphaUrl: 'https://www.fuzzwork.co.uk/dump/latest/csv/chrCloneGradeSkills.csv',
  accounting: 16622,
  brokerRelations: 3446,
  industry: 3380, // −4% del tempo di produzione per livello
  advancedIndustry: 3388, // −3% del tempo di produzione per livello
  procurement: 16594, // ordini di acquisto a distanza
  marketing: 16598, // ordini di vendita a distanza
  daytrading: 16595, // modifica degli ordini a distanza
  trade: 3443, // +4 ordini per livello
  retail: 3444, // +8
  wholesale: 16596, // +16
  tycoon: 18580, // +32
  advancedBrokerRelations: 16597, // sconto sulla commissione quando cambi prezzo
  massProduction: 3387, // +1 lavoro di produzione per livello
  advancedMassProduction: 24625, // +1
  science: 3402,
  laboratoryOperation: 3406, // +1 lavoro di ricerca per livello
  advancedLaboratoryOperation: 24624, // +1
}

// Dalle descrizioni delle skill: livello 0 = solo in stazione, 1 = stesso sistema,
// 2 = 5 salti, poi raddoppia a ogni livello, 5 = tutta la regione.
export const RAGGIO_PER_LIVELLO = [-1, 0, 5, 10, 20, Infinity]

export const ORDINI_BASE = 5

export interface Hub {
  nome: string
  stazione: number
  nomeStazione: string // da scegliere nella finestra «Select Station» del gioco
  sistema: number
  regione: number
  nomeRegione: string // il mercato del gioco mostra solo la regione in cui sei
  // Proprietario della stazione (dati statici CCP): lo standing con loro abbassa la commissione broker
  corp: { id: number; nome: string }
  fazione: { id: number; nome: string }
}

const CALDARI = { id: 500001, nome: 'Caldari State' }
const MINMATAR = { id: 500002, nome: 'Minmatar Republic' }
const AMARR = { id: 500003, nome: 'Amarr Empire' }
const GALLENTE = { id: 500004, nome: 'Gallente Federation' }

export const HUB: Hub[] = [
  { nome: 'Jita', stazione: 60003760, nomeStazione: 'Jita IV - Moon 4 - Caldari Navy Assembly Plant', sistema: 30000142, regione: 10000002, nomeRegione: 'The Forge', corp: { id: 1000035, nome: 'Caldari Navy' }, fazione: CALDARI },
  { nome: 'Amarr', stazione: 60008494, nomeStazione: 'Amarr VIII (Oris) - Emperor Family Academy', sistema: 30002187, regione: 10000043, nomeRegione: 'Domain', corp: { id: 1000086, nome: 'Emperor Family' }, fazione: AMARR },
  { nome: 'Dodixie', stazione: 60011866, nomeStazione: 'Dodixie IX - Moon 20 - Federation Navy Assembly Plant', sistema: 30002659, regione: 10000032, nomeRegione: 'Sinq Laison', corp: { id: 1000120, nome: 'Federation Navy' }, fazione: GALLENTE },
  { nome: 'Rens', stazione: 60004588, nomeStazione: 'Rens VI - Moon 8 - Brutor Tribe Treasury', sistema: 30002510, regione: 10000030, nomeRegione: 'Heimatar', corp: { id: 1000049, nome: 'Brutor Tribe' }, fazione: MINMATAR },
  { nome: 'Hek', stazione: 60005686, nomeStazione: 'Hek VIII - Moon 12 - Boundless Creation Factory', sistema: 30002053, regione: 10000042, nomeRegione: 'Metropolis', corp: { id: 1000057, nome: 'Boundless Creation' }, fazione: MINMATAR },
]

export const RICERCA = {
  quotaMercato: 0.05, // parte del volume giornaliero che puoi ragionevolmente prenderti
  margineMinimo: 0.04, // sotto il 4% netto non vale la fatica
  margineMassimo: 0.6, // sopra il 60% di solito è un prezzo-trappola o un mercato morto
  ordiniMinimiPerLato: 3, // servono acquirenti e venditori attivi
  volumeMinimoGiornaliero: 20, // pezzi al giorno, media 30 giorni
  storieDaLeggere: 1200, // quanti oggetti, i più attivi in stazione, controllare con lo storico (una volta al giorno: poi in memoria)
  candidatiDaVerificare: 300, // quanti oggetti scambiati spesso controllare con gli ordini veri
  quanti: 10,
  riserva: 40,
  riservaMargine: 15, // in più, i migliori per margine (per l'obiettivo «rendimento»)
  // Con l'obiettivo «rendimento» scarto chi farebbe meno del 25% del profitto atteso migliore
  minimoPerRendimento: 0.25, // ne preparo di più, così se ne nascondi uno sale il successivo

  // Filtri contro gli oggetti da evento, legacy o fuori produzione
  giorniAttiviMinimi: 25, // scambiato in almeno 25 degli ultimi 30 giorni
  storiaMinimaGiorni: 60, // sul mercato da almeno 2 mesi (niente novità da evento)
  // Rami del mercato esclusi (nome di un gruppo in qualsiasi punto del percorso).
  // «Trade Goods» contiene soprattutto merci da evento, missioni e oggetti legacy.
  gruppiEsclusi: ['Special Edition Assets', 'Apparel', 'Ship SKINs', 'Personalization', 'Trade Goods'],
  // Ogni quanto rifare la ricerca da sola. I prezzi di CCP cambiano ogni 5 minuti,
  // il riassunto di Fuzzwork più lentamente: 10 minuti è un buon compromesso.
  aggiornaOgniMinuti: 10,
}

// Motore station trading v2. SOGLIE E QUOTE PROVVISORIE, NON DATI OSSERVATI.
// ESI pubblica volumi regionali: quotaStazione e quotaFlussoAcquisto sono ipotesi
// esplicite da calibrare sui riempimenti del giocatore, non probabilità misurate.
export const LOGICA_TRADING = {
  // Come lo scenario prudente qui sotto (06/12/2026: alzati da 25% e 5%, davano lotti da pochi ISK)
  quotaStazione: 0.5,
  quotaPersonale: 0.2,
  quotaFlussoAcquisto: 0.5,
  giorniAcquistoMassimi: 2,
  giorniVenditaMassimi: 3,
  giorniMinimiPerGiro: 1,
  modificheAcquisto: 1,
  modificheVendita: 2,
  scostamentoPerModifica: 0.005,
  scontoReinserimento: 0, // prudente finché non è disponibile il tasso effettivo del personaggio
  commissioneMinima: ORDINE.commissioneMinima,
  margineMinimo: RICERCA.margineMinimo,
  ribassoStress: 0.05,
  massimoPrezzoSuStorico: 1.15,
  giorniAttiviMinimi: RICERCA.giorniAttiviMinimi,
  massimoRitardoStoricoGiorni: 2,
  massimaEtaPrezziMs: 15 * 60_000,
}

// Scenari dei volumi, TUTTI PROVVISORI: nessuno è osservato. Dicono quale parte degli scambi
// della regione avviene nella stazione dell'hub e quale parte di quei scambi riesci a prendere tu.
// Servono a confrontare; il prudente è il riferimento. Si tareranno con i riempimenti reali.
// 06/12/2026: con 25% di stazione e 5% personale (più il ribasso dello scenario lento) un trader con
// 400 Mln riceveva lotti da 1 pezzo ogni 5 giorni anche su oggetti scambiati a centinaia al giorno.
// L'hub è il mercato principale della sua regione: metà degli scambi è un'ipotesi più vicina al vero;
// chi tiene l'ordine in cima e lo aggiorna prende una parte importante di quelli della stazione.
export type ScenarioTrading = 'prudente' | 'intermedio' | 'ottimistico'
export const SCENARI_TRADING: Record<ScenarioTrading, { quotaStazione: number; quotaPersonale: number }> = {
  prudente: { quotaStazione: 0.5, quotaPersonale: 0.2 },
  intermedio: { quotaStazione: 0.6, quotaPersonale: 0.3 },
  ottimistico: { quotaStazione: 0.7, quotaPersonale: 0.4 },
}
export const SCENARIO_RIFERIMENTO: ScenarioTrading = 'prudente'

// Imparare dai riempimenti: valori PROVVISORI, documentati e verificabili.
// La quota osservata si mescola con l'ipotesi dello scenario: peso = giorni / (giorni + giorniFiducia),
// così pochi giorni di dati spostano poco la stima. Il fattore resta fra minimo e massimo.
export const APPRENDIMENTO = {
  giorniFiducia: 10,
  fattoreMinimo: 0.2,
  fattoreMassimo: 2.5,
  giorniMassimiPerOrdine: 90, // un ordine dura al massimo 90 giorni
  attesaStoricoMs: 2 * 3_600_000, // CCP aggiorna lo storico degli ordini ogni ora
  // Lo storico degli ordini chiusi di CCP arriva a 90 giorni: un ordine più vecchio che manca
  // dallo storico non dimostra niente (resta «non verificabile»)
  giorniStoricoOrdini: 90,
  // Affidabilità: criteri espliciti, non percentuali
  media: { ordini: 3, giorni: 5 },
  alta: { ordini: 5, giorni: 14 },
  massimoOsservazioni: 2000,
}

// Trading secondo il tempo disponibile: valori PROVVISORI.
export const TEMPO_TRADING = {
  minutiPerOggetto: 5, // per mettere o sistemare gli ordini di un oggetto in una sessione
  tolleranza: { bassa: 0.5, media: 1, alta: 2 }, // cambi di prezzo che accetti per ogni accesso
  fattoreMinimo: 0.25,
}

// PROVVISORI. Gli slot vengono riservati per entrambi i lati, anche se il primo
// acquisto può chiudersi prima della vendita: scelta prudente, non obbligo del gioco.
// Radar dei cambiamenti di mercato: valori PROVVISORI. Riferimento robusto (mediana e MAD) dei
// giorni precedenti; un'anomalia non è una prova di truffa o manipolazione.
// «Mappa economica» (Industria). PROVVISORI.
export const MAPPA = {
  ricetteSimulate: 25, // produzioni ricalcolate al massimo quando simuli un cambio di prezzo
  legamiVisibili: 20, // legami mostrati per gruppo prima di «Mostra tutti»
  nodiSchema: 8, // nodi per lato nello schema disegnato
}

export const RADAR = {
  giorniRiferimento: 30, // giorni dello storico regionale usati come riferimento (escluso l'ultimo)
  campioniMinimi: 10, // giorni con scambi necessari, altrimenti «non valutabile»
  soglia: 3.5, // scarto robusto (in MAD scalati) oltre cui il valore è insolito
  variazioneMinima: 0.1, // e almeno il 10% di differenza dalla mediana, per non segnalare inezie
  ritardoMassimoGiorni: 2, // storico più vecchio di così: non valutabile
  fotoMinime: 5, // fotografie del book della stazione necessarie per confrontarle
  fotoMassime: 48, // per oggetto, le più vecchie si scartano
  intervalloFotoMs: 5 * 60_000, // non più spesso della cache di CCP sugli ordini regionali
  raffreddamentoOre: 12, // lo stesso avviso non si ripete prima
  oggettiMassimi: 40, // oggetti controllati a ogni giro
}

export const CAPITALE_TRADING = {
  riserva: 0.2,
  quotaOggetto: 0.25,
  quotaGruppo: 0.5,
  quotaTotale: 0.8,
  slotPerOggetto: 2,
}

// Motore delle occasioni (V2): limiti, bande e quota liquida PROVVISORI stanno in configMotore.ts
// (un file senza dipendenze, così lo usano anche i test del motore); qui li riesporto.
export { MOTORE_OCCASIONI } from './configMotore'
// Piano di crescita: fasi, rendimenti e skill consigliati, PROVVISORI, in configCrescita.ts
export { CRESCITA } from './configCrescita'

// PROVVISORIO: soglia per il confronto marginale delle modifiche agli ordini.
export const MODIFICA_TRADING = {
  margineSicurezza: 1.5,
  // PROVVISORIO: quanto rende al giorno un ISK che torna libero prima (per «modifica oppure aspetta»)
  rendimentoGiornaliero: 0.005,
}

// Statistiche mercato (PROVVISORI): quanti oggetti controllare con lo storico vendite di CCP.
// Prima scelgo i candidati dal riassunto di Fuzzwork (gratis), poi leggo lo storico solo per quelli.
export const STATISTICHE_MERCATO = {
  candidatiPerOrdini: 150, // i più scambiati: più ordini aperti in stazione
  candidatiPerValore: 100, // i più «ricchi»: ordini × prezzo, per trovare navi e moduli costosi
  inClassifica: 25, // quanti oggetti mostrare
  validitaMinuti: 30, // CCP aggiorna lo storico una volta al giorno: rileggerlo spesso non serve
}

// Velocità di compravendita (PROVVISORI, da tarare con l'esperienza).
// La parte di vendite che va agli ordini di acquisto si stima dal prezzo medio del giorno:
// vicino al più basso = quasi tutto venduto ai compratori; vicino al più alto = comprato dai venditori.
export const VELOCITA = {
  quotaMinima: 0.1, // mai meno del 10% per lato: anche nei giorni strani qualcosa passa
  quotaMassima: 0.9,
  oreFermo: 3, // un ordine che non si muove da 3 ore è «fermo»
  storicoValidoMinuti: 60, // CCP aggiorna lo storico una volta al giorno
}

// Prezzi in tempo reale (PROVVISORI): per le occasioni finaliste leggo gli ordini veri da CCP.
export const TEMPO_REALE = {
  // Un ordine con meno pezzi di questa parte del volume giornaliero è un «ordine-esca»:
  // sparisce subito o serve solo a spingere gli altri a cambiare prezzo. Lo ignoro.
  quotaEsca: 0.01,
}

// Automazioni (PROVVISORI): il programma controlla da solo e prepara; il clic nel gioco resta tuo.
export const AUTOMAZIONE = {
  sogliaOccasioni: 5_000_000, // avviso per le occasioni oltre 5 M ISK al giorno di profitto atteso
  iskFermiMinimi: 50_000_000, // sotto i 50 M nel portafoglio non propongo di reinvestire
  riserva: 0.1, // il 10% del portafoglio resta libero per commissioni e modifiche di prezzo
  merceFermaMinima: 10_000_000, // merce ferma nel tuo hub che vale almeno 10 M
  contrattiOgniMinuti: 30,
  magazzinoOgniMinuti: 60,
  rivendereGiorni: 7, // dopo 7 giorni un acquisto da rivendere esce dalla lista
}

// Errori di prezzo (PROVVISORI): un venditore in stazione chiede molto meno del mercato,
// di solito per uno sbaglio di battitura. Chi se ne accorge per primo compra a poco.
export const ERRORI_PREZZO = {
  sconto: 0.3, // almeno il 30% sotto il prezzo giusto: il più basso fra il primo venditore normale e la media dei 7 giorni
  guadagnoMinimo: 1_000_000, // segnalo solo se si guadagna almeno 1 M ISK dopo le tasse, rivendendo davvero
  ogniMinuti: 5, // ogni quanto guardo se Fuzzwork ha dati nuovi (una richiesta piccola); l'hub intero lo riscarico solo allora
  scansioneMassimaMinuti: 60, // e comunque ogni ora
  storiePerGiro: 300, // storici nuovi letti al massimo in un giro (CCP li aggiorna una volta al giorno: poi restano in memoria)
  ricontrolloMinuti: 60, // un sospetto già verificato senza novità in stazione si riverifica comunque dopo un'ora
  tipiValidiOre: 6, // l'elenco degli oggetti in vendita nella regione si rilegge ogni 6 ore
  giorniConScambiMinimi: 3, // la media dei 7 giorni vale solo con scambi in almeno 3 giorni
  variazioneMassima: 3, // e solo se nessun giorno ha un prezzo medio più del triplo di un altro (mercato che salta)
  giorniRivendita: 7, // con un tuo ordine conto solo i pezzi che si vendono in 7 giorni
  quotaRivendita: 0.1, // del volume della regione: metà passa dalla stazione e tu ne prendi un quinto (scenario prudente del trading)
}

// «Impara dai tuoi affari» (PROVVISORI): le tue compravendite salvate spostano la classifica.
export const ESPERIENZA = {
  venditeMinime: 3, // servono almeno 3 vendite per fidarsi del risultato
  perditaFattore: 0.5, // ci hai perso: il profitto atteso si dimezza
  bonus: 0.15, // ci hai guadagnato: +15%
}

// Algoritmo di scelta: pesi PROVVISORI. Ogni fattore va da «minimo» a 1 e moltiplica
// il profitto stimato; il risultato è il «profitto atteso» corretto per il rischio.
export const PUNTEGGIO = {
  concorrentiPerDimezzare: 4, // con 4 cambi di prezzo nell'ultima ora la tua quota si dimezza
  merceSenzaPenalita: 7, // fino a 7 giorni di merce in vendita: nessuna penalità
  merceFattoreMinimo: 0.3,
  merceGiorniPerMinimo: 90,
  calo: 2, // −10% in una settimana → −20% sul punteggio
  caloFattoreMinimo: 0.3,
  bollaOltre: 0.2, // salita oltre il 20% in una settimana: rischio bolla
  bollaFattore: 0.8,
  instabilitaTollerata: 0.08, // oscillazione normale
  instabilitaPeso: 1.5,
  instabilitaFattoreMinimo: 0.4,
  venditaSopraMassimo: 0.3, // vendere sopra il massimo di 30 giorni
  venditaSopraTipico: 0.7,
  acquistoSottoMinimo: 0.6, // comprare sotto il minimo di 30 giorni
  pezziPerFiducia: 25, // sotto i 25 pezzi al giorno la stima è meno affidabile
  fiduciaMinima: 0.6,
}

// Stili di trading. Ogni numero è un «esponente» applicato al fattore di rischio:
// 1 = peso normale, più di 1 = il rischio pesa di più, meno di 1 = pesa di meno.
// Esempio: un fattore 0,7 (−30%) con esponente 2 diventa 0,49 (−51%), con 0,5 diventa 0,84 (−16%).
export type ChiaveFattore =
  | 'concorrenza'
  | 'merce'
  | 'calo'
  | 'bolla'
  | 'instabilita'
  | 'venditaCara'
  | 'acquistoLento'
  | 'stimaIncerta'
  | 'esperienza'

export type NomeProfilo = 'prudente' | 'equilibrato' | 'aggressivo'

export const PROFILI: Record<NomeProfilo, { etichetta: string; descrizione: string; pesi: Record<ChiaveFattore, number> }> = {
  prudente: {
    etichetta: '🛡️ ' + t('Prudente'),
    descrizione: t('Rischio basso, prezzi stabili, vendite veloci.'),
    pesi: { concorrenza: 1.3, merce: 1.5, calo: 1.6, bolla: 1.5, instabilita: 1.8, venditaCara: 1.5, acquistoLento: 1.2, stimaIncerta: 1.5, esperienza: 1.3 },
  },
  equilibrato: {
    etichetta: '⚖️ ' + t('Equilibrato'),
    descrizione: t('Un giusto mezzo tra guadagno e rischio.'),
    pesi: { concorrenza: 1, merce: 1, calo: 1, bolla: 1, instabilita: 1, venditaCara: 1, acquistoLento: 1, stimaIncerta: 1, esperienza: 1 },
  },
  aggressivo: {
    etichetta: '🔥 ' + t('Aggressivo'),
    descrizione: t('Margini alti, accetti instabilità e concorrenza.'),
    pesi: { concorrenza: 0.8, merce: 0.6, calo: 0.6, bolla: 0.4, instabilita: 0.4, venditaCara: 0.6, acquistoLento: 0.6, stimaIncerta: 0.5, esperienza: 0.7 },
  },
}

export type Obiettivo = 'scambi' | 'profitto' | 'rendimento' | 'pocoLavoro' | 'velocita'

export const OBIETTIVI: Record<Obiettivo, { etichetta: string; descrizione: string }> = {
  scambi: {
    etichetta: t('Più scambiati'),
    descrizione: t('Prima gli oggetti che si scambiano più volte al giorno (a fasce: oltre 1.600, da 800 a 1.600, da 400 a 800…), nella stessa fascia chi guadagna di più: i tuoi ordini si riempiono in fretta.'),
  },
  profitto: { etichetta: t('Profitto al giorno'), descrizione: t('Più ISK possibili ogni giorno.') },
  rendimento: {
    etichetta: t('Rendimento sul capitale'),
    descrizione: t('Quanto rende ogni ISK investito: il migliore con un budget piccolo.'),
  },
  pocoLavoro: {
    etichetta: t('Poco lavoro'),
    descrizione: t('Profitto per ogni intervento: premia gli oggetti con pochi cambi di prezzo.'),
  },
  velocita: {
    etichetta: t('Velocità'),
    descrizione: t('Prima gli oggetti che compri e rivendi più in fretta, fra quelli che guadagnano abbastanza.'),
  },
}

// Interventi al giorno stimati: 1 di base + 2 per ogni concorrente che ha cambiato prezzo
// nell'ultima ora (PROVVISORIO, si tarerà con i dati veri).
export const INTERVENTI = { base: 1, perCambioUltimaOra: 2 }

// Allarme trappole: soglie PROVVISORIE, da ritoccare con l'esperienza.
export const TRAPPOLE = {
  // Nello station trading compri sotto la media e vendi sopra: è normale. Il confronto
  // giusto è con i prezzi più alti e più bassi a cui si è davvero scambiato ogni giorno.
  sopraMassimiTipici: 0.15, // vendita oltre il 15% sopra il «massimo tipico» giornaliero
  variazioneSettimana: 0.2, // media degli ultimi 7 giorni ±20% rispetto ai 23 precedenti
  instabilita: 0.2, // oscillazione tipica dei prezzi giornalieri oltre il 20%
  giorniDiMerceAttenzione: 20, // merce già in vendita = più di 20 giorni di vendite
  giorniDiMercePericolo: 60,
  concorrentiMolti: 40, // ordini di vendita in stazione
  cambiUltimaOraAttenzione: 3, // concorrenti che hanno cambiato prezzo nell'ultima ora
  cambiUltimaOraPericolo: 8,
}

// Trasporto tra hub: valori PROVVISORI, da ritoccare con l'esperienza.
export const TRASPORTO = {
  stivaPredefinita: 5_000, // m³: un'industriale T1 senza moduli
  margineMinimo: 0.08, // guadagno netto sul costo, tasse incluse: sotto l'8% non vale il viaggio
  margineMassimo: 1, // oltre il 100% di solito è un prezzo-trappola
  candidatiVolume: 200, // oggetti di cui leggere il volume in m³
  daVerificare: 60, // oggetti di cui leggere gli ordini veri
  quanti: 10,
  // Vendita con un tuo ordine: parte delle vendite giornaliere a destinazione che puoi
  // prenderti, e in quanti giorni al massimo vuoi aver venduto tutto.
  quotaMercato: 0.1,
  giorniPerVendere: 7,
  vociCarico: 6, // quanti oggetti diversi al massimo nel carico consigliato
  profittoMinimo: 300_000, // un oggetto che rende meno di così in un viaggio non vale la fatica
  // Carico che vale più di così: rischio di essere attaccati (gank) anche in alta sicurezza.
  valoreAttenzione: 500_000_000,
  // Ordine d'acquisto oltre il 30% sopra i prezzi più alti del mese: forse una truffa.
  acquistoSospetto: 0.3,
  // Tempo del viaggio (PROVVISORI): dipendono da nave, skill e da quanto sei pratico
  minutiPerSalto: 1,
  minutiCaricoScarico: 10, // comprare, caricare, scaricare e mettere in vendita
}

// Industria (produzione T1): valori PROVVISORI, da ricontrollare se CCP cambia le regole.
export const INDUSTRIA = {
  tassaStruttura: 0.0025, // tassa della stazione NPC sul lavoro di produzione
  tassaScc: 0.04, // supplemento SCC, uguale ovunque
  tassaAlpha: 0.0025, // in più per gli account Alpha, sulla produzione
  riduzioneIndustry: 0.04, // −4% del tempo per livello di Industry
  riduzioneAdvancedIndustry: 0.03,
  mePredefinito: 10, // blueprint ricercato al massimo; 0 se non l'hai ricercato
  tePredefinito: 20,
  meInventato: 2, // la copia T2 che ottieni con l'invenzione, prima del decryptor
  teInventato: 4,
  // Tasse di invenzione e di copia: calcolate sul 2% del valore stimato del prodotto.
  quotaValoreInvenzione: 0.02,
  margineMinimo: 0.1, // sotto il 10% netto non vale la fatica
  margineMassimo: 2, // oltre il 200% di solito è un prezzo-trappola
  daVerificare: 80, // prodotti di cui leggere lo storico delle vendite
  quanti: 10,
  quotaMercato: 0.1, // parte delle vendite giornaliere che puoi prenderti
  vendutiMinimi: 2, // pezzi venduti al giorno, almeno
  // PROVVISORIO: nei consigli del magazzino scarto i prodotti il cui prezzo di vendita è oltre
  // 1,5 volte la media di 7 giorni (un venditore fuori mercato, non un guadagno vero)
  prezzoMassimoSuMedia: 1.5,
}

// Motore dei lotti di produzione (Industria). PROVVISORI: i minuti del giocatore, le ore di trasporto e
// gli scenari di stress sono valori di partenza, non misure. Il conto mostra sempre su cosa si basa.
export const MOTORE_INDUSTRIA = {
  orizzonti: [1, 3, 7, 14], // giorni tra cui scegliere
  orizzontePredefinito: 3,
  runMassimi: 100_000, // fin dove cerca il lotto più grande
  esplorazioneCompleta: 128, // fino a questi run il lotto prova tutte le quantità; oltre, una scelta dichiarata (quantitaDaProvare)
  oreTrasporto: 1, // per tratta, se costruisci fuori dal sistema dell'hub (andata materiali, ritorno prodotti)
  oreSpostamento: 0.5, // per tratta, tra due stazioni o strutture dello stesso sistema (materiali o blueprint da portare)
  minutiAcquisto: 5, // comprare i materiali con Multibuy
  minutiPerLavoro: 2, // avviare e consegnare un lavoro
  minutiTrasporto: 15, // per tratta
  minutiVenditaSubito: 3,
  minutiOrdine: 5, // mettere l'ordine di vendita
  minutiAggiornamentoGiorno: 3, // ritoccare il prezzo, per ogni giorno di vendita
  stressPrezzoProdotto: 0.1, // il prodotto vale il 10% in meno
  stressMateriali: 0.1, // i materiali costano il 10% in più
  convieneProdurre: 0.05, // un componente si produce se costa almeno il 5% meno che comprarlo
  profonditaComponenti: 3, // livelli di componenti da esplorare
  provePiano: 16, // piano condiviso: quanti ordini dei lotti provare (il migliore tra questi, non per forza il migliore possibile)
}

// Raffinazione del minerale (scheda Industria → Minerale). La resa base delle stazioni NPC
// è 50%; la tassa dipende dagli standing con la corporazione della stazione: PROVVISORIA,
// il giocatore la cambia con quella che vede nella finestra di raffinazione del gioco.
export const RAFFINAZIONE = {
  resaBaseStazione: 0.5,
  bonusReprocessing: 0.03, // +3% per livello
  bonusEfficiency: 0.02, // Reprocessing Efficiency: +2% per livello
  bonusSkillRoccia: 0.02, // la skill di quella roccia (es. Simple Ore Processing): +2% per livello
  tassaPredefinita: 0, // in frazione
  reprocessing: 3385,
  reprocessingEfficiency: 3389,
}

// «Cosa minare». PROVVISORI: m³ all'ora sono un valore di partenza (ogni nave e ogni pilota
// estrae in modo diverso, il giocatore lo cambia); le zone sono indicative e seguono il
// gruppo della roccia: le varietà più ricche si trovano di solito dove la sicurezza è più bassa.
export const MINING = {
  m3OraPredefiniti: 20_000,
  zone: {
    alta: ['Veldspar', 'Scordite', 'Pyroxeres', 'Plagioclase', 'Omber', 'Kernite'],
    bassa: ['Jaspet', 'Hemorphite', 'Hedbergite'],
    nulla: [
      'Dark Ochre', 'Gneiss', 'Crokite', 'Bistot', 'Arkonor', 'Spodumain', 'Mercoxit',
      'Mordunium', 'Ytirium', 'Griemeer', 'Kylixium', 'Nocxite', 'Ueganite', 'Hezorime', 'Eifyrium', 'Ducinium',
    ],
    pochven: ['Bezdnacine', 'Rakovene', 'Talassonite'],
  } as Record<string, string[]>,
}

// Omega pagato con il PLEX (negozio del gioco): PLEX per ogni pacchetto. PROVVISORI, da
// ricontrollare nel negozio del gioco se CCP cambia i prezzi.
export const OMEGA = {
  plex: 44992,
  regionePlex: 19000001, // il mercato del PLEX è unico per tutto il gioco
  pacchetti: [
    { mesi: 1, plex: 500 },
    { mesi: 3, plex: 1200 },
    { mesi: 6, plex: 2100 },
    { mesi: 12, plex: 3600 },
  ],
}

// Storico del portafoglio. Il registro (journal) di CCP va indietro di 30 giorni (lo dice la specifica
// ESI); per le transazioni la specifica non lo dice: uso gli stessi 30 giorni, PROVVISORIO, da verificare.
// Una lettura completa copre questi giorni fino ad adesso; prima di allora i dati possono mancare.
export const STORICO = {
  giorniConservatiDaCcp: 30,
}
