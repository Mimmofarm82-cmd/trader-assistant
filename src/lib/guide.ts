import type { Impostazioni } from './impostazioni'
import { t } from './lingua'

export interface Passo {
  id: string
  titolo: () => string
  testo: () => string[]
  vai?: { etichetta: () => string; dove: Partial<Impostazioni> }
}

export type IdGuida = 'trading' | 'trasporto' | 'industria' | 'mining'

export interface DatiGuida {
  id: IdGuida
  icona: string
  nome: () => string
  titolo: () => string
  intro: () => string
  chiave: string // passi fatti, salvati in questo browser
  passi: Passo[]
  errori: (() => string)[]
  finale: () => string
}

const PASSI_TRADING: Passo[] = [
  {
    id: 'stazione',
    titolo: () => t('Scegli la stazione dove fare trading'),
    testo: () => [
      t('Lo station trading si fa tutto in una stazione: compri con ordini di acquisto e rivendi con ordini di vendita, senza muovere la merce.'),
      t('Jita 4-4 è la più grande: più compratori e venditori, ma anche più concorrenza. Amarr, Dodixie, Rens e Hek sono più tranquille.'),
      t('Porta il personaggio in quella stazione: ordini e modifiche li fai stando attraccato lì.'),
    ],
    vai: { etichetta: () => t('Apri «Occasioni in stazione»'), dove: { gruppo: 'commercio', schedaCommercio: 'stazione' } },
  },
  {
    id: 'skill',
    titolo: () => t('Allena le skill che abbassano le tasse'),
    testo: () => [
      t('Ogni ordine paga la commissione del broker, e ogni vendita la tassa di vendita. Su margini piccoli le tasse si mangiano il guadagno.'),
      t('Accounting abbassa la tassa di vendita, Broker Relations la commissione. Trade, Retail e Wholesale ti danno più ordini aperti insieme.'),
    ],
    vai: { etichetta: () => t('Apri il piano skill per il trading'), dove: { gruppo: 'personaggio', schedaPersonaggio: 'piano', attivitaSkill: 'trading' } },
  },
  {
    id: 'occasione',
    titolo: () => t('Scegli la prima occasione'),
    testo: () => [
      t('Nella scheda «Occasioni in stazione» trovi gli oggetti con il margine migliore, già tolte le tue tasse.'),
      t('All’inizio scegli oggetti che si vendono tanto ogni giorno e costano poco: sbagliare costa meno e la merce non resta ferma.'),
      t('Non mettere più di un quarto del capitale su un solo oggetto: «Come dividere il budget» ti fa i conti.'),
    ],
    vai: { etichetta: () => t('Apri «Occasioni in stazione»'), dove: { gruppo: 'commercio', schedaCommercio: 'stazione' } },
  },
  {
    id: 'acquisto',
    titolo: () => t('Metti l’ordine di acquisto nel gioco'),
    testo: () => [
      t('Premi «Apri nel gioco» sull’occasione: si apre la finestra del mercato di quell’oggetto.'),
      t('Fai clic destro, «Place Buy Order», e metti un prezzo di poco sopra il miglior ordine di acquisto. Il programma ti copia il prezzo giusto.'),
      t('Controlla due volte quantità e prezzo prima di confermare: un errore di uno zero costa caro.'),
    ],
  },
  {
    id: 'controllo',
    titolo: () => t('Tieni d’occhio gli ordini'),
    testo: () => [
      t('Altri giocatori metteranno un prezzo migliore del tuo. La scheda Ordini controlla ogni 5 minuti e ti avvisa quando sei superato.'),
      t('Ogni modifica di prezzo costa una piccola commissione e dopo una modifica devi aspettare qualche minuto: non inseguire ogni centesimo.'),
    ],
    vai: { etichetta: () => t('Apri Ordini'), dove: { gruppo: 'ordini', schedaOrdini: 'ordini' } },
  },
  {
    id: 'vendita',
    titolo: () => t('Rivendi con un ordine di vendita'),
    testo: () => [
      t('Quando la merce arriva nel tuo hangar, metti un ordine di vendita di poco sotto il venditore più economico.'),
      t('Anche qui la scheda Ordini ti avvisa se qualcuno vende a meno di te.'),
    ],
    vai: { etichetta: () => t('Apri Ordini'), dove: { gruppo: 'ordini', schedaOrdini: 'ordini' } },
  },
  {
    id: 'risultati',
    titolo: () => t('Guarda quanto hai guadagnato'),
    testo: () => [
      t('In Risultati vedi il guadagno vero di ogni vendita, tasse comprese, e come cresce il tuo patrimonio.'),
      t('Le compravendite si salvano in questo browser: aprilo almeno una volta al mese, perché CCP ne conserva solo le ultime.'),
    ],
    vai: { etichetta: () => t('Apri Profitti'), dove: { gruppo: 'risultati', schedaRisultati: 'profitti' } },
  },
]

