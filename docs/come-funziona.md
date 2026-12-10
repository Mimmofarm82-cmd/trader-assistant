# Come funziona Trader Assistant e come è costruito

Questa pagina spiega il programma dall'inizio alla fine: cosa succede quando lo apri, da dove
prende i dati, dove li salva, come sono organizzati i file e come si controlla e si pubblica.
Per il motore dell'industria in particolare c'è una pagina a parte: [industria.md](industria.md).

---

## 1. L'idea in breve

Trader Assistant è un **sito che lavora tutto dentro il browser** del giocatore.

- **Non c'è un server nostro.** Il sito (https://trader-assistant.pages.dev) è fatto di file fissi
  (pagine, codice, icone) che Cloudflare Pages consegna al browser. Da lì in poi tutto il lavoro
  (chiedere i dati, fare i conti, mostrare le pagine) lo fa il browser del giocatore.
- **I dati arrivano direttamente da CCP** (ESI, l'API ufficiale di EVE) e da Fuzzwork Market
  (un servizio gratuito della community con il riassunto dei prezzi).
- **I dati del giocatore restano nel suo browser**: storico, impostazioni, piani. Nessuno, nemmeno
  noi, li vede.
- **Il programma consiglia, il giocatore agisce.** Può aprire una finestra nel gioco e copiare un
  prezzo, ma comprare, vendere, consegnare e avviare i lavori lo fa sempre il giocatore.

```
 Browser del giocatore                               Fuori dal browser
┌───────────────────────────────────────┐
│  Trader Assistant                     │ ── login ──────▶  login.eveonline.com (CCP)
│   • pagine (React)                    │ ── dati ───────▶  esi.evetech.net (CCP, ESI)
│   • motori di calcolo (src/lib)       │ ── prezzi ─────▶  market.fuzzwork.co.uk
│   • memoria: localStorage, IndexedDB  │
└───────────────────────────────────────┘
          ▲ i file del sito arrivano da Cloudflare Pages (una volta, poi restano in memoria)
```

---

## 2. Cosa succede quando lo usi

### 2.1 Apertura

1. Il browser scarica `index.html` e il codice del programma da Cloudflare.
2. Il programma è un'**app installabile (PWA)**: dopo la prima volta i suoi file restano salvati
   nel browser, quindi si apre in fretta. Quando pubblichiamo una versione nuova, la pagina se ne
   accorge e si ricarica da sola (controlla ogni 30 minuti).
3. Le pagine meno usate si scaricano **solo quando le apri**, così l'apertura resta leggera.

### 2.2 Il login (EVE SSO con PKCE)

Il login usa il sistema ufficiale di CCP. Passo per passo:

1. Premi «Entra con EVE Online». Il programma prepara un **segreto usa e getta** (si chiama
   «verifier»), ne calcola l'impronta e ti manda su `login.eveonline.com` con quell'impronta,
   il **Client ID** e l'elenco dei permessi.
2. Sul sito di CCP scrivi la password e scegli il personaggio. **La password resta lì**: il
   programma non la vede mai.
3. CCP ti rimanda all'indirizzo di ritorno del sito (`…/callback`) con un codice.
4. Il programma manda a CCP il codice e il segreto usa e getta. CCP controlla che il segreto
   corrisponda all'impronta di prima e restituisce un **token**: una specie di pass a tempo per
   leggere i dati di quel personaggio.
5. Il token dura circa 20 minuti; insieme arriva un «token di rinnovo» con cui il programma ne chiede
   uno nuovo da solo, senza rifare il login. Si salvano nel browser (chiave `ta.sessione`).
   Con «Esci» il programma li cancella e chiede a CCP di annullarli.

Questo metodo (PKCE) esiste proprio per i programmi senza server: non serve una «Secret Key»
da nascondere.

**Client ID e indirizzo di ritorno.** Ogni applicazione registrata su developers.eveonline.com ha un
Client ID e un indirizzo di ritorno (Callback URL). CCP accetta il login **solo** se l'indirizzo
coincide. Per questo:

- il sito online usa l'applicazione CCP con l'indirizzo del sito; il suo Client ID sta nelle
  impostazioni di Cloudflare (`VITE_EVE_CLIENT_ID`);
- per usare il programma sul computer (`npm run dev`) serve un'applicazione CCP con indirizzo
  `http://localhost:5173/callback`, e il suo Client ID va nel file `.env.local`, che non finisce mai
  su GitHub. Se si usa il Client ID del sito, CCP risponde «The redirect URL does not match».

**I permessi (scope).** Il programma ne chiede 14, elencati in `src/lib/eveAuth.ts`. Quasi tutti sono
di **sola lettura**: ordini, portafoglio, skill, coda delle skill, standing, blueprint, magazzino
(asset), lavori di industria, contratti, mining, mercati e nomi delle strutture. Due fanno qualcosa
nel gioco, ma solo sull'interfaccia: **aprire una finestra** (per esempio quella di un oggetto sul
mercato) e **impostare una destinazione** nella rotta. Non esiste un permesso per comprare o vendere.

