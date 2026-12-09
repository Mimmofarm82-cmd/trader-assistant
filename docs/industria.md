# Come funziona l'industria in Trader Assistant

Questa pagina descrive quello che il programma fa davvero oggi (dicembre 2026), con le ipotesi e i limiti.
Il programma **legge** i dati da CCP e prepara i conti: comprare, avviare, consegnare e vendere li fa sempre
il giocatore nel gioco. Niente bot, niente clic simulati.

## Le domande a cui risponde

1. **Cosa conviene produrre con quello che ho?** «Cosa costruire» (Pianifica) prova i prodotti con i tuoi
   blueprint, le tue skill, le scorte dove costruisci e la cassa che indichi.
2. **Quale lotto posso finanziare e avviare?** Per ogni prodotto il lotto si ricalcola per intero (run interi,
   materiali arrotondati per lavoro) e dice cosa lo limita: blueprint, linee nei giorni scelti, cassa,
   materiali in vendita, compratori.
3. **Comprare, usare le mie scorte, ordinare o produrre i componenti?** Il calcolatore mostra le alternative dei
   materiali; le scorte valgono quanto potresti venderle (non sono gratis).
4. **Quando finisce e quando rientrano gli ISK?** Tempi di copia, invenzione e produzione, poi i giorni di
   vendita stimati dalla domanda.
5. **Quanto ho guadagnato davvero?** Risultati → Lotti: la contabilità FIFO dei lotti comprende anche i lavori di
   industria (materiali consumati quando il lavoro parte, prodotti alla consegna, invenzione, vendite dei prodotti)
   con un **utile industriale separato** da quello del trading. Profitti e Inizio restano del solo trading.

## Le pagine

Con **Impostazioni → Menù → Industria** i menù seguono il lavoro (le pagine e gli indirizzi sono gli stessi
dei menù del trading, quindi i preferiti del browser continuano a funzionare):

| Menù | Pagine |
|---|---|
| Oggi | cassa, passi del piano che segui, lavori pronti, cosa blocca la produzione, cose da fare |
| Pianifica | Cosa costruire, Calcolatore produzione, Piano di produzione, Mappa economica |
| Scorte e logistica | Magazzino, Capitale disponibile, Contratti |
| Produzione | Lavori in corso (produzione, copia, ricerca, invenzione, reazioni) |
| Vendite | Ordini, Da rivendere, Piano di liquidazione, Analisi del mercato |
| Mining | Cosa minare, Il mio raccolto, Vendere, raffinare o produrre |
| Risultati | Profitti, Lotti, Statistiche, Previsioni contro realtà, Orari, Traguardi, Piano di crescita |

Anche indirizzi brevi come `#/vendite` o `#/pianifica/piano` aprono la pagina giusta.

## Il lotto (fase 3)

- Run interi; i materiali si arrotondano per lavoro (quantità di base × run × (1 − ME), per eccesso, almeno 1 per run):
  è la regola nota, non confrontata dal programmatore con il client. Un blueprint **originale fa un lavoro alla
  volta**: un lotto si divide su più linee solo se hai più originali uguali (stessi ME e TE). Una copia lavora
  solo per i suoi run.
- Costo del lavoro: valore stimato dei materiali (prezzi di riferimento di CCP) × indice di costo del sistema,
  più la tassa della struttura che scrivi tu per **ogni stazione o struttura** (senza, il valore NPC, PROVVISORIO), più
  le tasse di CCP. Il preventivo è mostrato voce per voce; resta «non confrontato» finché non scrivi il «Total job cost»
  del gioco (vedi sotto, requisito 4).
- Un dato che CCP non pubblica (prezzo di riferimento, indice di costo) rende il calcolo **incompleto**: non vale zero.
- Vendita subito solo per i pezzi che hanno un compratore vero (raggio e quantità minima rispettati), con il residuo.
- Quattro obiettivi uguali per classifica e calcolatore: più utile, rendimento, rientro veloce, poco lavoro.
- Lotto minimo: almeno il 10% netto (`MOTORE_INDUSTRIA` e `INDUSTRIA` in `src/config.ts`, valori PROVVISORI).