const ERRORI_TRADING: (() => string)[] = [
  () => t('Contratti che sembrano un affare troppo bello, o qualcuno che ti chiede ISK promettendo di restituirne il doppio: è una truffa.'),
  () => t('Ordini di acquisto con margini enormi su oggetti che quasi nessuno vende: spesso sono esche per chi compra senza guardare.'),
  () => t('Tutto il capitale su un oggetto: se il prezzo crolla, resti bloccato.'),
  () => t('Comprare oggetti che si vendono pochi pezzi al giorno: la merce resta ferma per settimane.'),
  () => t('La guerra dei centesimi: modificare il prezzo ogni minuto costa commissioni e ti fa perdere il margine.'),
  () => t('Ordini di acquisto con raggio «Region»: per lo station trading usa «Station», così la merce arriva dove la rivendi.'),
]

const PASSI_TRASPORTO: Passo[] = [
  {
    id: 'nave',
    titolo: () => t('Scegli la nave e guarda quanto porta'),
    testo: () => [
      t('Per trasportare serve una nave da carico: all’inizio un industriale della tua razza, più avanti una nave veloce e difficile da colpire.'),
      t('Guarda quanti m³ ha la stiva con i moduli montati: è il numero da scrivere nella ricerca.'),
    ],
  },
  {
    id: 'cerca',
    titolo: () => t('Cerca cosa trasportare'),
    testo: () => [
      t('Scegli l’hub dove compri e quello dove vendi, il budget e la stiva. Ti propongo il carico che rende di più in un viaggio.'),
      t('Guarda il guadagno per salto: un viaggio lungo che rende poco non vale il tempo.'),
    ],
    vai: { etichetta: () => t('Apri «Tra due hub»'), dove: { gruppo: 'commercio', schedaCommercio: 'trasporto' } },
  },
  {
    id: 'compra',
    titolo: () => t('Compra nell’hub di partenza'),
    testo: () => [
      t('Compra gli oggetti del carico consigliato: ti copio quantità e prezzo da incollare nel gioco.'),
      t('Se i prezzi si sono mossi, rifai la ricerca prima di comprare: i conti cambiano.'),
    ],
  },
  {
    id: 'viaggio',
    titolo: () => t('Viaggia con prudenza'),
    testo: () => [
      t('Nell’autopilota scegli la rotta più sicura. Anche in highsec qualcuno può distruggerti la nave se il carico vale tanto.'),
      t('Non mettere tutto il capitale in un solo viaggio: meglio due viaggi tranquilli che uno da perdere.'),
    ],
  },
  {
    id: 'vendi',
    titolo: () => t('Vendi a destinazione'),
    testo: () => [
      t('Vendi subito agli ordini di acquisto, oppure metti un ordine di vendita e aspetta: dipende da cosa avevi scelto nella ricerca.'),
      t('Gli ordini di vendita li segui in «I miei ordini», che ti avvisa se qualcuno vende a meno.'),
    ],
    vai: { etichetta: () => t('Apri Ordini'), dove: { gruppo: 'ordini', schedaOrdini: 'ordini' } },
  },
  {
    id: 'risultati',
    titolo: () => t('Guarda quanto hai guadagnato'),
    testo: () => [t('In Profitti vedi il guadagno di ogni vendita, tasse comprese.')],
    vai: { etichetta: () => t('Apri Profitti'), dove: { gruppo: 'risultati', schedaRisultati: 'profitti' } },
  },
]

const ERRORI_TRASPORTO: (() => string)[] = [
  () => t('Un carico troppo prezioso in una nave fragile: attira chi distrugge navi per rubare il carico.'),
  () => t('Una rotta che passa per lowsec senza accorgersene: controlla sempre la rotta prima di partire.'),
  () => t('Portare tanta merce dove se ne vende poca: resta ferma a destinazione.'),
  () => t('Dimenticare il viaggio di ritorno: se torni vuoto, il guadagno è solo quello dell’andata.'),
]

