import { t } from './lingua'

// Le spiegazioni del pulsante «?»: cosa mostra la scheda, come leggerla, cosa fare dopo.
// La chiave è «menù/scheda» (per Inizio solo «inizio»).
export const AIUTO: Record<string, () => string[]> = {
  oggi: () => [
    t('Cosa mostra: la cassa (saldo, fondo per la nave, quanto serve ancora al piano), cosa fare oggi per il piano che segui, i lavori pronti, cosa blocca la produzione e tutte le cose da fare.'),
    t('Come leggerla: confronto il piano con i lavori letti da CCP. «Adesso» vuol dire che il calendario prevede il passo ora; «In ritardo» che doveva già essere finito: allora conviene preparare un piano nuovo.'),
    t('Cosa fare: consegna i lavori pronti, avvia quelli previsti e metti in vendita quello che è consegnato. Il programma non tocca il gioco: ogni clic lo fai tu.'),
  ],
  inizio: () => [
    t('In cima c’è «Cosa fare adesso»: tutto quello che aspetta un tuo clic nel gioco, già pronto con prezzo e quantità. Il numero rosso sul menù Inizio dice quante cose sono urgenti.'),
    t('Questa pagina ti mostra tutti i menù: premi un riquadro per aprirlo.'),
    t('Sotto trovi le guide passo passo per ogni attività e il glossario con le parole di EVE spiegate semplici.'),
    t('Il pulsante «?» accanto alla spiegazione del menù è in ogni pagina: aprilo quando non sai come leggere qualcosa.'),
  ],
  'trading/stazione': () => [
    t('Cosa mostra: gli oggetti da comprare e rivendere nella stessa stazione, ordinati per profitto atteso, con le tue tasse già tolte.'),
    t('Come leggerla: il margine è il guadagno percentuale; il volume dice quanti pezzi si vendono al giorno; il rischio sale se il prezzo cambia tanto o se si vende poco.'),
    t('Cosa fare: scegli un oggetto, premi «Apri nel gioco», copia il prezzo e metti l’ordine di acquisto. Poi seguilo in «I miei ordini».'),
    t('🟢 vuol dire prezzi letti adesso dagli ordini di CCP; 📒 ti dice com’è andata le volte che hai già trattato quell’oggetto: se ci hai perso scende in classifica, se ci hai guadagnato sale.'),
  ],
  'trading/trasporto': () => [
    t('Cosa mostra: cosa comprare in un hub e portare in un altro per rivenderlo, tenendo conto del budget e della stiva della tua nave.'),
    t('Come leggerla: il carico consigliato riempie un viaggio; il profitto per salto ti dice se vale la strada. Sotto ci sono i singoli oggetti.'),
    t('Cosa fare: compra nell’hub di partenza, vola fino all’arrivo e vendi come hai scelto. Attenzione ai sistemi lowsec lungo la rotta.'),
  ],
  'trading/preferiti': () => [
    t('Cosa mostra: gli oggetti che segui, con prezzi e margine aggiornati.'),
    t('Come leggerla: ogni 5 minuti controllo i prezzi e ti avviso quando il margine supera la soglia che scegli, anche se sei in un’altra scheda.'),
    t('Cosa fare: aggiungi un oggetto scrivendone il nome qui o premendo ☆ su un’occasione.'),
  ],
  'trading/calcolatore': () => [
    t('Cosa mostra: quanto guadagni comprando e rivendendo un oggetto, con le tue tasse, e come si è mosso il suo prezzo negli ultimi 90 giorni.'),
    t('Come leggerla: scegli come compri e come vendi (con un ordine o subito): il conto cambia perché cambiano le commissioni.'),
    t('Cosa fare: usalo per controllare un’occasione prima di comprare, o per capire a che prezzo rivendere senza perdere.'),
  ],
  'trading/radar': () => [
    t('Cosa mostra: cambiamenti insoliti di prezzo, scambi, spread e concorrenza per la merce che hai, i tuoi ordini aperti e i preferiti.'),
    t('Come leggerla: ogni avviso dice il valore di adesso, il valore solito (mediana) e il periodo di confronto. «Non valutabile» vuol dire che i dati sono pochi o vecchi: meglio nessun avviso che uno inventato.'),
    t('Cosa fare: controlla nel gioco prima di decidere. Insolito non vuol dire truffa: può essere una notizia, una patch o un grosso compratore.'),
  ],
  'trading/strategie': () => [
    t('Cosa mostra: le tue regole per scegliere le occasioni, fatte di condizioni come «margine almeno 10%» o «rischio al massimo medio».'),
    t('Come leggerla: «Devono valere tutte» vuol dire E, «Basta che ne valga una» vuol dire O. Ogni occasione tenuta mostra quali condizioni ha passato.'),
    t('Cosa fare: crea una strategia, premi «Usa nelle occasioni» e rifai la ricerca. Puoi esportarla in un file e importarla su un altro computer.'),
  ],
  'trading/mercato': () => [
    t('Cosa mostra: i prodotti che si vendono di più nella regione dell’hub scelto, negli ultimi 30 giorni, con i dati di vendita veri di CCP.'),
    t('Come leggerla: «Pezzi venduti» mette in cima quello che si vende in grandi quantità; «ISK scambiati» quello che muove più soldi. La freccia dice se questa settimana si vende più o meno del solito.'),
    t('Cosa fare: scegli una categoria per vedere solo quella e premi «Grafico 30 giorni» per vedere vendite e prezzo giorno per giorno. Per decidere cosa comprare e rivendere usa Trading → Occasioni in stazione.'),
  ],
  'ordini/ordini': () => [
    t('Cosa mostra: i tuoi ordini aperti e se qualcuno ti ha superato. Controllo ogni 5 minuti.'),
    t('Gli acquisti (in azzurro) e le vendite (in verde) sono in due sezioni separate; con i pulsanti Tutti, Acquisto e Vendita ne vedi solo una. La barra di ogni ordine dice quanti pezzi sono già stati comprati o venduti.'),
    t('Come leggerla: «Superato» vuol dire che un altro ha un prezzo migliore; «In attesa dei 5 minuti» che hai cambiato il prezzo da poco e il gioco non ti fa ancora modificarlo.'),
    t('Cosa fare: segui la «Prossima azione»: apro la finestra nel gioco e copio il prezzo giusto, tu incolli e confermi.'),
  ],
  'ordini/contratti': () => [
    t('Cosa mostra: i tuoi contratti aperti e quelli chiusi di recente, con il confronto con i prezzi del mercato.'),
    t('Come leggerla: accanto a ogni contratto vedi quanto vale la merce al mercato, così capisci se il prezzo è buono. I contratti scaduti sono da sistemare.'),
    t('Cosa fare: accettare, annullare o ritirare un contratto lo fai tu nel gioco; prima di accettarne uno, controlla sempre cosa contiene.'),
  ],
  'industria/classifica': () => [
    t('Cosa mostra: gli oggetti che conviene costruire con le tue blueprint, le tue skill e la tua cassa, con il lotto (quanti run), la cassa che serve, l’utile e cosa limita il lotto; in ordine secondo l’obiettivo che scegli.'),
    t('Come leggerla: l’utile tiene conto di materiali, tasse e di quanto si vende davvero; per il T2 c’è anche il costo dell’invenzione, tentativi falliti compresi. Un dato che manca lo segnalo, non lo conto come zero.'),
    t('Cosa fare: premi un oggetto per aprirlo nel calcolatore di produzione e vedere la lista dei materiali.'),
  ],
  'industria/piano': () => [
    t('Cosa mostra: un piano con più lotti sulle stesse risorse: una cassa sola, le scorte dove costruisci, i tuoi blueprint, le linee di produzione e i laboratori, con il calendario dei lavori.'),
    t('Come leggerlo: ogni lotto ha cassa, utile e date; quelli rimasti fuori dicono perché. Il piano è il migliore tra quelli provati, non per forza il migliore possibile.'),
    t('Cosa fare: compra con la lista per Multibuy e avvia i lavori nel gioco come nel calendario. Se lo segui, qui vedi quali lavori hai già avviato.'),
  ],
  'industria/calcolatore': () => [
    t('Cosa mostra: i conti di un lotto con le run che scegli: materiali da comprare o da usare, alternative, tasse, cassa, tempi e utile; per il T2 anche copie, tentativi d’invenzione e rischio di restare senza.'),
    t('Come leggerla: «Da comprare» è la spesa che devi fare; il guadagno è già senza tasse e commissioni.'),
    t('Cosa fare: compra i materiali, avvia il lavoro nel gioco e seguilo in «Lavori in corso».'),
  ],
  'industria/lavori': () => [
    t('Cosa mostra: i tuoi lavori di industria in corso, quanto manca alla fine e quante linee hai libere.'),
    t('Come leggerla: quando un lavoro finisce ti avviso, anche se sei in un’altra scheda.'),
    t('Cosa fare: ritira il prodotto nel gioco e avvia subito un nuovo lavoro, così le linee non restano ferme.'),
  ],
  'industria/mappa': () => [
    t('Cosa mostra: per un materiale o un prodotto, da dove viene e a cosa serve (produzione, invenzione, raffinazione, compressione), dai dati statici di CCP.'),
    t('Come leggerla: un legame dice che una cosa serve a farne un’altra, non che i loro prezzi si muovano insieme. Le rese di raffinazione al 100% sono teoriche: accanto trovi la tua resa stimata.'),
    t('Cosa fare: tocca un oggetto per spostare il centro; con la simulazione vedi quanto cambiano i margini di produzione se il prezzo sale o scende.'),
  ],
  'mining/minerale': () => [
    t('Cosa mostra: quanto rende ogni roccia per m³ e all’ora, venduta grezza o raffinata con le tue skill.'),
    t('Come leggerla: scegli dove mini (highsec, lowsec, nullsec) e quanti m³ estrai in un’ora; in cima trovi cosa conviene minare adesso.'),
    t('Cosa fare: vai a minare la roccia migliore della tua zona. Poi guarda «Cosa farne» per decidere come venderla.'),
  ],
  'mining/mining': () => [
    t('Cosa mostra: quanto hai estratto negli ultimi 30 giorni e quanto vale oggi.'),
    t('Come leggerla: le colonne mostrano i m³ di ogni giorno; per ogni roccia ti dico se conviene venderla grezza o raffinarla.'),
    t('Cosa fare: scrivi la resa base e la tassa della struttura dove raffini, così i conti sono giusti per te.'),
  ],
  'mining/cosafarne': () => [
    t('Cosa mostra: le rocce e i materiali che hai negli hangar e la cosa migliore da farne.'),
    t('Come leggerla: prima rocce grezze o raffinate, poi a cosa servono i materiali, infine cosa puoi costruirci guadagnando di più che vendendoli.'),
    t('Cosa fare: vendi, raffina o costruisci come ti consiglio; le quantità da costruire sono limitate a quanto si vende in 14 giorni.'),
  ],
  'risultati/profitti': () => [
    t('Cosa mostra: il guadagno vero di ogni vendita, abbinata a quando avevi comprato, con tasse e commissioni.'),
    t('Come leggerla: verde è guadagno, rosso è perdita. Il totale cresce man mano che vendi.'),
    t('Cosa fare: aprila almeno una volta al mese, perché CCP conserva solo le compravendite recenti e io le salvo in questo browser.'),
  ],
  'risultati/lotti': () => [
    t('Cosa mostra: ogni acquisto come un lotto, con le sue vendite parziali, il costo attribuito, le tasse e il risultato. Il metodo è FIFO: si vendono prima i pezzi comprati per primi.'),
    t('Come leggerla: l’utile realizzato conta solo ciò che hai già venduto; la merce rimasta è separata, valutata a costo e al prezzo che offrono adesso i compratori.'),
    t('Cosa fare: se vendi oggetti estratti, prodotti o ricevuti in dono, indica da dove arrivano: così non sembrano guadagni di trading. Puoi scaricare il dettaglio per Excel.'),
  ],
  'risultati/statistiche': () => [
    t('Cosa mostra: l’andamento settimana per settimana, quanto spendi in tasse e gli oggetti migliori e peggiori.'),
    t('Come leggerla: gli oggetti su cui perdi sono quelli da smettere di trattare.'),
    t('Cosa fare: puoi scaricare tutti i dati per Excel.'),
  ],
  'risultati/traguardi': () => [
    t('Cosa mostra: il tuo obiettivo, come cresce il portafoglio e i record e traguardi che hai raggiunto.'),
    t('Come leggerla: la barra ti dice quanto manca all’obiettivo; dopo qualche giorno di vendite in attivo stimo anche quando ci arriverai.'),
    t('Cosa fare: scegli un obiettivo in milioni di ISK; se non sai quale, parti dal doppio di quello che hai oggi.'),
  ],
  'risultati/crescita': () => [
    t('Cosa mostra: dove arrivi con il tuo patrimonio di trading se tieni un certo ritmo, quando raggiungi l’obiettivo e se sei in linea con il piano.'),
    t('Come leggerla: il rendimento è un’ipotesi. Quello consigliato viene dai tuoi risultati veri, quando ce ne sono abbastanza, altrimenti dalla fase in cui sei. La linea dice dove dovresti essere, i punti dove sei davvero.'),
    t('Cosa fare: scegli l’obiettivo, premi «Usa i valori consigliati» e «Avvia il piano». Poi segui i consigli della fase: quanti oggetti tenere, che profilo usare e quali skill allenare.'),
  ],
  'personaggio/profilo': () => [
    t('Cosa mostra: la tua base, il tuo hub preferito, gli standing e le skill che contano per il commercio.'),
    t('Come leggerla: la base serve all’industria per i costi del sistema; l’hub preferito è quello che uso nelle altre pagine (lo vedi in alto).'),
    t('Cosa fare: salva la base e l’hub una volta sola: valgono per tutto il programma.'),
  ],
  'personaggio/piano': () => [
    t('Cosa mostra: quali skill allenare per l’attività che scegli e in che ordine.'),
    t('Come leggerla: «Il consiglio» è la prossima skill che ti fa guadagnare di più; sotto ci sono tutte le skill dell’attività e in fondo la tua coda di allenamento.'),
    t('Cosa fare: aggiungi la skill consigliata alla coda nel gioco.'),
  ],
  'patrimonio/magazzino': () => [
    t('Cosa mostra: cosa hai nelle stazioni e nelle strutture, quanto vale e quale merce è ferma, cioè non è in vendita.'),
    t('Come leggerla: la merce già nel tuo hub si vende subito; quella altrove va portata lì o venduta sul posto.'),
    t('Cosa fare: metti in vendita la merce ferma più preziosa: sono ISK che non lavorano.'),
  ],
  'ordini/rivendere': () => [
    t('Cosa mostra: la merce comprata con i tuoi ordini di acquisto, da rimettere in vendita. Il numero sul menù dice quanti riempimenti non hai ancora visto.'),
    t('Cosa fare: premi «Prepara la vendita»: copio il prezzo e ti dico la rotta fino alla stazione d’acquisto. Mettere in vendita lo fai tu nel gioco.'),
  ],
  'patrimonio/capitale': () => [
    t('Cosa mostra: il saldo liquido, il fondo che proteggi per nave e fitting, gli ISK fermi negli ordini di acquisto e la merce non venduta al prezzo pagato.'),
    t('Come leggerla: il «Capitale spendibile» è quanto puoi usare per nuovi acquisti; il prezzo a cui speri di vendere la merce non conta come capitale.'),
    t('Cosa fare: scrivi il fondo da proteggere; per dividere il capitale fra le occasioni usa «Come dividere il budget» in Trading → Occasioni in stazione.'),
  ],
  'patrimonio/liquidazione': () => [
    t('Cosa mostra: quanto incasseresti vendendo subito la merce rimasta ai compratori veri, e un piano per liberare gli ISK fermi.'),
    t('Come leggerla: consumo gli ordini di acquisto dal migliore al peggiore, dopo la tassa di vendita; i pezzi senza compratori raggiungibili sono indicati a parte.'),
    t('Cosa fare: scegli per ogni oggetto se mantenere, cambiare prezzo o vendere; vendere lo fai tu nel gioco.'),
  ],
  'risultati/previsioni': () => [
    t('Cosa mostra: le previsioni del programma confrontate con quello che è successo davvero, e cosa ha imparato dai tuoi riempimenti.'),
    t('Come leggerla: più previsioni vengono confrontate, più l’affidabilità sale; con pochi dati resta bassa.'),
    t('Cosa fare: niente di speciale: continua a usare il programma, le stime si tarano da sole.'),
  ],
  'risultati/orari': () => [
    t('Cosa mostra: i giorni e le ore in cui vendi di più, dallo storico salvato.'),
    t('Come leggerla: più il riquadro è pieno, più hai incassato in quella fascia; le tre fasce migliori hanno il bordo.'),
    t('Cosa fare: sistema gli ordini poco prima delle tue fasce migliori; puoi farti avvisare quando iniziano.'),
  ],
  impostazioni: () => [
    t('Cosa mostra: suoni e notifiche per tutto il programma, la copia di sicurezza, lo spazio nel browser e l’aiuto.'),
    t('Cosa fare: accendi le notifiche una volta sola e fai ogni tanto una copia di sicurezza.'),
  ],
}
