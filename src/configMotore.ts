// Valori PROVVISORI del motore delle occasioni, riesportati da config.ts. Nessuna importazione:
// il motore e i suoi test li leggono senza caricare il resto del programma.

// Motore delle occasioni (V2): limiti di decisione e scenari, TUTTI PROVVISORI, da tarare con l'uso.
// Lo stile non aumenta la domanda ipotizzata: cambia solo i limiti. Le bande del flusso sono scenari
// di sensibilità (lento e rapido rispetto al riferimento), non intervalli statistici né probabilità.
export const MOTORE_OCCASIONI = {
  // giorniLenti: quanto può durare al massimo un giro (comprare e rivendere tutto) nello scenario lento.
  // 10/12/2026: da 5, 10 e 15 giorni a 2, 3 e 5: la merce non deve restare ferma sul mercato.
  politiche: {
    prudente: { margine: 0.08, ribasso: 0.08, giorniLenti: 2, quotaOggetto: 0.15, quotaGruppo: 0.35 },
    equilibrato: { margine: 0.05, ribasso: 0.05, giorniLenti: 3, quotaOggetto: 0.2, quotaGruppo: 0.45 },
    aggressivo: { margine: 0.03, ribasso: 0.03, giorniLenti: 5, quotaOggetto: 0.25, quotaGruppo: 0.5 },
  },
  // Solo oggetti che si scambiano spesso (10/12/2026): con pochi scambi al giorno un ordine resta fermo.
  frequenza: {
    scambiMinimi: 50, // compravendite al giorno nella regione (storico di CCP), come per i pezzi: il valore più basso fra media 30 giorni, media 7 giorni e mediana
    // Hub piccoli (10/12/2026, sera): se meno di `oggetti` oggetti arrivano a 50 scambi al giorno, la soglia scende
    // quanto basta a far entrare i `oggetti` più scambiati, mai sotto `scambiMinimiHubPiccoli`. A Dodixie solo 60
    // oggetti arrivavano a 50 e uscivano 2 occasioni, spesso nessuna; con 20 ne escono 10. A Jita resta 50.
    // Il controllo che il lotto si compri e rivenda entro 2, 3 o 5 giorni resta uguale.
    scambiMinimiHubPiccoli: 20,
    oggetti: 250,
  },
  // Da che lato si scambia (10/12/2026). Con una forbice larga il prezzo medio dei giorni dice quanti scambi
  // avvengono con i compratori (chi vende subito, che riempie il tuo ordine di acquisto) e quanti con i venditori:
  // se tutti si scambiano vicino al prezzo di vendita, nessuno vende al tuo prezzo di acquisto e l'ordine resta fermo.
  // Misura su Jita: in cima c'erano oggetti con acquisto a 504.400 ISK e scambi a 4,8 milioni. PROVVISORI.
  lati: {
    forbiceMinima: 0.25, // la stima vale solo con una forbice di almeno il 25% del prezzo di vendita: se è stretta, il prezzo che si muove nei giorni la confonde
    quotaMinima: 0.1, // almeno il 10% degli scambi dal lato del tuo ordine, altrimenti l'occasione è scartata
  },
  // Prezzi raggiunti (10/12/2026, sera). Con una forbice larga il tuo ordine si riempie solo se qualcuno scambia
  // davvero a quei prezzi: negli ultimi 7 giorni il prezzo più basso del giorno (storico di CCP) deve arrivare
  // vicino al tuo prezzo di acquisto, e il più alto vicino al tuo prezzo di vendita. Su Dodixie si proponeva
  // Magnetic Field Stabilizer II comprato a 451.200 ISK mentre da una settimana si scambiava fra 650.000 e
  // 830.000: la stima dei lati (qui sopra) diceva il 24% perché il prezzo di vendita in stazione era salito.
  // Con una forbice stretta non si usa: lì conta di più il prezzo che si muove da un giorno all'altro. PROVVISORI.
  raggiunti: {
    forbiceMinima: 0.1, // forbice di almeno il 10% del prezzo di vendita
    tolleranza: 0.25, // «vicino» = entro un quarto della forbice
    giorniMinimi: 2, // su 7, per ciascuno dei due prezzi
  },
  // Guadagno minimo (10/12/2026, sera): ISK al giorno nello scenario prudente, come parte del capitale per
  // oggetto (0,05%: 50.000 ISK al giorno con 100 M per oggetto). Sotto, l'occasione non vale il lavoro: su Dodixie
  // comparivano schede da 1 pezzo e 3.000 ISK al giorno. PROVVISORIO.
  // 10/12/2026, pomeriggio: con un tetto. Il lavoro di un ordine non cresce col capitale: con 2 miliardi
  // (400 M per oggetto) il minimo saliva a 200.000 ISK al giorno e a Dodixie non restava niente.
  profittoMinimo: { quota: 0.0005, massimo: 50_000 },
  // fattori del flusso: [lento, rapido] secondo la fiducia nei tuoi riempimenti
  // 06/12/2026: «bassa» da 0,25 a 0,5. Senza tuoi riempimenti lo scenario lento divideva per 4 un
  // flusso già prudente; resta il più cauto dei tre e la fiducia sale da sola con i tuoi dati.
  bande: { bassa: [0.5, 2], media: [0.6, 1.6], alta: [0.75, 1.3] } as Record<'bassa' | 'media' | 'alta', [number, number]>,
  quotaLiquida: 0.2, // parte del capitale che il piano lascia sempre libera (oltre al fondo nave)
  passiPiano: 100_000, // limite di calcolo della ricerca del piano
}