const PASSI_INDUSTRIA: Passo[] = [
  {
    id: 'skill',
    titolo: () => t('Allena le skill per costruire'),
    testo: () => [
      t('Industry fa finire prima i lavori; Mass Production e Advanced Mass Production ti danno più linee di produzione insieme.'),
      t('Per gli oggetti T2 servono anche le skill di scienza per l’invenzione.'),
    ],
    vai: { etichetta: () => t('Apri il piano skill per l’industria'), dove: { gruppo: 'personaggio', schedaPersonaggio: 'piano', attivitaSkill: 'industria' } },
  },
  {
    id: 'base',
    titolo: () => t('Salva la tua base'),
    testo: () => [
      t('Il costo di un lavoro dipende dal sistema dove costruisci: più gente ci costruisce, più costa.'),
      t('Salva il sistema della tua base, così i conti sono quelli veri.'),
    ],
    vai: { etichetta: () => t('Apri Profilo e skill'), dove: { gruppo: 'personaggio', schedaPersonaggio: 'base' } },
  },
  {
    id: 'scegli',
    titolo: () => t('Trova cosa costruire'),
    testo: () => [
      t('In «Cosa costruire» trovi gli oggetti che rendono di più con le tue blueprint, già tolti materiali, tasse e costo del lavoro.'),
      t('All’inizio scegli oggetti che si vendono tanto ogni giorno: un buon guadagno su un oggetto che non vende resta solo sulla carta.'),
    ],
    vai: { etichetta: () => t('Apri «Cosa costruire»'), dove: { gruppo: 'industria', schedaIndustria: 'classifica' } },
  },
  {
    id: 'materiali',
    titolo: () => t('Compra i materiali'),
    testo: () => [
      t('Il calcolatore di produzione ti dà la lista dei materiali per le run che scegli e quanto spendi.'),
      t('Se hai minerali negli hangar, «Cosa farne» ti dice cosa costruirci.'),
    ],
    vai: { etichetta: () => t('Apri il calcolatore di produzione'), dove: { gruppo: 'industria', schedaIndustria: 'calcolatore' } },
  },
  {
    id: 'avvia',
    titolo: () => t('Avvia il lavoro nel gioco'),
    testo: () => [
      t('Apri la finestra Industry, scegli la blueprint, le run e dove prendere i materiali, poi premi Start.'),
      t('Blueprint e materiali devono stare nella stessa stazione o struttura dove costruisci.'),
    ],
  },
  {
    id: 'lavori',
    titolo: () => t('Segui i lavori e vendi'),
    testo: () => [
      t('In «Lavori in corso» vedi quanto manca: ti avviso quando un lavoro finisce, così rimetti subito al lavoro la linea.'),
      t('Ritira il prodotto nel gioco e vendilo con un ordine di vendita, seguendolo in «I miei ordini».'),
    ],
    vai: { etichetta: () => t('Apri «Lavori in corso»'), dove: { gruppo: 'industria', schedaIndustria: 'lavori' } },
  },
]

const ERRORI_INDUSTRIA: (() => string)[] = [
  () => t('Costruire tanti pezzi di un oggetto che si vende poco: i prezzi scendono e la merce resta ferma.'),
  () => t('Usare blueprint senza ricerca (ME 0): spendi più materiali di chi la ricerca ha fatto.'),
  () => t('Contare i materiali che hai già come se fossero gratis: valgono quanto potresti venderli.'),
  () => t('Dimenticare che l’invenzione può fallire: il costo vero di una copia T2 include anche i tentativi andati male.'),
]

