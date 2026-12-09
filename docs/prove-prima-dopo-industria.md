# Prove prima e dopo: verifica dell'industria del 9/12/2026

Questa pagina riporta l'esito vero delle prove automatiche sulla revisione di partenza della verifica (`963cce3`)
e sulla versione corretta di questo ramo. Le prove si rilanciano con:

```
node --test tests/verificaIndustria.test.mjs tests/correzioniIndustria.test.mjs tests/requisitiIndustria.test.mjs tests/regressioniIndustria.test.mjs
```

Come si è ottenuto il «prima»: la revisione `963cce3` è stata estratta in una cartella a parte con gli stessi
`node_modules`, e lì sono state copiate le prove nuove. Per i requisiti 1–4 alcuni file non esistevano ancora:
in quella copia un file mancante fa fallire solo le prove che lo usano (con il motivo «manca il file …»), invece
di fermare tutto. Le prove della verifica (`verificaIndustria.test.mjs`) sono identiche a quelle consegnate.

## Difetti V01–V04 (verifica e prove in più)

| Prova | Prima (`963cce3`) | Dopo |
|---|---|---|
| V03: per n piccoli le due code coincidono con la somma diretta | ✔ passa | ✔ passa |
| V03: code rarissime e quasi certe restano tali, fino a 100.000 tentativi (prima: falliva) | ✖ P(X ≥ 1000 / 2000, 0,4) 1 invece di 9.897223276899892e-20 (atteso true, era false) | ✔ passa |
| V03: probabilità vicine a zero e a uno (prima: falliva) | ✖ un successo con p minuscola 9.999778782798785e-12 invece di 1e-11 (atteso true, era false) | ✔ passa |
| V01: anche oltre 128 run (ricerca limitata) il lotto che rende non sparisce (prima: falliva) | ✖ la ricerca non era dichiarata: «completa» era undefined, atteso false | ✔ passa |
| V01: fino a 128 run si provano tutte le quantità | ✖ «completa» era undefined, atteso true: non provava tutte le quantità | ✔ passa |
| V02: una copia T1 usata per produrre non finanzia anche un’invenzione (prima: falliva) | ✖ atteso 1, era 2 | ✔ passa |
| V02: una copia resta occupata finché il suo lavoro finisce; il piano scrive quale copia usa (prima: falliva) | ✖ il calendario non diceva quale copia usa: atteso [777], era undefined | ✔ passa |
| V02: le copie di partenza si leggono una per una dai blueprint | ✖ piano.copieDai is not a function | ✔ passa |
| V04: il piano vuoto non vince mai, nemmeno con punteggi negativi (prima: falliva) | ✖ atteso -Infinity, era 0 | ✔ passa |
| V04: a pari rientro vince il piano con più utile | ✖ atteso 750, era 500 | ✔ passa |
| CONTROLLO A: la probabilita del piccolo esempio resta 0,92224 | ✔ passa | ✔ passa |
| CONTROLLO B: con due run T1 reali i due prodotti possono essere pianificati | ✔ passa | ✔ passa |
| V01: un lotto piccolo conveniente non sparisce se il massimo vende a prezzi peggiori | ✖ La ricerca deve conservare un lotto conveniente, anche quando il massimo perde (atteso true, era false) | ✔ passa |
| V02: un solo run di copia T1 non finanzia due invenzioni su prodotti diversi | ✖ Il piano prenota 2 run della stessa copia T1, ma ne possiede uno solo (atteso true, era false) | ✔ passa |
| V03: una coda binomiale rarissima non diventa probabilita uno per underflow | ✖ Probabilita restituita 1; deve essere estremamente vicina a zero, mai il 100% (atteso true, era false) | ✔ passa |
| V04: rientro veloce mantiene lo stesso criterio nel lotto e nel piano | ✖ Con lo stesso obiettivo anche il piano deve preferire il rientro piu breve (atteso true, era false) | ✔ passa |

Prima: **3 su 16**. Dopo: **16 su 16**.

## Requisiti 1–4

La sola prova che passava già è quella che controlla che senza lavori di industria la contabilità del trading resti identica: serve a dimostrare che il consuntivo nuovo non cambia i conti di chi non fa industria.