## T2 e invenzione (fase 4)

- Tentativi **interi**: quelli che scegli, o quelli attesi arrotondati per eccesso.
- Probabilità di avere tutte le copie che servono (binomiale) e rischio di restare senza, mostrati a parte.
- Cassa per **tutti** i tentativi (si pagano anche quelli falliti), separata dal costo medio attribuito al lotto.
- Prima le copie T1 che hai già, poi le copie da fare. Copia → invenzione → produzione, in fila sui laboratori
  (laboratori = 1 + Laboratory Operation + Advanced Laboratory Operation).
- Tempi di copia dai dati statici di CCP (`src/dati/copie.json`, `node scripts/aggiorna-copie.ts`). Sono i
  **tempi di base**, senza riduzioni di skill e struttura: una stima prudente.

## Il piano di produzione (fase 4)

- Più lotti su **una cassa sola**: saldo meno il fondo per la nave (lo puoi cambiare). Gli incassi futuri non
  pagano i lotti di oggi.
- Le scorte dove costruisci sono **prenotate una volta**: un materiale non serve due lotti.
- Linee di produzione, laboratori e blueprint originali sono occupati nel tempo, anche dai lavori che hai già nel
  gioco; i lavori pronti e non consegnati occupano la linea finché non li consegni (il piano te lo chiede per primo).
  Lavori da 36 o 48 ore entrano in piani di più giorni.
- Un lotto che non ci sta si riduce o resta fuori, con il motivo.
- Il piano prova fino a 16 ordini dei lotti (`provePiano`) e tiene il migliore: è **il migliore tra quelli provati**,
  non per forza il migliore possibile.
- «Segui questo piano» lo salva nel browser (`ta.piano-industria`, uno per personaggio, compreso nel backup).
  La pagina Oggi lo confronta con i lavori letti da CCP (avviati dopo il salvataggio, ogni lavoro conta una volta)
  e dice cosa consegnare, cosa avviare, cosa è in ritardo e cosa vendere.

## Struttura esatta e disponibilità sul posto (verifica del 9/12/2026, requisito 1)

- In «Costruisci a» (Cosa costruire, Calcolatore, Piano di produzione) scegli la **stazione o struttura** dove
  costruisci: le stazioni NPC del sistema e le strutture dei giocatori dove hai oggetti o lavori (CCP non elenca
  le altre). La scelta si salva nelle impostazioni (`strutturaIndustria`).
- La tassa della struttura vale per **quella** stazione o struttura. Un valore scritto prima per tutto il sistema
  viene solo proposto («Sì, usa …»), non applicato da solo.
