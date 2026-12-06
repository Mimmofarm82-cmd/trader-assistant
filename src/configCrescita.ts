// Piano di crescita: valori consigliati, TUTTI PROVVISORI, riesportati da config.ts.
// Nessuna importazione: li leggono anche i test. Sono ipotesi di partenza da correggere con i tuoi
// risultati veri, non rendimenti promessi. Il trading di EVE non ha un rendimento garantito.

export type FaseCrescita = 'fondamenta' | 'crescita' | 'scala'

export interface ParametriFase {
  fino: number // patrimonio (ISK) fino a cui vale la fase; l'ultima non ha limite
  rendimentoGiorno: number // rendimento netto per giorno di trading, sul patrimonio di trading
  oggetti: [number, number] // quanti oggetti diversi tenere in gioco
  profilo: 'prudente' | 'equilibrato' | 'aggressivo' // limiti di rischio consigliati nelle Occasioni
  reinvesti: number // parte del profitto da rimettere in gioco
  // Skill consigliate a questa fase: chiave di SKILL in config.ts e livello minimo
  skill: { chiave: 'accounting' | 'brokerRelations' | 'advancedBrokerRelations' | 'trade' | 'retail' | 'wholesale' | 'tycoon'; livello: number }[]
}

export const CRESCITA = {
  fasi: {
    // Pochi ISK: i costi fissi pesano, conta abbassare le tasse e non disperdere il capitale
    fondamenta: {
      fino: 100_000_000,
      rendimentoGiorno: 0.008,
      oggetti: [4, 8],
      profilo: 'prudente',
      reinvesti: 1,
      skill: [
        { chiave: 'accounting', livello: 4 },
        { chiave: 'brokerRelations', livello: 4 },
        { chiave: 'trade', livello: 4 },
        { chiave: 'retail', livello: 2 },
      ],
    },
    // Capitale medio: più oggetti in parallelo, servono più ordini e commissioni basse sulle modifiche
    crescita: {
      fino: 1_000_000_000,
      rendimentoGiorno: 0.005,
      oggetti: [8, 15],
      profilo: 'equilibrato',
      reinvesti: 0.9,
      skill: [
        { chiave: 'accounting', livello: 5 },
        { chiave: 'brokerRelations', livello: 5 },
        { chiave: 'advancedBrokerRelations', livello: 4 },
        { chiave: 'retail', livello: 4 },
        { chiave: 'wholesale', livello: 2 },
      ],
    },
    // Tanti ISK: il mercato di un oggetto non regge lotti enormi, il rendimento in % scende
    scala: {
      fino: Infinity,
      rendimentoGiorno: 0.0025,
      oggetti: [15, 30],
      profilo: 'equilibrato',
      reinvesti: 0.8,
      skill: [
        { chiave: 'advancedBrokerRelations', livello: 5 },
        { chiave: 'wholesale', livello: 4 },
        { chiave: 'tycoon', livello: 1 },
      ],
    },
  } satisfies Record<FaseCrescita, ParametriFase>,
  giorniSettimana: 5, // giorni in cui segui gli ordini
  settimaneMassime: 260, // oltre 5 anni la proiezione non ha senso
  // Rendimento letto dai tuoi dati: servono abbastanza giorni e vendite, e lo uso con prudenza
  giorniDatiMinimi: 14,
  venditeMinime: 10,
  prudenzaDati: 0.8, // uso l'80% del rendimento che hai avuto davvero
  // «In linea» se il patrimonio di oggi è entro questa distanza da quello atteso
  tolleranza: 0.1,
}