Un permesso nuovo si prova prima con un meccanismo apposta (`PERMESSI_IN_PROVA`): lo chiede solo chi
apre il sito con `?prova-permessi`. Così, se CCP non lo accetta ancora, il login non si blocca
per tutti (è successo il 05/12/2026).

### 2.3 Da dove arrivano i dati

| Fonte | Cosa dà | Quanto è fresco |
|---|---|---|
| **ESI di CCP** (`esi.evetech.net`) | dati del personaggio (ordini, portafoglio, skill, magazzino, lavori, contratti…), libro degli ordini del mercato, storico dei prezzi di 90 giorni, nomi, indici di costo dell'industria | ogni dato ha il suo ritmo deciso da CCP: portafoglio ogni 2 minuti al massimo, mercato ogni 5, ordini del personaggio circa ogni 20 |
| **Fuzzwork Market** (`market.fuzzwork.co.uk`) | riassunto dei prezzi per stazione (miglior acquisto, miglior vendita, volumi) per migliaia di oggetti in una volta | può avere mezz'ora; il programma dice quando un numero viene da qui e non dagli ordini veri |
| **Dati statici di CCP (SDE)** | ricette dei blueprint, invenzione, tempi di copia, rocce e raffinazione | cambiano solo con le patch; li preparano gli script in `scripts/` e stanno in `src/dati/` |

A Fuzzwork il programma manda solo **numeri di oggetti e di stazioni**, mai dati del personaggio.

Ogni chiamata a ESI legge anche quando CCP ha preparato il dato e quando ne avrà uno nuovo
(`src/lib/esi.ts`): così il programma non chiede più spesso del necessario e può scrivere
«dati di 3 minuti fa».

### 2.4 Ogni quanto si aggiorna da solo

| Cosa | Ogni quanto | Nota |
|---|---|---|
| Saldo del portafoglio | chiede ogni 30 secondi | il browser risponde dalla sua memoria finché il dato di CCP non scade; con la pagina nascosta si ferma |
| I tuoi ordini | ogni 5 minuti | CCP li rinnova circa ogni 20 minuti: più spesso non serve |
| Errori di prezzo nell'hub | ogni 5 minuti (l'hub intero solo quando Fuzzwork ha dati nuovi) | |
| Contratti | ogni 30 minuti | |
| Magazzino | ogni 60 minuti | |

I valori stanno in `src/config.ts`.

### 2.5 Dove salva i dati

- **localStorage** (la memoria piccola del browser, circa 5 MB): impostazioni, preferiti, strategie,
  ultimi ordini letti, piano di produzione seguito, sessione. Tutte le chiavi iniziano con `ta.`.
- **IndexedDB** (la memoria grande del browser): lo storico completo delle compravendite e del
  registro del portafoglio, una copia di sicurezza verificata degli altri dati, la copia «di prima»
  di un ripristino (per poterlo annullare).
- **Più personaggi** nello stesso browser: il personaggio attivo usa le chiavi normali, gli altri
  sono «parcheggiati» in `ta.pg.<numero>`. Cambiare personaggio vuol dire parcheggiare quello attivo,
  riprendere l'altro e ricaricare la pagina.
- **Backup**: Impostazioni → copia di sicurezza crea un file JSON da conservare. **Non contiene mai
  il login.** Prima di un ripristino il file viene controllato chiave per chiave: un dato rovinato
  blocca il ripristino invece di rovinare il resto.

I dati sono legati al browser: cambiando computer o browser si porta tutto con il backup.

### 2.6 Notifiche

Il programma può suonare e mandare notifiche (Windows, telefono, app installata) quando un ordine si
riempie, un ordine viene superato, un lavoro è pronto. Le notifiche passano da un piccolo file
(`public/notifiche-sw.js`) che il browser tiene attivo; toccandole si apre il programma.

---

## 3. Le pagine e i menù

Ogni pagina ha un indirizzo del tipo `#/gruppo/pagina` (per esempio `#/ordini/ordini`).
Gli indirizzi sono scritti **una volta sola**, in `src/lib/navigazione.ts`:

