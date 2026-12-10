# Trader Assistant per EVE Online

Assistente di **station trading** per EVE Online, in italiano, **gratis per tutti**.
Ti dice cosa conviene comprare e rivendere, ti avvisa quando un tuo ordine viene superato
e calcola i tuoi profitti veri.

*A station trading assistant for EVE Online, in Italian and English. Free, read-only, no bots.*

## Cosa fa
- **Occasioni**: le 10 migliori occasioni di compravendita nell'hub che scegli (Jita, Amarr, Dodixie, Rens, Hek),
  solo fra gli oggetti che si scambiano spesso (almeno 50 volte al giorno; negli hub piccoli fino a 20), perché gli ordini non restino fermi,
  solo se ai prezzi degli ordini si è scambiato davvero negli ultimi giorni e il guadagno vale il lavoro,
  e in cima i più scambiati (obiettivo «Più scambiati», il predefinito);
  pesate per guadagno, rischio, concorrenza e budget, con grafico dei prezzi e allarme trappole.
- **Trasporto**: cosa conviene comprare in un hub e rivendere in un altro, con il carico consigliato
  per la tua stiva e il tuo budget, i salti e la sicurezza della rotta.
- **Industria**: cosa conviene costruire con i tuoi blueprint, le tue skill, le scorte dove costruisci e la tua cassa
  (T1 e T2, con tentativi d'invenzione interi, probabilità e rischio), il lotto possibile e cosa lo limita; calcolatore con materiali,
  alternative, tasse, tempi e lista per il «Multibuy» del gioco; **piano di produzione** con più lotti su una cassa sola, linee,
  laboratori e calendario, da seguire e confrontare con i lavori del gioco (anche quante invenzioni sono riuscite); stazione
  o struttura esatta dove costruisci, acquisti verificati sugli ordini veri, preventivo da confrontare con il gioco e
  consuntivo dei lotti prodotti in Risultati → Lotti. Con i **menù dell'industria** (Impostazioni → Menù)
  il programma segue il lavoro: Oggi, Pianifica, Scorte e logistica, Produzione, Vendite, Mining e Risultati.
  Come funziona e i limiti: [docs/industria.md](docs/industria.md). Ricette e tempi di copia dai dati statici ufficiali di CCP
  (`node scripts/aggiorna-industria.ts` e `node scripts/aggiorna-copie.ts` dopo una patch).
- **Ordini**: ti mostra quali ordini sono stati superati e ti prepara il prezzo giusto da incollare nel gioco,
  rispettando l'attesa di 5 minuti tra una modifica e l'altra.
- **Profitti**: profitto netto dalle tue transazioni, con tasse e commissioni.
- **Traguardi**: obiettivo di patrimonio, record e traguardi da sbloccare.
- **Base e skill**: cosa puoi fare a distanza con le tue skill di trading.
- Si installa sul telefono e sul computer come un'app.
- In italiano e in inglese (scelta in alto a destra).

## Sicurezza
- Il login avviene **sul sito ufficiale di CCP** (EVE SSO): la tua password non passa mai da qui.
- Il programma **legge** soltanto i tuoi dati: le API di CCP non permettono di comprare o vendere,
  e il programma non automatizza il gioco (niente bot, niente macro).
- I tuoi dati restano **nel tuo browser**: non c'è nessun server nostro.

## Sostieni il progetto
Il programma è gratis e non ha funzioni a pagamento. Se ti è utile puoi mandare ISK nel gioco
al personaggio indicato nella pagina («Give Money»).

## Per sviluppatori
1. Registra un'applicazione su https://developers.eveonline.com con Callback URL `http://localhost:5173/callback`
   e gli scope elencati in `src/lib/eveAuth.ts`.
2. Copia `.env.example` in `.env.local` e inserisci il tuo Client ID.
3. `npm install` e poi `npm run dev`, quindi apri http://localhost:5173.

Dati di mercato: [ESI](https://developers.eveonline.com) di CCP e [Fuzzwork Market](https://market.fuzzwork.co.uk).

## Note legali
Strumento non ufficiale, non associato a CCP hf. EVE Online e tutti i marchi collegati sono
proprietà di CCP hf. Codice distribuito con licenza MIT (vedi `LICENSE`).