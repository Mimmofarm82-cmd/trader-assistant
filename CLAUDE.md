# Trader Assistant — contesto per Claude Code

## Cos'è
Assistente di station trading per EVE Online, in italiano, da mettere a disposizione della community.
Web app Vite + React + TypeScript che gira tutta nel browser: login EVE SSO (PKCE, senza Secret Key
e senza server nostro), dati del personaggio e del mercato da ESI, prezzi aggregati da Fuzzwork Market.
È un progetto **separato da BordoCampo**: cartella, repository, sito e applicazione CCP propri.

Il proprietario è Domenico: non è uno sviluppatore. Spiegagli in italiano semplice, un passo alla volta,
dagli i comandi esatti (PowerShell) e aspetta «fatto» prima del passo successivo.

## Regole che non si negoziano
1. **Niente bot né automazione del client di gioco**: niente clic simulati, lettura della memoria del gioco,
   macro. ESI per il mercato è solo lettura; il programma aiuta (avvisi, copia prezzo, apre finestre
   con `esi-ui`), ma comprare e vendere lo fa sempre il giocatore.
2. **Regole CCP (Developer License Agreement, sezione 4.4)**:
   - si può chiedere **ISK** per l'accesso o per funzioni extra;
   - donazioni in **denaro vero** solo volontarie, solo per coprire i costi, e senza bloccare nulla a chi non dona;
   - pubblicità generica ammessa, purché non disturbi e non sia legata a vendita di ISK, bot o macro;
   - **vietato**: far pagare in denaro vero l'accesso o funzioni premium, vendere ISK o PLEX per soldi,
     dichiararsi associati a CCP.
3. **Segreti**: il Client ID va in `.env.local` (escluso da git) o nelle variabili d'ambiente di Cloudflare,
   mai in chat. Il login lo fa il giocatore sul sito di CCP: la sua password non passa mai dal programma.
4. **Dati dei giocatori**: restano nel loro browser (localStorage). Niente dati personali verso servizi esterni.
5. **Valori dimostrativi**: tasse, soglie, pesi dell'algoritmo stanno in `src/config.ts`, marcati PROVVISORI.
6. **Interfaccia**: italiano, date e numeri in formato italiano, ogni stato ha un'etichetta di testo,
   controlli di almeno 44 px, un errore evidenzia il campo che lo causa («da correggere»).
7. **Costi**: prima di usare un servizio nuovo o un piano diverso, verifica limiti e costi e dillo a Domenico.
   Raggruppa le modifiche: commit locali sì, push quando c'è qualcosa da vedere online.

## Lingue
- Italiano e inglese. I testi restano in italiano nel codice dentro `t('…')` o `tx('…', { … })` (src/lib/lingua.ts);
  le traduzioni stanno in `src/lingue/en.ts` con la frase italiana come chiave.
- Ogni testo nuovo va tradotto: `node scripts/controlla-traduzioni.ts` deve dire tutto tradotto.
- Numeri e date con `locale` (o `formattaIsk`, `formattaData`, `formattaBreve`), mai `'it-IT'` scritto a mano.

## Modo di lavorare
- Commit piccoli con messaggi in italiano.
- Modifica i file con Edit/Write o con l'API .NET UTF-8: `Get-Content`/`Set-Content` di PowerShell 5.1
  rovinano gli accenti.
- Prova le modifiche nel browser (`npm run dev`, porta 5173, la stessa registrata come Callback URL presso CCP).
