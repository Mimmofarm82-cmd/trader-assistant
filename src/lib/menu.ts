// Etichette, icone e descrizioni dei menù e delle loro pagine. L'ordine e gli indirizzi stanno in navigazione.ts.
import { t } from './lingua'
import { PAGINE, vociDi, voceDi, type Gruppo, type IdVoce, type Modalita, type Posizione, type Voce } from './navigazione'

export interface VoceMenu {
  id: IdVoce
  icona: string
  etichetta: () => string
  descrizione: () => string
}

export interface VocePagina {
  id: string
  icona: string
  etichetta: () => string
}

export const MENU: Record<IdVoce, VoceMenu> = {
  inizio: {
    id: 'inizio',
    icona: '🏠',
    etichetta: () => t('Inizio'),
    descrizione: () => t('Cosa fare adesso, il tuo spazio di lavoro, le guide e il glossario.'),
  },
  oggi: {
    id: 'oggi',
    icona: '📅',
    etichetta: () => t('Oggi'),
    descrizione: () => t('Il piano che segui, le cose da fare nel gioco, i lavori pronti, cosa blocca la produzione e la cassa.'),
  },
  pianifica: {
    id: 'pianifica',
    icona: '🧭',
    etichetta: () => t('Pianifica'),
    descrizione: () => t('Cosa conviene costruire, i conti di un lotto con le alternative, il piano di più lotti e la mappa dei materiali.'),
  },
  scorte: {
    id: 'scorte',
    icona: '📦',
    etichetta: () => t('Scorte e logistica'),
    descrizione: () => t('Cosa hai nei magazzini e dove, quanti ISK puoi usare davvero e i contratti.'),
  },
  produzione: {
    id: 'produzione',
    icona: '🏭',
    etichetta: () => t('Produzione'),
    descrizione: () => t('I lavori di produzione, copia, ricerca e invenzione: quanto manca e quali sono pronti da consegnare.'),
  },
  vendite: {
    id: 'vendite',
    icona: '🛒',
    etichetta: () => t('Vendite'),
    descrizione: () => t('I tuoi ordini, la merce da rivendere, come liberare ISK vendendo le scorte e l’analisi del mercato.'),
  },
  trading: {
    id: 'trading',
    icona: '💹',
    etichetta: () => t('Trading'),
    descrizione: () => t('Trova cosa comprare e rivendere, studia il mercato, segui i preferiti e prova le tue strategie.'),
  },
  ordini: {
    id: 'ordini',
    icona: '📋',
    etichetta: () => t('I miei ordini'),
    descrizione: () => t('Gli ordini aperti, la merce comprata da rivendere e i contratti: ti avviso quando qualcuno ti supera.'),
  },
  patrimonio: {
    id: 'patrimonio',
    icona: '🏦',
    etichetta: () => t('Patrimonio'),
    descrizione: () => t('Quanti ISK puoi usare davvero, cosa hai nei magazzini e quanto incasseresti vendendo adesso.'),
  },
  mining: {
    id: 'mining',
    icona: '⛏️',
    etichetta: () => t('Mining'),
    descrizione: () => t('Cosa conviene minare, quanto hai raccolto e se vendere il minerale grezzo, raffinarlo o usarlo per produrre.'),
  },
  industria: {
    id: 'industria',
    icona: '🏭',
    etichetta: () => t('Industria'),
    descrizione: () => t('Cosa conviene costruire, i conti di una produzione, i lavori in corso e la mappa dei materiali.'),
  },
  risultati: {
    id: 'risultati',
    icona: '📈',
    etichetta: () => t('Risultati'),
    descrizione: () => t('Quanto hai guadagnato davvero, i lotti, le statistiche, le previsioni messe alla prova e i traguardi.'),
  },
  personaggio: {
    id: 'personaggio',
    icona: '👤',
    etichetta: () => t('Personaggio'),
    descrizione: () => t('Base, hub, skill, standing e il piano per allenare le skill che ti servono.'),
  },
  impostazioni: {
    id: 'impostazioni',
    icona: '⚙️',
    etichetta: () => t('Impostazioni'),
    descrizione: () => t('Suoni e notifiche, copia di sicurezza, spazio nel browser e aiuto.'),
  },
}

const P = (id: string, icona: string, etichetta: () => string): VocePagina => ({ id, icona, etichetta })

