import { useState } from 'react'
import { avviaGiro } from './GiroGuidato'
import CosaFareAdesso from './CosaFareAdesso'
import SpazioLavoro from './SpazioLavoro'
import Glossario from './Glossario'
import Guida, { leggiFatti } from './Guida'
import { GUIDE, type IdGuida } from './lib/guide'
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
    id: 'mercato',
    icona: '📊',
    etichetta: 'Statistiche mercato',
    descrizione: () => t('I prodotti che si vendono di più in ogni hub: per pezzi, per ISK e per categoria, con il grafico degli ultimi 30 giorni.'),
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

function guideIniziate(): boolean {
  return GUIDE.some((g) => leggiFatti(g.chiave).length > 0)
}

export default function Inizio({
  daFare,
  characterId,
  saldo,
  aggiornato,
}: {
  daFare: number
  characterId: number
  saldo: number | null
  aggiornato: Date | null
}) {
  const [guida, setGuida] = useState<IdGuida>('trading')
  const [, setVersione] = useState(0) // ridisegna i conteggi quando segni un passo
  const [guideAperte] = useState(() => !guideIniziate()) // aperte alla prima visita
  return (
    <section className="inizio">
      <CosaFareAdesso />
      {/* Il riepilogo degli ordini ora è un pannello dello spazio di lavoro (c'è nella disposizione iniziale) */}
      <SpazioLavoro characterId={characterId} saldo={saldo} aggiornato={aggiornato} />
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
      <div className="azioni">
        <button onClick={avviaGiro}>
          <span aria-hidden="true">🧭</span> {t('Fai il giro dei menù')}
        </button>
      </div>

      <details className="pannello blocco inizio-sezione" open={guideAperte}>
        <summary>
          <span aria-hidden="true">📚</span> {t('Guide passo passo')}
        </summary>
        <p className="tenue piccolo">{t('Scegli l’attività: ogni guida ti porta dal primo passo al primo guadagno.')}</p>
        <div className="schede piccole sottoschede" role="tablist" aria-label={t('Guide passo passo')}>
          {GUIDE.map((g) => {
            const fatti = leggiFatti(g.chiave).filter((id) => g.passi.some((p) => p.id === id)).length
            return (
              <button
                key={g.id}
                role="tab"
                aria-selected={guida === g.id}
                className={guida === g.id ? 'attiva' : ''}
                onClick={() => setGuida(g.id)}
              >
                <span className="icona-menu" aria-hidden="true">
                  {g.icona}
                </span>
                {g.nome()}
                <span className="piccolo tenue"> {fatti}/{g.passi.length}</span>
              </button>
            )
          })}
        </div>
        <Guida id={guida} onCambia={() => setVersione((v) => v + 1)} />
      </details>

      <details className="pannello blocco inizio-sezione">
        <summary>
          <span aria-hidden="true">📖</span> {t('Glossario')}
        </summary>
        <Glossario />
      </details>
    </section>
  )
}