- Con una struttura scelta le scorte contano **solo lì**. I materiali comprati nell'hub fanno il viaggio vero:
  stessa stazione nessuno; stesso sistema uno spostamento (`oreSpostamento`, mezz'ora, PROVVISORIO); altro sistema
  il trasporto (`oreTrasporto`, PROVVISORIO).
- Originali e copie che stanno in un'altra stazione si portano **prima del loro primo lavoro**: il piano conta il
  tempo del viaggio e dice quali blueprint portare e da dove («Porta Rifter Blueprint (1) da … a …»).
- Senza struttura scelta, senza il permesso di leggere il magazzino o con blueprint di cui non si trova il posto,
  il piano scrive «Materiali e blueprint sul posto: **non verificati**» con il motivo.

## Esiti veri dell'invenzione (requisito 2)

- Il piano seguito legge da CCP i run riusciti di ogni invenzione consegnata (`successful_runs`) e il blueprint T2
  inventato. Un'invenzione di un altro prodotto non conta per il lotto.
- Il piano salvato tiene copie da inventare, run per copia e run da inventare, per poterlo controllare dopo.
- **Invenzione consegnata non vuol dire riuscita**: la produzione si avvia solo se le copie uscite bastano. Se CCP
  non dice l'esito, contano le copie T2 libere lette dai tuoi blueprint. Altrimenti Oggi e il piano scrivono
  «controlla quante copie sono uscite» oppure «ne sono uscite meno: puoi produrre N run».
- La tabella del piano seguito ha la colonna «Copie T2 inventate».

## Consuntivo dei lotti industriali (requisito 3)

- I lavori letti da CCP si salvano nel browser (`ta.lavori-industria`, per personaggio, nella copia di sicurezza),
  con l'ME del blueprint letto mentre il lavoro è in corso. CCP tiene i lavori finiti circa 90 giorni.
- Un lavoro di produzione **toglie i materiali dai lotti FIFO quando parte** e alla consegna crea un lotto
  `P<lavoro>` che costa materiali + tassa del lavoro + invenzione. Le vendite di quel prodotto consumano questi
  lotti come quelli comprati.
- Le invenzioni vanno in un fondo per blueprint T2: ogni run prodotto con quelle copie ne prende la sua parte;
  quello che resta è «invenzione non ancora attribuita».
- Un costo non noto per intero (materiali senza acquisto salvato, ricetta o ME non noti, tassa del lavoro non letta,
  invenzione non nota) **resta non noto**: il lotto mostra la parte nota e il perché, le sue vendite vanno tra i
  ricavi senza costo, l'utile industriale e il capitale in produzione si dichiarano «incompleti».
- Risultati → Lotti mostra utile industriale, capitale in produzione, prodotti non venduti al costo e il filtro
  «Prodotti». Senza lavori di industria i conti del trading restano identici (c'è una prova apposta).

## Acquisti e preventivo verificati (requisito 4)

- Nel piano proposto «**Verifica gli acquisti sugli ordini veri**» legge da CCP gli ordini di vendita della
  stazione dell'hub per ogni oggetto da comprare: pezzi in vendita, **prezzo limite** (il prezzo più alto da
  accettare per avere tutti i pezzi), costo vero contro la stima del piano, pezzi che mancano. La cassa del piano
  si rifà con i costi veri: «basta», «non basta» o «non si trova tutto», con data e ora. Finché non la usi, gli
  acquisti sono «non verificati» e il piano usa i prezzi aggregati di Fuzzwork.
- Il preventivo del lavoro ha il campo «Total job cost» del gioco (scritto all'italiana o all'inglese). Lo stato
  resta «**non confrontato**» finché il giocatore non lo confronta; «corrisponde» solo entro 1 ISK per lavoro
  (l'arrotondamento), altrimenti dice di quanto è diverso e suggerisce di controllare la tassa della struttura.

## Correzioni della verifica del 9/12/2026 (V01–V04)

Le prove della verifica sono in `tests/verificaIndustria.test.mjs` (identiche a quelle consegnate) e altre 10 in
`tests/correzioniIndustria.test.mjs`. Sulla revisione di partenza (`963cce3`) ne passavano 3 su 16 (i due
controlli e la somma diretta per n piccoli); ora passano tutte. Il dettaglio prova per prova, anche dei requisiti
1–4, è in [prove-prima-dopo-industria.md](prove-prima-dopo-industria.md).

| Prova | Prima | Adesso |
|---|---|---|
| V01 | il lotto supponeva che la convenienza crescesse o calasse con i run: un lotto piccolo conveniente spariva se il massimo vendeva peggio | fino a 128 run le prova tutte; oltre, una ricerca limitata e dichiarata (griglia, soglie di compratori, copie, lavori e scorte, affinamento) |
| V02 | un run di copia T1 finanziava due invenzioni, e una copia usata per produrre finanziava anche un'invenzione | le copie sono prenotate una per una da tutto il piano, occupate fino alla fine del loro lavoro, con l'ID nel calendario |
| V03 | una coda binomiale rarissima diventava probabilità 1 per underflow | calcolo stabile con logaritmi e coda più piccola, fino a 100.000 tentativi |
| V04 | «rientro veloce» aveva criteri diversi in lotto e piano, e un piano vuoto poteva vincere | stesso criterio (meno giorni fino all'ultimo incasso), piano vuoto mai migliore, a pari valore vince più utile |

## Difetti dell'audit corretti

Le otto prove di `tests/regressioniIndustria.test.mjs` fallivano sulla revisione di partenza (`0cc651d`) e ora passano:

| Prova | Prima | Adesso |
|---|---|---|
| R01 | un ordine scomparso diventava «venduto» dopo 2 ore anche senza conferma | resta «da verificare» finché storico o transazioni non lo confermano |
| R02 | un acquisto nuovo cambiava il profitto di una vendita già fatta | FIFO cronologico: il costo è quello dei pezzi disponibili alla data della vendita |
| R03 | un pezzo con costo noto «copriva» il costo di più pezzi venduti | i pezzi senza costo noto restano senza costo, e la pagina lo dice |
| R04 | una perdita riattivava il rendimento positivo predefinito | «stima non disponibile»; lo scenario è solo un'ipotesi manuale dichiarata |
| R05 | una copia T2 da 1 run copriva gratis 10 run | le copie coprono solo i loro run; i run mancanti si inventano |
| R06 | un prezzo di riferimento mancante dava costo del lavoro zero | il calcolo è «incompleto» e dice cosa manca |
| R07 | «vendi subito» 10 pezzi con compratori per 1 | vende solo quello che il book compra, e mostra il residuo |
| R08 | un ordine scaduto perdeva le vendite parziali | lo storico rileva le vendite parziali anche dopo la scadenza |

Altre prove (`tests/lotto.test.mjs`, `tests/piano.test.mjs`, `tests/oggi.test.ts`, `tests/industriaDati.test.mjs`,
`tests/navigazione.test.ts`, `tests/backup.test.ts`) controllano lotti interi, copie e originali, scorte prenotate,
cassa del piano, lavori lunghi, tentativi interi, riconciliazione con i lavori del gioco, menù e indirizzi vecchi, backup.

## Limiti che restano

- Tempi di copia e invenzione **senza riduzioni** di skill e struttura (stima prudente).
- Senza struttura scelta il piano conta scorte e blueprint di tutto il sistema e lo dichiara «non verificato».
  Le strutture dei giocatori compaiono solo se ci hai oggetti o lavori.
- Nessun bonus ai materiali o ai tempi delle strutture dei giocatori (rig, Engineering Complex): il programma non li
  conosce, quindi il costo dei materiali può essere più alto di quello vero.
- Il piano T2 si prepara sulle copie attese (con la probabilità scritta); dopo, il piano seguito legge l'esito vero
  e, se le copie non bastano, dice quanti run si possono produrre o di preparare un piano nuovo.
- La verifica degli acquisti è una fotografia degli ordini della stazione dell'hub in quel momento; il piano
  resta calcolato sui prezzi aggregati di Fuzzwork.
- Consuntivo: le tasse dei lavori di copia non entrano; bonus delle strutture e decryptor usato non sono noti
  (il lotto lo segnala come stima); i lavori finiti più di circa 90 giorni prima che il programma li vedesse non ci sono.
- Il piano si calcola nel browser in modo sincrono (al massimo 16 ordini provati): non è un ottimo garantito.
- Il confronto con il gioco riconosce i lavori per attività e tipo di blueprint, non per singolo blueprint.
- I minuti del giocatore, le ore di trasporto e di spostamento, le soglie e gli scenari di stress sono valori **PROVVISORI**
  (`src/config.ts`), non misure.
- Nessun confronto reale con la finestra Industry del client è stato fatto dal programmatore: aliquote, tassa della
  struttura e arrotondamenti **non sono verificati**. Per questo il preventivo resta «non confrontato» finché il
  giocatore non scrive il «Total job cost» del gioco, e il programma non dice mai «come nel gioco» da solo.

## Dati e costi

- ESI di CCP (dati del personaggio, lavori, blueprint, magazzino, mercato) e Fuzzwork Market (prezzi aggregati
  per la preselezione), entrambi gratuiti. Nessun servizio nuovo e nessun costo.
- I dati del giocatore restano nel suo browser (localStorage e IndexedDB). Il backup non contiene token.
