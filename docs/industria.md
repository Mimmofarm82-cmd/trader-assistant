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
5. **Quanto ho guadagnato davvero?** Risultati usa una sola contabilità FIFO per trading, industria e avvisi.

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

- Run interi; i materiali si arrotondano per lavoro, come nel gioco. Un blueprint **originale fa un lavoro alla
  volta**: un lotto si divide su più linee solo se hai più originali uguali (stessi ME e TE). Una copia lavora
  solo per i suoi run.
- Costo del lavoro: valore stimato dei materiali (prezzi di riferimento di CCP) × indice di costo del sistema,
  più la tassa della struttura che scrivi tu per ogni sistema (senza, il valore NPC, PROVVISORIO), più le tasse
  di CCP. Il preventivo è mostrato voce per voce per confrontarlo con la finestra Industry del gioco.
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
- Il piano non controlla che blueprint e materiali siano nella **stessa stazione o struttura**: conta le scorte
  del sistema dove costruisci.
- Il piano T2 conta sulle copie attese: se l'invenzione fallisce più del previsto, il passo dopo resta da avviare
  e va preparato un piano nuovo (il programma non legge ancora quante invenzioni sono riuscite).
- Il piano si calcola nel browser in modo sincrono (al massimo 16 ordini provati): non è un ottimo garantito.
- Il confronto con il gioco riconosce i lavori per attività e tipo di blueprint, non per singolo blueprint.
- I minuti del giocatore, le ore di trasporto, le soglie e gli scenari di stress sono valori **PROVVISORI**
  (`src/config.ts`), non misure.
- Nessun confronto reale con la finestra Industry del client è stato fatto dal programmatore: il preventivo voce
  per voce serve proprio perché il giocatore possa confrontarlo con il gioco.

## Dati e costi

- ESI di CCP (dati del personaggio, lavori, blueprint, magazzino, mercato) e Fuzzwork Market (prezzi aggregati
  per la preselezione), entrambi gratuiti. Nessun servizio nuovo e nessun costo.
- I dati del giocatore restano nel suo browser (localStorage e IndexedDB). Il backup non contiene token.
