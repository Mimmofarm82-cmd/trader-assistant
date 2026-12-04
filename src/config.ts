// Valori di configurazione. Le tasse sono quelle note a fine 2025
// (wiki EVE University): PROVVISORIE, da ricontrollare se CCP le cambia.

export const TASSE = {
  venditaBase: 0.075, // sales tax base
  riduzioneAccounting: 0.11, // -11% della tassa per ogni livello di Accounting
  brokerBase: 0.03, // broker fee base nelle stazioni NPC
  riduzioneBrokerRelations: 0.003, // -0,3 punti per livello di Broker Relations
}

// Nel gioco, dopo aver cambiato il prezzo di un ordine, bisogna aspettare
// 5 minuti prima di poterlo cambiare di nuovo.
export const ATTESA_MODIFICA_MS = 5 * 60_000

export const SKILL = {
  accounting: 16622,
  brokerRelations: 3446,
}

export interface Hub {
  nome: string
  stazione: number
  regione: number
}

export const HUB: Hub[] = [
  { nome: 'Jita', stazione: 60003760, regione: 10000002 },
  { nome: 'Amarr', stazione: 60008494, regione: 10000043 },
  { nome: 'Dodixie', stazione: 60011866, regione: 10000032 },
  { nome: 'Rens', stazione: 60004588, regione: 10000030 },
  { nome: 'Hek', stazione: 60005686, regione: 10000042 },
]

export const RICERCA = {
  quotaMercato: 0.05, // parte del volume giornaliero che puoi ragionevolmente prenderti
  margineMinimo: 0.04, // sotto il 4% netto non vale la fatica
  margineMassimo: 0.6, // sopra il 60% di solito è un prezzo-trappola o un mercato morto
  ordiniMinimiPerLato: 3, // servono acquirenti e venditori attivi
  volumeMinimoGiornaliero: 20, // pezzi al giorno, media 30 giorni
  candidatiDaVerificare: 300, // quanti oggetti controllare con lo storico vendite
  quanti: 10,
  riserva: 30, // ne preparo di più, così se ne nascondi uno sale il successivo

  // Filtri contro gli oggetti da evento, legacy o fuori produzione
  giorniAttiviMinimi: 25, // scambiato in almeno 25 degli ultimi 30 giorni
  storiaMinimaGiorni: 60, // sul mercato da almeno 2 mesi (niente novità da evento)
  // Rami del mercato esclusi (nome di un gruppo in qualsiasi punto del percorso).
  // «Trade Goods» contiene soprattutto merci da evento, missioni e oggetti legacy.
  gruppiEsclusi: ['Special Edition Assets', 'Apparel', 'Ship SKINs', 'Personalization', 'Trade Goods'],
  // Ogni quanto rifare la ricerca da sola. I prezzi di CCP cambiano ogni 5 minuti,
  // il riassunto di Fuzzwork più lentamente: 10 minuti è un buon compromesso.
  aggiornaOgniMinuti: 10,
}