| Gruppo | Pagine |
|---|---|
| Inizio | la pagina iniziale |
| Oggi | la pagina del giorno per l'industria |
| Trading | stazione (occasioni), mercato, trasporto, preferiti, radar, calcolatore, strategie |
| I miei ordini | ordini, rivendere, contratti |
| Patrimonio | capitale, magazzino, liquidazione |
| Mining | minerale, mining, cosa farne |
| Industria | classifica, piano, calcolatore, lavori, mappa |
| Risultati | profitti, lotti, statistiche, previsioni, orari, traguardi, crescita |
| Personaggio | profilo, piano delle skill |
| Impostazioni | la pagina delle impostazioni |

**Due modi di ordinare i menù** (Impostazioni → Menù):

- **Trading**: un menù per attività, come sopra. È la scelta di partenza.
- **Industria**: gli stessi indirizzi raggruppati nell'ordine del lavoro: Oggi, Pianifica,
  Scorte e logistica, Produzione, Vendite, Mining, Risultati.

Cambiano solo i raggruppamenti: le pagine sono sempre le stesse. Menù laterale, barra in basso del
telefono, titoli, sottomenù, pagina Inizio e giro guidato leggono tutti la stessa definizione,
quindi non possono contraddirsi. Etichette, icone e descrizioni stanno in `src/lib/menu.ts`.
Gli indirizzi vecchi e quelli brevi (`#/vendite`, `#/pianifica/piano`) restano validi; uno sconosciuto
porta alla prima pagina della modalità con un avviso.

**Sul computer** i menù sono a sinistra; **sul telefono** in una barra in basso, con «Altro» per il
resto.

---

## 4. Come sono organizzati i file

```
trader-assistant/
├─ index.html            la pagina che il browser apre per prima
├─ src/
│  ├─ main.tsx           avvio del programma e dell'app installabile
│  ├─ App.tsx            la cornice: intestazione, menù, pagina giusta per l'indirizzo
│  ├─ *.tsx              69 file: le schermate (pagine e loro pezzi)
│  ├─ lib/*.ts           100 file: i «motori», cioè conti, chiamate a CCP, memoria
│  ├─ config.ts          tutti i valori PROVVISORI: tasse, soglie, pesi, ritmi
│  ├─ dati/              dati statici di CCP già preparati (industria, minerale, copie)
│  ├─ lingue/en.ts       le traduzioni inglesi (2.916 frasi)
│  └─ lavoratore.ts      calcoli pesanti in sottofondo (Web Worker)
├─ public/               icone e file delle notifiche
├─ scripts/              5 script da lanciare a mano (dati statici, traduzioni, prezzi)
├─ tests/                37 file con 271 prove automatiche
└─ docs/                 queste spiegazioni
```

In tutto il codice del programma sono circa 36.000 righe.

### 4.1 Schermate e motori sono separati

È la regola più importante della struttura:

- **Le schermate** (`src/*.tsx`) mostrano i dati e raccolgono i clic. Sono scritte con **React**:
  ogni pezzo di pagina è un «componente» che si ridisegna da solo quando i suoi dati cambiano.
- **I motori** (`src/lib/*.ts`) fanno i conti. Molti sono **funzioni pure**: ricevono numeri e
  restituiscono numeri, senza rete e senza memoria del browser. Per questo si possono provare in
  automatico (sezione 6) e usare da più pagine senza dare risultati diversi.

Esempio: la pagina «Oggi» (`src/Oggi.tsx`) legge il piano seguito e i lavori da CCP, poi chiede a
`src/lib/oggi.ts` quali passi fare. `oggi.ts` non sa niente di schermi o di rete: riceve il piano, i
lavori e l'ora, e restituisce l'elenco dei passi. Le prove di `tests/oggi.test.ts` controllano proprio
quel calcolo.

### 4.2 Tutti i valori provvisori in un posto

`src/config.ts` raccoglie tasse, soglie, pesi dell'algoritmo, ritmi di aggiornamento, scenari
(prudente, intermedio, ottimistico). Sono marcati PROVVISORI: quando CCP cambia una tassa o le
prove con i riempimenti veri dicono che un peso è sbagliato, si cambia lì e vale per tutto il
programma.

### 4.3 Le lingue

I testi sono scritti in italiano direttamente nel codice, dentro `t('…')`. Per l'inglese, `t()` cerca
la frase italiana nel dizionario `src/lingue/en.ts`; se manca, mostra l'italiano. Lo script
`scripts/controlla-traduzioni.ts` controlla che ogni frase abbia la sua traduzione e segnala quelle
non più usate. Numeri e date usano sempre il formato della lingua scelta.

---