const PASSI_MINING: Passo[] = [
  {
    id: 'nave',
    titolo: () => t('Prendi una nave da mining e le skill giuste'),
    testo: () => [
      t('All’inizio va bene la Venture; più avanti le navi da mining più grandi estraggono molto di più.'),
      t('La skill Mining aumenta quanto estrai; le skill di raffinazione fanno rendere di più le rocce.'),
    ],
    vai: { etichetta: () => t('Apri il piano skill per il mining'), dove: { gruppo: 'personaggio', schedaPersonaggio: 'piano', attivitaSkill: 'mining' } },
  },
  {
    id: 'scegli',
    titolo: () => t('Scegli cosa minare'),
    testo: () => [
      t('In «Cosa minare» scegli dove mini e quanti m³ estrai in un’ora: ti dico quale roccia rende di più adesso.'),
      t('Le rocce più preziose stanno nei sistemi meno sicuri: guadagni di più ma rischi di più.'),
    ],
    vai: { etichetta: () => t('Apri «Cosa minare»'), dove: { gruppo: 'mining', schedaMining: 'minerale' } },
  },
  {
    id: 'trova',
    titolo: () => t('Trova le rocce nel gioco'),
    testo: () => [
      t('Le trovi nelle cinture di asteroidi del sistema o nei siti di mining che compaiono nello scanner.'),
      t('Avvicinati alla roccia, attiva i laser e svuota la stiva in stazione quando è piena.'),
    ],
  },
  {
    id: 'decidi',
    titolo: () => t('Decidi cosa farne'),
    testo: () => [
      t('«Cosa farne» guarda cosa hai negli hangar e ti dice se vendere le rocce grezze, raffinarle o usarle per costruire.'),
      t('Scrivi la resa base e la tassa della struttura dove raffini: i conti cambiano molto da un posto all’altro.'),
    ],
    vai: { etichetta: () => t('Apri «Cosa farne»'), dove: { gruppo: 'mining', schedaMining: 'cosafarne' } },
  },
  {
    id: 'vendi',
    titolo: () => t('Porta e vendi in un hub'),
    testo: () => [
      t('Negli hub ci sono più compratori e prezzi migliori che nei sistemi piccoli.'),
      t('Se non hai fretta, un ordine di vendita rende di più che vendere subito.'),
    ],
  },
  {
    id: 'mining',
    titolo: () => t('Guarda quanto hai minato'),
    testo: () => [t('«Il mio mining» ti mostra quanto hai estratto negli ultimi 30 giorni e quanto vale oggi.')],
    vai: { etichetta: () => t('Apri «Il mio mining»'), dove: { gruppo: 'mining', schedaMining: 'mining' } },
  },
]

const ERRORI_MINING: (() => string)[] = [
  () => t('Minare in lowsec o nullsec senza guardare chi entra nel sistema: le navi da mining sono prede facili.'),
  () => t('Lasciare la nave da sola mentre mini: chi ti attacca non aspetta che torni.'),
  () => t('Vendere tutto al primo ordine di acquisto in un sistema piccolo: spesso paga molto meno di un hub.'),
  () => t('Raffinare in una stazione con resa bassa: a volte conviene vendere le rocce grezze.'),
]

export const GUIDE: DatiGuida[] = [
  {
    id: 'trading',
    icona: '🏪',
    nome: () => t('Station trading'),
    titolo: () => t('Guida per chi inizia'),
    intro: () =>
      t('Lo station trading passo passo: dal primo ordine di acquisto alla prima rivendita. Segna ogni passo quando l’hai fatto; i pulsanti ti portano alla scheda giusta. Comprare e vendere lo fai sempre tu nel gioco.'),
    chiave: 'ta.guida',
    passi: PASSI_TRADING,
    errori: ERRORI_TRADING,
    finale: () => t('Tutti i passi fatti: ora sei uno station trader. Il resto è pratica.'),
  },
  {
    id: 'trasporto',
    icona: '🚚',
    nome: () => t('Trasporto'),
    titolo: () => t('Guida al trasporto tra hub'),
    intro: () =>
      t('Compra dove costa meno e vendi dove si paga di più. Segna ogni passo quando l’hai fatto; i pulsanti ti portano alla scheda giusta.'),
    chiave: 'ta.guida.trasporto',
    passi: PASSI_TRASPORTO,
    errori: ERRORI_TRASPORTO,
    finale: () => t('Tutti i passi fatti: ora sai trasportare con profitto. Prova altre rotte!'),
  },
  {
    id: 'industria',
    icona: '🏭',
    nome: () => t('Industria'),
    titolo: () => t('Guida all’industria'),
    intro: () =>
      t('Dalle skill al primo oggetto costruito e venduto. Segna ogni passo quando l’hai fatto; i pulsanti ti portano alla scheda giusta.'),
    chiave: 'ta.guida.industria',
    passi: PASSI_INDUSTRIA,
    errori: ERRORI_INDUSTRIA,
    finale: () => t('Tutti i passi fatti: ora sai costruire con profitto. Tieni sempre le linee occupate!'),
  },
  {
    id: 'mining',
    icona: '⛏️',
    nome: () => t('Mining'),
    titolo: () => t('Guida al mining'),
    intro: () =>
      t('Da cosa minare a come guadagnarci di più. Segna ogni passo quando l’hai fatto; i pulsanti ti portano alla scheda giusta.'),
    chiave: 'ta.guida.mining',
    passi: PASSI_MINING,
    errori: ERRORI_MINING,
    finale: () => t('Tutti i passi fatti: ora sai minare con la testa. Buona estrazione!'),
  },
]