export const PAGINE_MENU: Record<Gruppo, VocePagina[]> = {
  inizio: [],
  oggi: [],
  trading: [
    P('stazione', '🏪', () => t('Occasioni in stazione')),
    P('mercato', '📊', () => t('Analisi del mercato')),
    P('trasporto', '🚚', () => t('Tra due hub')),
    P('preferiti', '⭐', () => t('Preferiti')),
    P('radar', '📡', () => t('Radar del mercato')),
    P('calcolatore', '🧮', () => t('Calcolatore prezzi')),
    P('strategie', '🎯', () => t('Strategie')),
  ],
  ordini: [
    P('ordini', '📋', () => t('Ordini')),
    P('rivendere', '📥', () => t('Da rivendere')),
    P('contratti', '📜', () => t('Contratti')),
  ],
  patrimonio: [
    P('capitale', '💼', () => t('Capitale disponibile')),
    P('magazzino', '📦', () => t('Magazzino')),
    P('liquidazione', '💧', () => t('Piano di liquidazione')),
  ],
  mining: [
    P('minerale', '💎', () => t('Cosa minare')),
    P('mining', '⛏️', () => t('Il mio raccolto')),
    P('cosafarne', '⚗️', () => t('Vendere, raffinare o produrre')),
  ],
  industria: [
    P('classifica', '🏆', () => t('Cosa costruire')),
    P('piano', '🗓️', () => t('Piano di produzione')),
    P('calcolatore', '🧮', () => t('Calcolatore produzione')),
    P('lavori', '⏳', () => t('Lavori in corso')),
    P('mappa', '🗺️', () => t('Mappa economica')),
  ],
  risultati: [
    P('profitti', '💰', () => t('Profitti')),
    P('lotti', '📒', () => t('Lotti')),
    P('statistiche', '📊', () => t('Statistiche')),
    P('previsioni', '🔮', () => t('Previsioni contro realtà')),
    P('orari', '🕐', () => t('Orari migliori')),
    P('traguardi', '🏅', () => t('Traguardi')),
    P('crescita', '🚀', () => t('Piano di crescita')),
  ],
  personaggio: [P('profilo', '🪪', () => t('Profilo e skill')), P('piano', '🎯', () => t('Piano skill'))],
  impostazioni: [],
}

// Le pagine con etichetta devono essere esattamente quelle di navigazione.ts
for (const g of Object.keys(PAGINE) as Gruppo[])
  if (PAGINE_MENU[g].map((p) => p.id).join() !== PAGINE[g].join()) throw new Error(`Menù ${g}: pagine diverse da navigazione.ts`)

/** Icona e nome di una pagina (null per i menù di una pagina sola). */
export const voceDiPagina = (p: Posizione): VocePagina | null => PAGINE_MENU[p.gruppo].find((x) => x.id === p.pagina) ?? null

/** «Dentro: A, B e C.» per il giro dei menù. */
export function testoDentro(v: Voce): string {
  const nomi = v.pagine.flatMap((p) => voceDiPagina(p)?.etichetta() ?? [])
  if (nomi.length < 2) return ''
  const elenco = nomi.length === 1 ? nomi[0] : `${nomi.slice(0, -1).join(', ')} ${t('e')} ${nomi[nomi.length - 1]}`
  return t('Dentro: {elenco}.', { elenco })
}

/** La voce che fa da titolo alla pagina: quella del menù che la contiene, se no il suo menù. */
export const titoloDi = (m: Modalita, p: Posizione): VoceMenu => MENU[voceDi(m, p)?.id ?? p.gruppo]

/** Nome di una pagina, per esempio «Trading → Radar del mercato» (in modalità Industria «Vendite → Analisi del mercato»). */
export function nomePagina(m: Modalita, p: Posizione): string {
  const titolo = titoloDi(m, p)
  const v = voceDi(m, p)
  const pagina = voceDiPagina(p)
  // Una voce di una pagina sola (Produzione → Lavori in corso) dice anche la pagina
  return pagina && (!v || v.pagine.length > 1 || v.id !== p.gruppo) ? `${titolo.etichetta()} → ${pagina.etichetta()}` : titolo.etichetta()
}

/** Le voci del menù principale di una modalità, con etichetta e icona. */
export const vociMenu = (m: Modalita): { voce: Voce; menu: VoceMenu }[] => vociDi(m).map((voce) => ({ voce, menu: MENU[voce.id] }))