## 5. I motori, area per area

### Trading (stazione)

- **`occasioni.ts`**: cerca le occasioni di station trading: compri con un ordine appena sopra il
  miglior acquisto, rivendi appena sotto la miglior vendita, nella stessa stazione. Dal 10/12/2026
  propone **solo oggetti che si scambiano spesso**, perché gli ordini non restino fermi:
  1. Fuzzwork dà prezzi e numero di ordini in stazione di migliaia di oggetti; restano quelli con un
     margine positivo (`candidatiOccasioni.ts`, puro);
  2. ai 1.200 più attivi in stazione (più ordini su entrambi i lati, il segnale che su Jita prevede
     meglio gli scambi al giorno) si legge lo storico di CCP (`storiaMercato.ts`: una volta al giorno
     per oggetto, poi in memoria, condiviso con gli errori di prezzo; il browser lo tiene anche dopo
     aver ricaricato la pagina fino all'aggiornamento di CCP delle 11:05 UTC). Restano gli oggetti con
     almeno **50 compravendite al giorno** nella regione (il valore più basso fra media di 30 giorni,
     media di 7 giorni e mediana: un giorno di fiammata non basta). Negli **hub piccoli**, dove meno di
     250 oggetti arrivano a 50, la soglia scende quanto basta a far entrare i 250 più scambiati, mai
     sotto 20 (`sogliaScambi` in `candidatiOccasioni.ts`, dalla sera del 10/12/2026; valori PROVVISORI
     in `MOTORE_OCCASIONI.frequenza`); la soglia usata va al motore con i dati dell'oggetto
     (`scambiMinimi`) e la pagina la dice. Cercando un oggetto per nome la soglia è 20. Se un hub non dà
     niente, la pagina propone di passare a Jita;
  3. fra questi, i 300 **più scambiati** passano al controllo degli ordini veri (fino alla sera del
     10/12/2026 si sceglievano quelli che fanno girare più ISK, e restavano fuori oggetti da 600 scambi
     al giorno ma economici) e al motore (`motoreOccasioni.ts`), che ripete il controllo della frequenza e accetta solo lotti
     che si comprano e rivendono, nello scenario lento, entro **2, 3 o 5 giorni** (stile prudente,
     equilibrato, aggressivo; prima erano 5, 10 e 15);
  4. **da che lato si scambia**: con una forbice larga (almeno il 25% del prezzo di vendita) il prezzo
     medio degli ultimi 7 giorni dice quanti pezzi sono stati venduti agli ordini di acquisto e quanti
     comprati dagli ordini di vendita. Se meno del 10% passa dal lato del tuo ordine, l'occasione è
     scartata (motivo «lato»: per esempio acquisto a 504.400 ISK di un oggetto che si scambia a 4,8
     milioni); altrimenti quella quota può solo rallentare i tempi stimati, mai accelerarli. Con una
     forbice stretta non si usa: il prezzo che si muove nei giorni confonderebbe la stima.
     Serve anche che ai tuoi prezzi si sia **scambiato davvero** (dal 10/12/2026, sera): con una forbice
     di almeno il 10%, negli ultimi 7 giorni il prezzo più basso del giorno (storico di CCP) deve arrivare
     entro un quarto della forbice dal tuo prezzo di acquisto, e il più alto vicino al tuo prezzo di
     vendita, in almeno 2 giorni ciascuno (motivo «lontano»); se succede solo in alcuni giorni, il flusso
     stimato è solo quella parte dei giorni. Esempio: Magnetic Field Stabilizer II a Dodixie, acquisto a
     451.200 ISK mentre da una settimana si scambiava fra 650.000 e 830.000. Infine il lotto deve
     guadagnare, nello scenario prudente, almeno lo 0,05% al giorno del capitale per oggetto (50.000 ISK
     con 100 M; motivo «poco»): prima comparivano schede da 1 pezzo e 3.000 ISK al giorno. Il minimo non
     supera mai 50.000 ISK al giorno, perché il lavoro di un ordine non cresce col capitale: senza tetto,
     con 2 miliardi spendibili (400 M per oggetto) il minimo saliva a 200.000 ISK al giorno e a Dodixie
     non restava nessuna occasione. Valori PROVVISORI in `MOTORE_OCCASIONI.raggiunti` e `profittoMinimo`.

  5. la classifica segue l'obiettivo scelto. Il predefinito è **«Più scambiati»**: prima la fascia di
     scambi al giorno più alta (le fasce raddoppiano: 50–100, 100–200, 200–400, 400–800, 800–1.600…),
     nella stessa fascia chi guadagna di più, così un oggetto da 750 scambi e 4.700 ISK al giorno non
     passa davanti a uno da 470 scambi e 2,8 milioni. Con questo obiettivo «Come dividere il budget»
     usa solo le occasioni mostrate. Chi aveva il vecchio predefinito («Rendimento sul capitale») passa
     una volta sola a «Più scambiati» (`versioneObiettivo` nelle impostazioni); chi aveva scelto un
     altro obiettivo lo tiene.

  Ogni scheda dice quante volte al giorno si scambia l'oggetto e, con una forbice larga, da che lato.
  In cima alla pagina ci sono gli ordini liberi (massimo dalle skill Trade, Retail, Wholesale e Tycoon,
  meno gli ordini aperti): ogni occasione ne usa 2, uno per comprare e uno per rivendere. Con 0 o 1
  ordini liberi un avviso dice che le occasioni restano da guardare finché non si chiude qualche ordine
  o si allenano le skill (dal 10/12/2026: con 21 ordini su 21 la pagina non lo diceva).
  Misura su Jita con «Più scambiati», stessi dati: le prime 10 si scambiano da 401 a 1.295 volte al
  giorno (metà oltre 527); con «Rendimento» e la scelta per ISK erano da 58 a 754 (metà oltre 127).
  Misura su Jita, stessi dati, 500 M di capitale, stile equilibrato: prima la metà delle occasioni
  ammesse si scambiava meno di 15 volte al giorno (alcune 4 o 5) e 6 delle prime 10 avevano un ordine di
  acquisto che quasi nessuno avrebbe riempito; ora la metà si scambia almeno 127 volte al giorno
  (nessuna sotto 50), nessuna delle prime 10 ha quel problema e tutte rientrano in un giorno.
  Misura del 10/12/2026 (sera) sui dati di quel momento, 500 M, equilibrato, «Più scambiati», prima e
  dopo i prezzi raggiunti e il guadagno minimo: a Dodixie le ammesse passano da 12 a 2 (5MN Y-T8 Compact
  Microwarpdrive, 146 scambi al giorno, e Covert Ops Cloaking Device II, 66), perché le altre compravano
  molto sotto i prezzi a cui si scambiava o guadagnavano poche migliaia di ISK al giorno; a Jita da 51 a
  12, fuori per esempio Hornet EC-300 (acquisto a 7.711 ISK, nessuno ha venduto sotto 8.262 in 7 giorni)
  e Datacore - High Energy Physics (vendita a 129.900 ISK, scambi mai sopra 112.900).
  Soglia degli hub piccoli, stessa sera e stessi dati, occasioni ammesse con 50 e con la soglia nuova:
  Jita 12 e 12 (soglia 50), Amarr 2 e 7 (soglia 30), Dodixie 2 e 9 (soglia 21), Hek 0 e 1, Rens 0 e 0
  (soglia 20): Rens e Hek restano troppo piccoli per lo station trading.
  Il prezzo più basso e più alto del giorno nello storico di CCP non sono gli estremi veri degli
  scambi: non servono a dire se il tuo prezzo si riempie, e il programma non li usa per questo.
- **`punteggio.ts`**: mette in classifica. Parte dal profitto al giorno (margine netto × pezzi che
  puoi davvero fare in un giorno) e lo riduce per ogni rischio (`rischi.ts`: prezzi mai visti negli
  ultimi 30 giorni, prezzo in calo o salito troppo in fretta, prezzo instabile, troppa merce già in
  vendita, molti concorrenti). È una **classifica ragionata, non una previsione statistica**.
  Lo stile di trading decide quanto pesano i rischi; l'obiettivo decide l'ordine (profitto,
  rendimento sul capitale, poco lavoro).
- **`ottimizza.ts`** e **`divisione.ts`**: quante unità comprare di ogni occasione per usare bene il
  capitale. È il calcolo più pesante: gira in sottofondo (`lavoratore.ts`) per non bloccare la pagina.
- **`tasse.ts`**: le tue tasse vere, dalle skill (Accounting, Broker Relations) e dagli standing.
- **`prezzi.ts`**: le regole dei prezzi di EVE (al massimo 4 cifre significative), per proporre un
  prezzo che il gioco accetta.
- **`velocita.ts`**: quanto ci mette un ordine a riempirsi. **`apprendimento.ts`** impara dai tuoi
  riempimenti veri.
- Poi: **`trasporto.ts`** e **`viaggio.ts`** (comprare in un hub e vendere in un altro, con il tempo e
  il rischio del viaggio), **`radar.ts`**, **`preferiti.ts`**, **`strategie.ts`** (regole tue senza
  codice), **`erroriPrezzo.ts`**, **`ricercaErrori.ts`** e **`analisiErrori.ts`** (errori di prezzo, vedi sotto).

**Errori di prezzo.** Ogni 5 minuti il programma cerca nel tuo hub i venditori che chiedono molto meno del
prezzo giusto, di solito per uno sbaglio di battitura. La ricerca (`ricercaErrori.ts`) non riscarica quello che
non è cambiato:

1. *Sonda*: una richiesta piccola a Fuzzwork con pochi oggetti molto scambiati. Se sono uguali al giro prima,
   Fuzzwork non ha dati nuovi e si riusa la scansione di prima; altrimenti si riscarica tutto l'hub, a blocchi
   di 1000 oggetti, e comunque ogni ora. Ogni blocco contiene anche gli oggetti della sonda: se non coincidono,
   la cache di Fuzzwork ha dato un blocco vecchio e si riscarica al giro dopo.
2. *Sospetti*: **tutti** quelli con il più economico molto sotto gli altri pezzi in vendita in stazione, oppure
   molto sotto il prezzo medio di CCP (errori fatti con più ordini insieme); prima si controllavano solo i primi
   90 per sconto, quasi sempre gli stessi falsi allarmi. Si comincia dai più promettenti (ISK in gioco).
3. *Storico*: letto una volta al giorno per oggetto (CCP lo aggiorna verso le 11:05 ora del server), al massimo
   300 nuovi per giro: al primo avvio servono circa tre giri. Un oggetto che CCP non conosce più non si richiede
   fino al giorno dopo; una lettura fallita si riprova dopo un quarto d'ora. Lo storico scarta già molti
   sospetti: scambi in meno di 3 giorni su 7, prezzi dei giorni troppo diversi fra loro (uno più del triplo di
   un altro), forte calo negli ultimi due giorni. E senza leggere gli ordini si scarta chi non può essere un
   errore che vale la pena: il più economico non è abbastanza sotto il tetto del prezzo giusto, o comprando tutto
   (o tutto quello che la cassa paga) non si arriva a 1 M ISK.
4. *Verifica* con gli ordini veri di CCP, solo per chi resta e solo se in stazione è cambiato qualcosa da
   Fuzzwork (o è passata un'ora, o hai più ISK di prima per chi era scartato per la cassa). Gli errori trovati
   si riverificano a ogni giro. Il **prezzo giusto** è prudente: il più basso fra il primo venditore a un prezzo
   normale, la media dei 7 giorni e l'ultimo giorno di scambi (se ieri si è venduto a metà, il prezzo è sceso:
   non è uno sbaglio). Sono errori **tutti** gli ordini almeno il 30% sotto, non solo il primo.
5. *Guadagno vero*: i pezzi si comprano dal più economico e si abbinano alle uscite migliori. Prima i
   compratori della stazione che pagano di più (vendita subito, con la tua tassa, rispettando raggio e
   quantità minima), poi un tuo ordine un tick sotto il prezzo giusto (tassa e commissione), solo per i pezzi
   che si vendono in 7 giorni (il 10% del volume della regione, come lo scenario prudente del trading).
   Ci si ferma quando una uscita non copre più il prezzo o finiscono gli ISK del portafoglio. Si segnala solo
   con almeno 1 M ISK di guadagno **dopo le tasse**.

Misura su Jita del 10/12/2026, stessi dati: prima ogni giro faceva 221 richieste (12,4 MB, 13 secondi) e non
trovava nessun errore; ora, dopo i primi tre giri, un giro senza dati nuovi da Fuzzwork fa 4 richieste (0,3
secondi) e ne trova 3.

L'avviso in «Cosa fare adesso» dice quanti pezzi comprare, fino a che prezzo, quanti rivenderne subito e quanti
con un ordine, e il guadagno dopo le tasse. Ogni errore si calcola con tutto il portafoglio: se ne vedi due,
non puoi pagarli entrambi per intero. Soglie e quote stanno in `ERRORI_PREZZO` (`src/config.ts`), PROVVISORIE.

### I miei ordini

- **`mercato.ts`**: confronta i tuoi ordini con i concorrenti nella stessa stazione (superato o no).
- **`riconciliaOrdini.ts`**: quando un ordine sparisce dall'elenco di CCP (riempito, scaduto,
  cancellato), decide cosa è successo con **una regola sola**, usata da notifiche, rivendite e
  apprendimento, così non ci sono due verità sullo stesso ordine. Se i dati non bastano a dirlo con
  certezza, non conta niente invece di indovinare.
