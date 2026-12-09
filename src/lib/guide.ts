import type { Impostazioni } from './impostazioni'
import { t } from './lingua'

export interface Passo {
  id: string
  parte?: () => string // titolo della parte della guida che comincia con questo passo
  titolo: () => string
  testo: () => string[]
  nelGioco?: () => string[] // i clic da fare nel gioco, in ordine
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
    vai: { etichetta: () => t('Apri «Occasioni in stazione»'), dove: { gruppo: 'trading', schedaTrading: 'stazione' } },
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
    vai: { etichetta: () => t('Apri «Occasioni in stazione»'), dove: { gruppo: 'trading', schedaTrading: 'stazione' } },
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
    vai: { etichetta: () => t('Apri «Tra due hub»'), dove: { gruppo: 'trading', schedaTrading: 'trasporto' } },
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

const PARTE_T1 = () => t('Parte 1 · Il primo oggetto T1')
const PARTE_T2 = () => t('Parte 2 · Ricerca e oggetti T2')
const PARTE_AVANZATA = () => t('Parte 3 · Reazioni e strutture')

const PASSI_INDUSTRIA: Passo[] = [
  {
    id: 'come-funziona',
    parte: PARTE_T1,
    titolo: () => t('Come funziona l’industria'),
    testo: () => [
      t('Per costruire un oggetto ti servono tre cose: la sua blueprint (il progetto), i materiali che la blueprint chiede e un posto dove avviare il lavoro (una stazione o una struttura con il servizio di produzione).'),
      t('Una blueprint originale (BPO) si usa all’infinito e si può migliorare con la ricerca. Una copia (BPC) ha un numero limitato di run (quante volte puoi costruire) e non si può migliorare.'),
      t('Ogni run produce un lotto dell’oggetto: per esempio una nave, oppure 100 munizioni. Quando il lavoro finisce ritiri il prodotto e lo vendi.'),
      t('Il guadagno è: prezzo di vendita − materiali − costo del lavoro − tasse di vendita. Il programma fa questo conto per te.'),
    ],
  },
  {
    id: 'skill',
    titolo: () => t('Allena le skill per costruire'),
    testo: () => [
      t('Industry (−4% del tempo di produzione per livello) e Advanced Industry (−3% di tempo per livello) fanno finire prima i lavori.'),
      t('Mass Production e Advanced Mass Production danno una linea di produzione in più per livello: più linee = più lavori insieme = più guadagno.'),
      t('Molte blueprint chiedono anche skill precise (per esempio una skill di scienza): la finestra Industry te lo dice in rosso.'),
    ],
    vai: { etichetta: () => t('Apri il piano skill per l’industria'), dove: { gruppo: 'personaggio', schedaPersonaggio: 'piano', attivitaSkill: 'industria' } },
  },
  {
    id: 'base',
    titolo: () => t('Scegli dove costruire'),
    testo: () => [
      t('Il costo del lavoro dipende dal sistema: ogni sistema ha un «indice di costo» che sale quando tanta gente ci costruisce. Un sistema tranquillo vicino a un hub costa meno.'),
      t('Le stazioni NPC vanno bene per iniziare. Le strutture dei giocatori (Raitaru, Azbel) costano meno e fanno risparmiare materiali, ma il proprietario può chiedere una tassa: la vedi nella finestra Industry.'),
      t('Salva nel programma il sistema dove costruisci, così i conti usano il costo vero.'),
    ],
    nelGioco: () => [
      t('Apri la finestra Industry (menu a sinistra → Industry, oppure Alt+S).'),
      t('Vai nella scheda «Facilities»: per ogni posto vicino vedi indice di costo e tassa.'),
      t('Scegli un posto con indice basso e vicino a dove vendi.'),
    ],
    vai: { etichetta: () => t('Apri Profilo e skill'), dove: { gruppo: 'personaggio', schedaPersonaggio: 'profilo' } },
  },
  {
    id: 'scegli',
    titolo: () => t('Trova cosa costruire'),
    testo: () => [
      t('In «Cosa costruire» trovi gli oggetti che rendono di più, già tolti materiali, tasse e costo del lavoro, con il lotto che puoi fare davvero: quanti run, la cassa che serve e cosa lo limita (blueprint, linee, cassa, materiali o compratori). Con «solo le blueprint che ho» vedi solo quelli che puoi già fare.'),
      t('All’inizio scegli oggetti che si vendono tanto ogni giorno e con una blueprint economica: munizioni, droni, moduli T1 comuni. Controlla le vendite in «Analisi del mercato».'),
      t('Un guadagno alto su un oggetto che si vende poco resta solo sulla carta.'),
    ],
    vai: { etichetta: () => t('Apri «Cosa costruire»'), dove: { gruppo: 'industria', schedaIndustria: 'classifica' } },
  },
  {
    id: 'blueprint',
    titolo: () => t('Compra la blueprint'),
    testo: () => [
      t('Le blueprint originali T1 si comprano al mercato, nella sezione «Blueprints & Reactions». Il prezzo è fisso (le vende CCP) e di solito basso.'),
      t('Le copie (BPC) si trovano nei contratti: costano meno, ma finite le run sono finite. Utili per provare un oggetto prima di comprare l’originale.'),
      t('Porta la blueprint nella stazione o struttura dove costruirai.'),
    ],
    nelGioco: () => [
      t('Apri il mercato, cerca il nome dell’oggetto seguito da «Blueprint» (es. «Hobgoblin I Blueprint»).'),
      t('Comprala con «Buy»: finisce nell’hangar della stazione dove l’hai comprata.'),
    ],
  },
  {
    id: 'materiali',
    titolo: () => t('Compra i materiali'),
    testo: () => [
      t('Il calcolatore di produzione ti dà la lista dei materiali per le run che scegli, quanto spendi e quanto guadagni.'),
      t('Se hai minerali negli hangar, «Cosa farne» (nel menu Mining) ti dice cosa costruirci: valgono quanto potresti venderli, non sono gratis.'),
      t('I materiali devono stare nella stessa stazione o struttura della blueprint.'),
    ],
    nelGioco: () => [
      t('Nella finestra del mercato usa «Multibuy»: incolla la lista dei materiali e compri tutto in una volta.'),
      t('Controlla il prezzo totale prima di confermare: se un materiale costa troppo, compralo con un ordine di acquisto e aspetta.'),
    ],
    vai: { etichetta: () => t('Apri il calcolatore di produzione'), dove: { gruppo: 'industria', schedaIndustria: 'calcolatore' } },
  },
  {
    id: 'avvia',
    titolo: () => t('Avvia il lavoro nel gioco'),
    testo: () => [
      t('Il costo del lavoro lo paghi subito, all’avvio. Il tempo dipende dalla blueprint, dalle tue skill e dal posto.'),
      t('Se la finestra segna qualcosa in rosso, manca un materiale, una skill o una linea libera.'),
    ],
    nelGioco: () => [
      t('Apri l’hangar, fai clic destro sulla blueprint e scegli «Use Blueprint» (oppure trascinala nella finestra Industry).'),
      t('In alto scegli l’attività «Manufacturing».'),
      t('Scrivi quante run vuoi fare e controlla che i materiali siano verdi.'),
      t('Controlla «Input» e «Output» (da dove prende i materiali e dove mette il prodotto) e il costo del lavoro.'),
      t('Premi «Start».'),
    ],
  },
  {
    id: 'lavori',
    titolo: () => t('Segui i lavori e ritira il prodotto'),
    testo: () => [
      t('In «Lavori in corso» vedi quanto manca: ti avviso quando un lavoro finisce, così rimetti subito al lavoro la linea.'),
      t('Una linea ferma è guadagno perso: prima di andare a dormire avvia lavori lunghi.'),
    ],
    nelGioco: () => [
      t('Nella finestra Industry, scheda «Jobs», premi «Deliver» sui lavori finiti (o «Deliver all»).'),
      t('Il prodotto compare nell’hangar indicato come Output.'),
    ],
    vai: { etichetta: () => t('Apri «Lavori in corso»'), dove: { gruppo: 'industria', schedaIndustria: 'lavori' } },
  },
  {
    id: 'vendi',
    titolo: () => t('Vendi quello che hai costruito'),
    testo: () => [
      t('Vendi con un ordine di vendita appena sotto il più economico e seguilo in «I miei ordini»: ti avviso se qualcuno ti supera.'),
      t('Se costruisci lontano da un hub, spesso conviene portare tutto a Jita o Dodixie: in «Trasporto» vedi se vale il viaggio.'),
    ],
    vai: { etichetta: () => t('Apri «I miei ordini»'), dove: { gruppo: 'ordini', schedaOrdini: 'ordini' } },
  },
  {
    id: 'piano',
    titolo: () => t('Metti in fila più lotti con il piano di produzione'),
    testo: () => [
      t('Quando costruisci più cose insieme, il «Piano di produzione» le mette in fila sulle stesse risorse: una cassa sola (i soldi delle vendite future non pagano i lotti di oggi), le scorte dove costruisci usate una volta sola, i tuoi blueprint e le linee e i laboratori liberi nel tempo.'),
      t('Ogni lotto ha cassa, utile e date; quelli rimasti fuori dicono perché. Il piano è il migliore tra quelli provati, non per forza il migliore possibile.'),
      t('Con «Segui questo piano» lo salvi nel browser: la pagina «Oggi» dei menù dell’industria ti dice ogni giorno cosa consegnare, cosa avviare e cosa vendere, confrontando il piano con i lavori letti da CCP.'),
    ],
    vai: { etichetta: () => t('Apri il piano di produzione'), dove: { gruppo: 'industria', schedaIndustria: 'piano' } },
  },
  {
    id: 'ricerca-me',
    parte: PARTE_T2,
    titolo: () => t('Migliora la blueprint con la ricerca (ME e TE)'),
    testo: () => [
      t('ME (Material Efficiency) riduce i materiali: ogni livello −1%, fino a ME 10 (−10%). È la ricerca che fa guadagnare di più: falla per prima.'),
      t('TE (Time Efficiency) riduce il tempo di produzione, fino a TE 20 (−20%).'),
      t('Si fa solo sulle blueprint originali (BPO), in un laboratorio. I primi livelli sono veloci, gli ultimi durano giorni.'),
      t('Skill utili: Metallurgy (ricerca ME più veloce), Research (ricerca TE più veloce), Laboratory Operation (più lavori di ricerca insieme).'),
    ],
    nelGioco: () => [
      t('Apri la blueprint nella finestra Industry come per costruire.'),
      t('Scegli l’attività «Research Material Efficiency» (o «Research Time Efficiency»).'),
      t('Scegli fino a che livello arrivare e premi «Start».'),
    ],
    vai: { etichetta: () => t('Apri il piano skill per la ricerca'), dove: { gruppo: 'personaggio', schedaPersonaggio: 'piano', attivitaSkill: 'ricerca' } },
  },
  {
    id: 'invenzione',
    titolo: () => t('Inventa le blueprint T2'),
    testo: () => [
      t('Gli oggetti T2 non hanno blueprint originali in vendita: si inventano. Parti da una copia (BPC) della blueprint T1 e la trasformi in una copia T2 con poche run.'),
      t('Servono due tipi di datacore (si comprano al mercato) e le skill che la blueprint chiede: due skill di scienza e la skill di cifratura della razza (Encryption Methods).'),
      t('L’invenzione può fallire: riesce più o meno una volta su tre, di più con le skill alte. Un decryptor (facoltativo) cambia probabilità, run e ME/TE della copia ottenuta.'),
      t('Nel calcolatore scegli quanti tentativi fare (senza scelta uso quelli attesi, arrotondati per eccesso): vedi la probabilità di avere le copie che servono, il rischio di restare senza e la cassa per tutti i tentativi, che si pagano anche quando falliscono. Il costo per pezzo usa la media.'),
      t('Copia e invenzione occupano i laboratori (una linea di ricerca per lavoro): la produzione T2 parte solo quando le copie inventate sono consegnate.'),
    ],
    nelGioco: () => [
      t('Fai prima una copia della blueprint T1: attività «Copying».'),
      t('Apri la copia nella finestra Industry e scegli l’attività «Invention».'),
      t('Scegli il prodotto T2, controlla datacore e probabilità di riuscita, poi «Start».'),
    ],
    vai: { etichetta: () => t('Apri il calcolatore di produzione'), dove: { gruppo: 'industria', schedaIndustria: 'calcolatore' } },
  },
  {
    id: 'costruisci-t2',
    titolo: () => t('Costruisci gli oggetti T2'),
    testo: () => [
      t('Una blueprint T2 chiede, oltre ai minerali, componenti avanzati e materiali speciali. All’inizio comprali al mercato.'),
      t('Molti di questi componenti si fanno con i materiali delle lune, trasformati con le reazioni (parte 3).'),
      t('I T2 costano di più ma si vendono meglio: controlla sempre quanti se ne vendono al giorno prima di costruirne tanti.'),
    ],
    vai: { etichetta: () => t('Apri «Analisi del mercato»'), dove: { gruppo: 'trading', schedaTrading: 'mercato' } },
  },
  {
    id: 'reazioni',
    parte: PARTE_AVANZATA,
    titolo: () => t('Fai le reazioni'),
    testo: () => [
      t('Le reazioni trasformano materiali delle lune e gas in materiali avanzati, che servono per i componenti T2 e T3.'),
      t('Si fanno solo nelle raffinerie dei giocatori (Athanor, Tatara) con il servizio di reazione, e solo in lowsec, nullsec o wormhole: in highsec non si può.'),
      t('Al posto della blueprint usi una «formula» (Reaction Formula), che si compra al mercato. Servono la skill Reactions e, per più lavori insieme, Mass Reactions.'),
      t('Se non vuoi andare in lowsec, compra al mercato i materiali già lavorati: guadagni un po’ meno ma rischi niente.'),
    ],
    nelGioco: () => [
      t('Porta formula e materiali nella raffineria.'),
      t('Apri la formula nella finestra Industry e scegli l’attività «Reactions».'),
      t('Scegli le run e premi «Start», come per la produzione.'),
    ],
    vai: { etichetta: () => t('Apri il piano skill per le reazioni'), dove: { gruppo: 'personaggio', schedaPersonaggio: 'piano', attivitaSkill: 'risorse' } },
  },
  {
    id: 'strutture',
    titolo: () => t('Costruisci nelle strutture dei giocatori'),
    testo: () => [
      t('Gli Engineering Complex sono le strutture per l’industria: Raitaru (media), Azbel (grande), Sotiyo (enorme). Più sono grandi, più tolgono tempo e costo del lavoro; tutte tolgono anche un po’ di materiali.'),
      t('I rig montati sulla struttura tolgono altri materiali e tempo per certi tipi di oggetti (navi, moduli, munizioni…). Valgono di più in lowsec e nullsec che in highsec.'),
      t('Non serve averne una: molte corporazioni aprono la loro struttura a tutti, con una tassa. Confronta i posti nella scheda «Facilities» della finestra Industry.'),
      t('Possedere una struttura costa: carburante (fuel block) ogni mese e il rischio che venga attaccata. Conviene solo quando costruisci tanto.'),
    ],
    nelGioco: () => [
      t('Nella finestra Industry, scheda «Facilities», filtra per attività e guarda bonus, indice di costo e tassa di ogni struttura vicina.'),
      t('Porta blueprint e materiali nella struttura scelta e avvia i lavori da lì.'),
    ],
  },
]

const ERRORI_INDUSTRIA: (() => string)[] = [
  () => t('Costruire tanti pezzi di un oggetto che si vende poco: i prezzi scendono e la merce resta ferma.'),
  () => t('Usare blueprint senza ricerca (ME 0): spendi più materiali di chi la ricerca ha fatto.'),
  () => t('Contare i materiali che hai già come se fossero gratis: valgono quanto potresti venderli.'),
  () => t('Dimenticare che l’invenzione può fallire: il costo vero di una copia T2 include anche i tentativi andati male.'),
  () => t('Lasciare le linee di produzione ferme: ogni ora senza lavori è guadagno perso.'),
  () => t('Costruire in un sistema affollato senza guardare l’indice di costo: il lavoro costa molto di più.'),
  () => t('Tenere blueprint e materiali in stazioni diverse: il lavoro non parte.'),
  () => t('Contare i soldi delle vendite future per pagare i lotti di oggi: finché non vendi non li hai.'),
  () => t('Fare solo i tentativi d’invenzione «medi»: c’è sempre una probabilità di restare senza copie, e il resto del piano aspetta.'),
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
      t('Tutto quello che serve per costruire: il primo oggetto T1, la ricerca delle blueprint e l’invenzione dei T2, le reazioni e le strutture dei giocatori. Segna ogni passo quando l’hai fatto; i pulsanti ti portano alla scheda giusta.'),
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
