import { t } from './lingua'

export interface Voce {
  termine: () => string
  spiegazione: () => string
}

// Parole di EVE e del programma spiegate semplici. In ordine alfabetico (italiano).
export const GLOSSARIO: Voce[] = [
  {
    termine: () => t('Accounting'),
    spiegazione: () => t('Skill che abbassa la tassa di vendita. È la prima da allenare per chi commercia.'),
  },
  {
    termine: () => t('Blueprint (BPO e BPC)'),
    spiegazione: () =>
      t('Il progetto per costruire un oggetto. L’originale (BPO) si usa all’infinito; la copia (BPC) ha un numero limitato di run.'),
  },
  {
    termine: () => t('Broker Relations'),
    spiegazione: () => t('Skill che abbassa la commissione del broker, pagata ogni volta che metti o modifichi un ordine.'),
  },
  {
    termine: () => t('Commissione del broker (broker fee)'),
    spiegazione: () =>
      t('La percentuale che paghi quando metti un ordine sul mercato e ogni volta che ne cambi il prezzo. Scende con Broker Relations e con gli standing.'),
  },
  {
    termine: () => t('Contratto'),
    spiegazione: () =>
      t('Uno scambio diretto fra giocatori, fuori dal mercato. Controlla sempre cosa c’è dentro: è il posto preferito dei truffatori.'),
  },
  {
    termine: () => t('Datacore e decryptor'),
    spiegazione: () =>
      t('Gli ingredienti dell’invenzione. I datacore sono obbligatori; il decryptor è facoltativo e cambia probabilità, run e bonus della copia T2.'),
  },
  {
    termine: () => t('ESI'),
    spiegazione: () =>
      t('Il servizio ufficiale di CCP da cui il programma legge i dati del tuo personaggio, solo con i permessi che hai dato al login.'),
  },
  {
    termine: () => t('Fuzzwork Market'),
    spiegazione: () => t('Sito della community che raccoglie i prezzi di tutti gli oggetti negli hub. Il programma lo usa per i prezzi veloci.'),
  },
  {
    termine: () => t('Guerra dei centesimi'),
    spiegazione: () =>
      t('Quando due giocatori si superano di 0,01 ISK all’infinito. Ogni modifica costa commissione: spesso conviene lasciar perdere.'),
  },
  {
    termine: () => t('Hangar'),
    spiegazione: () => t('Il tuo deposito personale in una stazione o struttura. La merce comprata arriva lì.'),
  },
  {
    termine: () => t('Hub'),
    spiegazione: () =>
      t('Una stazione dove si concentra il commercio: Jita 4-4, Amarr, Dodixie, Rens e Hek. Più gente, più ordini, prezzi più stabili.'),
  },
  {
    termine: () => t('Invenzione'),
    spiegazione: () =>
      t('Trasforma una copia di blueprint T1 in una copia T2, con datacore e una certa probabilità di riuscita. Serve per costruire oggetti T2.'),
  },
  {
    termine: () => t('Linee di produzione'),
    spiegazione: () =>
      t('Quanti lavori di industria puoi avere insieme. Aumentano con Mass Production e Advanced Mass Production (e le skill simili per la ricerca).'),
  },
  {
    termine: () => t('m³ (metri cubi)'),
    spiegazione: () => t('Lo spazio che un oggetto occupa nella stiva. Per il mining e il trasporto conta quanto vale ogni m³.'),
  },
  {
    termine: () => t('Margine'),
    spiegazione: () =>
      t('Quanto guadagni in percentuale fra il prezzo a cui compri e quello a cui rivendi, già tolte tasse e commissioni.'),
  },
  {
    termine: () => t('ME e TE'),
    spiegazione: () =>
      t('Le ricerche di una blueprint. ME (Material Efficiency) fa usare meno materiali, TE (Time Efficiency) fa finire prima il lavoro.'),
  },
  {
    termine: () => t('Minerali'),
    spiegazione: () =>
      t('Tritanium, Pyerite, Mexallon, Isogen, Nocxium, Zydrine, Megacyte e Morphite: quello che ottieni raffinando le rocce, e la base dell’industria.'),
  },
  {
    termine: () => t('Ordine di acquisto (buy order)'),
    spiegazione: () =>
      t('Dici al mercato «compro a questo prezzo» e aspetti che qualcuno ti venda. Gli ISK restano bloccati finché l’ordine è aperto.'),
  },
  {
    termine: () => t('Ordine di vendita (sell order)'),
    spiegazione: () => t('Metti in vendita la tua merce a un prezzo scelto da te e aspetti che qualcuno la compri.'),
  },
  {
    termine: () => t('Raffinazione (reprocessing)'),
    spiegazione: () =>
      t('Trasforma le rocce (o altri oggetti) nei materiali di cui sono fatte. La resa dipende dalla struttura e dalle tue skill.'),
  },
  {
    termine: () => t('Raggio dell’ordine (range)'),
    spiegazione: () =>
      t('Fin dove vale il tuo ordine di acquisto. Per lo station trading scegli «Station», così la merce arriva dove la rivendi.'),
  },
  {
    termine: () => t('Resa di raffinazione'),
    spiegazione: () =>
      t('La parte dei materiali che ottieni davvero raffinando. Parte dalla resa base della struttura e sale con le skill Reprocessing.'),
  },
  {
    termine: () => t('Run'),
    spiegazione: () => t('Una ripetizione di un lavoro di industria: 10 run di una blueprint costruiscono 10 volte il suo prodotto.'),
  },
  {
    termine: () => t('Salti'),
    spiegazione: () =>
      t('Il passaggio da un sistema solare all’altro attraverso un gate. Più salti fai, più tempo ci metti e più rischi.'),
  },
  {
    termine: () => t('Sicurezza del sistema'),
    spiegazione: () =>
      t('Highsec (0,5 e più) è protetto dalla polizia; lowsec e nullsec no. Le rocce più preziose stanno nei sistemi meno sicuri.'),
  },
  {
    termine: () => t('Spread'),
    spiegazione: () =>
      t('La distanza fra il miglior ordine di vendita e il miglior ordine di acquisto. È lo spazio in cui guadagna lo station trader.'),
  },
  {
    termine: () => t('Standing'),
    spiegazione: () =>
      t('Quanto ti stima una corporazione o fazione NPC. Uno standing alto verso chi possiede la stazione abbassa la commissione del broker.'),
  },
  {
    termine: () => t('Station trading'),
    spiegazione: () =>
      t('Comprare con ordini di acquisto e rivendere con ordini di vendita nella stessa stazione, senza spostare la merce.'),
  },
  {
    termine: () => t('Superato (outbid)'),
    spiegazione: () =>
      t('Un altro giocatore ha messo un prezzo migliore del tuo: il prossimo cliente va da lui. La scheda Ordini ti avvisa.'),
  },
  {
    termine: () => t('Tassa di vendita (sales tax)'),
    spiegazione: () => t('La percentuale che perdi su ogni vendita. Scende con la skill Accounting.'),
  },
  {
    termine: () => t('Volume giornaliero'),
    spiegazione: () =>
      t('Quanti pezzi di un oggetto si vendono in media ogni giorno in un hub. Più è alto, più in fretta rivendi.'),
  },
]