| Prova | Prima (`963cce3`) | Dopo |
|---|---|---|
| Struttura: un blueprint è sul posto solo nella struttura scelta | ✖ manca il file /src/lib/strutturaIndustria.ts | ✔ passa |
| Struttura: la stazione o struttura di un blueprint viene dagli asset, anche dentro un contenitore | ✖ manca il file /src/lib/strutturaIndustria.ts | ✔ passa |
| Struttura: il viaggio dei materiali dall’hub dipende dalla stazione esatta | ✖ lotto.viaggioDaHub is not a function | ✔ passa |
| Struttura: un originale altrove si porta prima del primo lavoro, una volta sola | ✖ il lavoro aspetta lo spostamento (atteso true, era false) | ✔ passa |
| Struttura: una copia altrove si porta e il suo lavoro aspetta il viaggio | ✖ piano.copieDai is not a function | ✔ passa |
| Struttura: la scelta salvata nelle impostazioni si controlla | ✖ una scelta non valida ({ luogoId: 'x' }) veniva tenuta, attesa null | ✔ passa |
| Invenzione: consegnata con le copie che servono, la produzione si avvia | ✖ Cannot read properties of undefined (reading 'esito') | ✔ passa |
| Invenzione: consegnata non vuol dire riuscita (prima: il piano diceva «avvia la produzione») | ✖ Cannot read properties of undefined (reading 'esito') | ✔ passa |
| Invenzione: senza l’esito dei lavori bastano le copie T2 che hai davvero | ✖ Cannot read properties of undefined (reading 'esito') | ✔ passa |
| Invenzione: un’invenzione di un altro prodotto non vale per il lotto, una pronta va consegnata | ✖ atteso 0, era 3 | ✔ passa |
| Invenzione: i dati per verificarla si salvano con il piano e si controllano | ✖ un piano salvato con dati d'invenzione non validi (successiNecessari 'uno') veniva accettato, atteso null | ✔ passa |
| Consuntivo: materiali all’avvio, prodotti alla consegna, vendite dei prodotti con il loro costo | ✖ Cannot read properties of undefined (reading 'origine') | ✔ passa |
| Consuntivo: senza lavori la contabilità resta identica | ✔ passa | ✔ passa |
| Consuntivo: un costo non noto per intero resta non noto, con la parte nota e il perché | ✖ Cannot read properties of undefined (reading 'costo') | ✔ passa |
| Consuntivo: un lavoro non consegnato è capitale in produzione, e una vendita prima della consegna non usa i suoi prodotti | ✖ il capitale in produzione non esisteva: undefined, atteso 400 | ✔ passa |
| Consuntivo: l’invenzione va in un fondo e ogni run prodotto con quelle copie ne prende la sua parte | ✖ Cannot read properties of undefined (reading 'industria') | ✔ passa |
| Consuntivo: i lavori si salvano una volta, con l’ME letto mentre erano in corso | ✖ manca il file /src/lib/consuntivoIndustria.ts | ✔ passa |
| Consuntivo: dai lavori salvati ai lavori per la contabilità | ✖ manca il file /src/lib/consuntivoIndustria.ts | ✔ passa |
| Acquisti: prezzo limite, pezzi disponibili e mancanti sugli ordini veri della stazione | ✖ manca il file /src/lib/verificaAcquisti.ts | ✔ passa |
| Acquisti: la cassa del piano si rifà con i costi veri | ✖ manca il file /src/lib/verificaAcquisti.ts | ✔ passa |
| Acquisti: la lista del piano porta la stima di ogni oggetto | ✖ la lista degli acquisti non aveva la stima: undefined, atteso 100000 | ✔ passa |
| Preventivo: si dice «corrisponde» solo se il gioco dà lo stesso importo, entro l’arrotondamento | ✖ manca il file /src/lib/verificaAcquisti.ts | ✔ passa |

Prima: **1 su 22**. Dopo: **22 su 22**.

## Difetti R01–R08 della verifica precedente (devono restare corretti)

| Prova | Prima (`963cce3`) | Dopo |
|---|---|---|
| CONTROLLO A: compravendita semplice restituisce il margine atteso | ✔ passa | ✔ passa |
| CONTROLLO B: il FIFO esistente conserva il costo cronologico della vendita | ✔ passa | ✔ passa |
| R01: ordine scomparso e storico indisponibile non confermano una vendita dopo due ore | ✔ passa | ✔ passa |
| R02: un acquisto successivo non riscrive il profitto della vendita precedente | ✔ passa | ✔ passa |
| R03: un acquisto noto di un pezzo non copre il costo di due pezzi venduti | ✔ passa | ✔ passa |
| R04: una perdita osservata non si trasforma nel rendimento positivo predefinito | ✔ passa | ✔ passa |
| R05: una copia T2 da un run non copre gratuitamente dieci run | ✔ passa | ✔ passa |
| R06: adjusted price mancante non diventa un costo del lavoro zero confermato | ✔ passa | ✔ passa |
| R07: vendita immediata di dieci pezzi non è eseguibile con compratori per un solo pezzo | ✔ passa | ✔ passa |
| R08: passata la scadenza, lo storico deve ancora rilevare le vendite parziali documentate | ✔ passa | ✔ passa |

Prima: **10 su 10**. Dopo: **10 su 10**.

## Tutte le prove del programma

Dopo: **309 su 309** passano, 0 falliscono (`node --test tests/*.test.ts tests/*.test.mjs`). Controlli insieme: `npx tsc -b` senza errori, `npm run lint` con i 66 avvisi già noti (nessuno nuovo), traduzioni 3005 su 3005, `npm run build` riuscito.
