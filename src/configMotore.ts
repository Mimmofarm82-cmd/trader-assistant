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
  // (Il prezzo più basso e più alto del giorno nello storico di CCP non sono gli estremi veri degli scambi:
  // non servono a dire se il tuo prezzo si riempie.)
  frequenza: {
    scambiMinimi: 50, // compravendite al giorno nella regione (storico di CCP), come per i pezzi: il valore più basso fra media 30 giorni, media 7 giorni e mediana
  },
  // Da che lato si scambia (10/12/2026). Con una forbice larga il prezzo medio dei giorni dice quanti scambi
  // avvengono con i compratori (chi vende subito, che riempie il tuo ordine di acquisto) e quanti con i venditori:
  // se tutti si scambiano vicino al prezzo di vendita, nessuno vende al tuo prezzo di acquisto e l'ordine resta fermo.
  // Misura su Jita: in cima c'erano oggetti con acquisto a 504.400 ISK e scambi a 4,8 milioni. PROVVISORI.
  lati: {
    forbiceMinima: 0.25, // la stima vale solo con una forbice di almeno il 25% del prezzo di vendita: se è stretta, il prezzo che si muove nei giorni la confonde
    quotaMinima: 0.1, // almeno il 10% degli scambi dal lato del tuo ordine, altrimenti l'occasione è scartata
  },
  // fattori del flusso: [lento, rapido] secondo la fiducia nei tuoi riempimenti
  // 06/12/2026: «bassa» da 0,25 a 0,5. Senza tuoi riempimenti lo scenario lento divideva per 4 un
  // flusso già prudente; resta il più cauto dei tre e la fiducia sale da sola con i tuoi dati.
  bande: { bassa: [0.5, 2], media: [0.6, 1.6], alta: [0.75, 1.3] } as Record<'bassa' | 'media' | 'alta', [number, number]>,
  quotaLiquida: 0.2, // parte del capitale che il piano lascia sempre libera (oltre al fondo nave)
  passiPiano: 100_000, // limite di calcolo della ricerca del piano
}
