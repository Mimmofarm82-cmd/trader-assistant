import Guida from './Guida'
import { cambiaImpostazioni, type Gruppo } from './lib/impostazioni'
import { t } from './lib/lingua'

export interface VoceMenu {
  id: Gruppo
  icona: string
  etichetta: string
  descrizione: () => string
}

// Menù principali, divisi per cosa vuoi fare. La descrizione compare sotto il menù e nella pagina Inizio.
export const GRUPPI: VoceMenu[] = [
  { id: 'inizio', icona: '🏠', etichetta: 'Inizio', descrizione: () => t('Da qui scegli cosa fare; la guida ti accompagna nei primi passi.') },
  {
    id: 'commercio',
    icona: '💰',
    etichetta: 'Commercio',
    descrizione: () => t('Trova cosa comprare e rivendere: nella stessa stazione o portandolo da un hub all’altro.'),
  },
  {
    id: 'ordini',
    icona: '📋',
    etichetta: 'I miei ordini',
    descrizione: () => t('Controlla gli ordini aperti e i contratti: ti avviso quando qualcuno ti supera.'),
  },
  {
    id: 'industria',
    icona: '🏭',
    etichetta: 'Industria',
    descrizione: () => t('Scopri cosa conviene costruire, fai i conti di una produzione e segui i lavori in corso.'),
  },
  {
    id: 'mining',
    icona: '⛏️',
    etichetta: 'Mining',
    descrizione: () => t('Cosa conviene minare, quanto hai estratto e se vendere il minerale grezzo, raffinato o usarlo per costruire.'),
  },
  {
    id: 'risultati',
    icona: '📈',
    etichetta: 'Risultati',
    descrizione: () => t('Quanto hai guadagnato davvero, le statistiche delle vendite e i traguardi raggiunti.'),
  },
  {
    id: 'personaggio',
    icona: '👤',
    etichetta: 'Personaggio',
    descrizione: () => t('Le tue skill, il piano per allenarle e cosa hai nei magazzini.'),
  },
]

function guidaIniziata(): boolean {
  try {
    return JSON.parse(localStorage.getItem('ta.guida') ?? '[]').length > 0
  } catch {
    return false
  }
}

export default function Inizio({ daFare }: { daFare: number }) {
  return (
    <section className="inizio">
      <h2>{t('Cosa vuoi fare oggi?')}</h2>
      <p className="tenue piccolo">
        {t('Il programma è diviso in menù, uno per ogni attività. Scegline uno qui sotto o dalla barra in alto: dentro ogni menù trovi le schede più piccole.')}
      </p>
      <ul className="inizio-menu">
        {GRUPPI.filter((g) => g.id !== 'inizio').map((g) => (
          <li key={g.id}>
            <button className="inizio-voce" onClick={() => cambiaImpostazioni({ gruppo: g.id })}>
              <span className="inizio-icona" aria-hidden="true">
                {g.icona}
              </span>
              <span className="inizio-testo">
                <strong>{t(g.etichetta)}</strong>
                <span className="piccolo tenue">{g.descrizione()}</span>
                {g.id === 'ordini' && daFare > 0 && (
                  <span className="piccolo negativo">{t('{n} da sistemare', { n: daFare })}</span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <details className="pannello blocco inizio-guida" open={!guidaIniziata()}>
        <summary>
          <span aria-hidden="true">🧭</span> {t('Guida per chi inizia lo station trading')}
        </summary>
        <Guida />
      </details>
    </section>
  )
}