- **`copia.ts`**: «Apri e copia». Apre nel gioco la finestra dell'oggetto e copia negli appunti
  prezzo o quantità; incollare e confermare lo fai tu.
- Poi: **`rivendere.ts`** (dall'acquisto riempito alla vendita), **`modifiche.ts`**,
  **`ordiniFermi.ts`**, **`contratti.ts`**, **`popupOrdini.ts`** (i riquadri «comprato / venduto»).

### Patrimonio

**`capitale.ts`** (ISK davvero spendibili, con il fondo protetto per la nave), **`magazzino.ts`**,
**`liquidazione.ts`** (quanto incasseresti vendendo subito ai compratori veri), **`liberare.ts`**
(come liberare ISK fermi), **`scenari.ts`** («e se il mercato scende?»), **`posizioni.ts`**.

### Contabilità e risultati

- **`lotti.ts`**: la contabilità vera, per lotto, con il metodo **FIFO** (ogni vendita consuma i pezzi
  comprati per primi). Prezzi e quantità vengono solo dalle transazioni; dal registro del portafoglio
  si prendono solo tasse e commissioni, così niente si conta due volte. I conti sono in **centesimi
  interi**: le parti sommano sempre esattamente al totale. In Risultati → Lotti accetta anche i lavori di
  industria (salvati da **`consuntivoIndustria.ts`**): i materiali escono dai lotti quando il lavoro parte, i
  prodotti diventano un lotto alla consegna, con un utile industriale separato da quello del trading.
- **`contabilita.ts`**: lo stesso registro per tutti. Inizio, Profitti, notifiche, statistiche,
  traguardi, esportazioni e Industria leggono da qui, quindi danno lo stesso utile. Un pezzo venduto
  senza un acquisto documentato resta «senza costo»: non gli si inventa un costo zero.
- **`storicoEsteso.ts`**: tutto lo storico in IndexedDB, letto per intero; **`letturaStorico.ts`** dice
  quali periodi sono coperti davvero.
- Poi: **`profitti.ts`**, **`statistiche.ts`**, **`traguardi.ts`**, **`crescita.ts`**,
  **`previsioni.ts`** e **`confronto.ts`** (le previsioni messe alla prova), **`orari.ts`**,
  **`esporta.ts`** (file per Excel).

### Mining

**`minerale.ts`** (vendere grezzo o raffinato), **`mining.ts`** (quanto hai estratto e quanto vale),
**`cosaFarne.ts`**, **`profiliRaffinazione.ts`** (resa e tassa di ogni stazione).

### Industria

**`industria.ts`** (costo T1 e T2 con l'invenzione), **`lotto.ts`** (quanti run fare e perché),
**`piano.ts`** (più lotti su una cassa sola, linee e laboratori nel tempo), **`pianoSeguito.ts`** (il
piano scelto, salvato nel browser, con l'esito vero delle invenzioni), **`oggi.ts`** (i passi del giorno),
**`strutturaIndustria.ts`** (la stazione o struttura esatta e dove stanno i blueprint),
**`verificaAcquisti.ts`** (acquisti sugli ordini veri e confronto del preventivo con il gioco), **`lavori.ts`**,
**`blueprint.ts`**, **`opportunita.ts`** (usare i materiali che hai vuol dire rinunciare a venderli),
**`mappaEconomica.ts`**. Tutto spiegato in [industria.md](industria.md).

### Personaggio

**`skill.ts`**, **`pianoSkill.ts`** (quale skill allenare e quanti ISK ti fa guadagnare),
**`standing.ts`**, **`personaggi.ts`** (più personaggi nello stesso browser).

### Pezzi comuni a tutto il programma

- **`daFare.ts`**: «Cosa fare adesso». Ogni parte del programma pubblica qui le cose che aspettano un
  tuo clic nel gioco; Inizio e Oggi le mostrano in un posto solo.
- **`qualitaDati.ts`** e **`revisione.ts`**: da dove vengono i numeri, quanto sono vecchi e cosa manca.
- **`esi.ts`**, **`eveAuth.ts`**, **`rete.ts`**: chiamate a CCP, login, stato della connessione.
- **`memoria.ts`**, **`archivio.ts`**, **`spazio.ts`**, **`backup.ts`**: memoria del browser e copie.
- **`avvisi.ts`**: suoni e notifiche. **`aiuto.ts`**, **`guide.ts`**, **`glossario.ts`**: il pulsante
  «?», le guide passo passo e le parole di EVE spiegate.

---

## 6. Come si controlla che funzioni

Prima di ogni pubblicazione:

| Controllo | Comando | Cosa verifica |
|---|---|---|
| Tipi | `npx tsc -b` | che ogni pezzo riceva i dati nella forma giusta (TypeScript) |
| Prove automatiche | `node --test tests/*.test.ts tests/*.test.mjs` | 348 prove sui motori: conti, regole, casi limite |
| Stile del codice | `npm run lint` | errori comuni; oggi 66 avvisi già noti, che non devono aumentare |
| Traduzioni | `node scripts/controlla-traduzioni.ts` | ogni frase ha l'inglese |
| Costruzione | `npm run build` | che il sito si possa costruire come su Cloudflare |
| Prova nel browser | `npm run dev` | le pagine vere, su computer e telefono, in italiano e inglese |

Per provare nel browser senza toccare un personaggio vero si usa una pagina temporanea, esclusa da
git, che finge le risposte di CCP con dati inventati. A fine prova la si cancella insieme ai dati
finti.

Ogni difetto corretto nei motori ha la sua prova, così non può tornare senza che ce ne accorgiamo
(per l'industria: `tests/regressioniIndustria.test.mjs`, difetti R01–R08; `tests/verificaIndustria.test.mjs` e
`tests/correzioniIndustria.test.mjs`, difetti V01–V04; `tests/requisitiIndustria.test.mjs`, requisiti 1–4 della
verifica del 9/12/2026, con il confronto prima/dopo in [prove-prima-dopo-industria.md](prove-prima-dopo-industria.md)).

---

## 7. Come si pubblica

1. Le modifiche si salvano in **commit** sul computer, con messaggi in italiano.
2. Il lavoro grande si fa su un **ramo** a parte (per esempio `claude/industria`), così il sito
   non cambia finché non è pronto.
3. Quando Domenico dà l'OK, il ramo si unisce a `main` e si invia su GitHub (**push**).
4. Cloudflare Pages vede il push, costruisce il sito (`npm run build`) e lo pubblica in un paio di
   minuti su https://trader-assistant.pages.dev.
5. Chi ha il programma aperto riceve la versione nuova da solo (sezione 2.1).

Il codice è pubblico su GitHub con licenza MIT. I commit sono firmati con l'indirizzo «noreply» di
GitHub, non con un indirizzo email personale.

---

## 8. Costi

| Servizio | A cosa serve | Costo |
|---|---|---|
| Cloudflare Pages | ospita il sito | gratis, fino a 500 pubblicazioni al mese: per questo i push si raggruppano |
| GitHub | conserva il codice | gratis (repository pubblico) |
| ESI di CCP | dati del gioco | gratis, con i limiti di chiamate di CCP |
| Fuzzwork Market | riassunto dei prezzi | gratis (servizio della community) |

Il programma è gratis per tutti. Chi vuole può sostenerlo mandando **ISK nel gioco**: è ammesso
dalle regole di CCP (Developer License Agreement, sezione 4.4). Non si fanno pagare soldi veri per
l'accesso o per funzioni in più, e il programma non si dichiara associato a CCP.

---

## 9. Limiti generali

- I valori in `src/config.ts` sono **provvisori**: tasse note a fine 2025, soglie e pesi da tarare con
  i riempimenti veri.
- Il riassunto di Fuzzwork può avere **mezz'ora**; i dati di CCP hanno i ritmi della sezione 2.3.
- La classifica delle occasioni è **ragionata, non una garanzia**: il mercato può cambiare tra un
  controllo e l'altro.
- I dati vivono **nel browser**: se il browser li cancella (pulizia dei dati, modalità in incognito)
  si perdono, a parte quello che CCP può ridare (le compravendite degli ultimi 30 giorni circa). Il
  backup serve a questo.
- Senza un permesso (per esempio il magazzino), le pagine che ne hanno bisogno lo dicono e mostrano
  quello che possono.

---

## 10. Se qualcuno vuole modificarlo

- Un **conto nuovo** va in `src/lib/` come funzione pura, con una prova in `tests/`.
- Una **pagina nuova** va in `src/*.tsx`, e il suo indirizzo in `src/lib/navigazione.ts` (con nome e
  icona in `src/lib/menu.ts`).
- Un **numero da tarare** va in `src/config.ts`, marcato PROVVISORIO.
- Ogni **testo** va dentro `t('…')`, con la traduzione in `src/lingue/en.ts`.
- Un **permesso CCP nuovo** va prima in `PERMESSI_IN_PROVA` (sezione 2.2).
- Mai automatizzare il gioco: niente clic simulati, niente lettura della memoria del client, niente
  macro.

Per cominciare sul proprio computer: README, sezione «Per sviluppatori».
