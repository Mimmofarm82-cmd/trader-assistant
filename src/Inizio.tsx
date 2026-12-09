import { useState } from 'react'
import { avviaGiro } from './GiroGuidato'
import CosaFareAdesso from './CosaFareAdesso'
import SpazioLavoro from './SpazioLavoro'
import Glossario from './Glossario'
import Guida, { leggiFatti } from './Guida'
import { GUIDE, type IdGuida } from './lib/guide'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { MENU } from './lib/menu'
import { aperturaVoce, modalitaDa, posizioneDa, versoPosizione, vociDi, type IdVoce, type Posizione } from './lib/navigazione'
import { t } from './lib/lingua'
import { CambiaModalita } from './Navigazione'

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
  // Le voci del menù da mostrare qui: quelle della modalità scelta (tranne Inizio), Personaggio e Impostazioni
  const imp = useImpostazioni() as unknown as Record<string, unknown>
  const modalita = modalitaDa(imp)
  const voci: { id: IdVoce; dove: Posizione }[] = [
    ...vociDi(modalita)
      .filter((v) => v.id !== 'inizio')
      .map((v) => ({ id: v.id, dove: aperturaVoce(v, imp) })),
    ...(['personaggio', 'impostazioni'] as const).map((g) => ({ id: g, dove: posizioneDa({ ...imp, gruppo: g }) })),
  ]
  return (
    <section className="inizio">
      <CosaFareAdesso />
      {/* Il riepilogo degli ordini ora è un pannello dello spazio di lavoro (c'è nella disposizione iniziale) */}
      <SpazioLavoro characterId={characterId} saldo={saldo} aggiornato={aggiornato} />
      <h2>{t('Cosa vuoi fare oggi?')}</h2>
      <p className="tenue piccolo">
        {t('Il programma è diviso in menù, uno per ogni attività. Scegline uno qui sotto o dal menù (a sinistra sul computer, in basso sul telefono): dentro ogni menù trovi le sue pagine.')}
      </p>
      <p className="tenue piccolo">
        {modalita === 'industria'
          ? t('Stai usando i menù dell’industria, ordinati come il lavoro: Oggi, Pianifica, Scorte e logistica, Produzione, Vendite, Mining e Risultati.')
          : t('Ti interessa soprattutto costruire? Con i menù dell’industria il programma segue il lavoro: risorse, piano, lavori, vendite e risultati. Le pagine sono le stesse.')}
      </p>
      <CambiaModalita />
      <ul className="inizio-menu">
        {voci.map(({ id, dove }) => ({ g: MENU[id], dove })).map(({ g, dove }) => (
          <li key={g.id}>
            <button className="inizio-voce" onClick={() => cambiaImpostazioni(versoPosizione(dove))}>
              <span className="inizio-icona" aria-hidden="true">
                {g.icona}
              </span>
              <span className="inizio-testo">
                <strong>{g.etichetta()}</strong>
                <span className="piccolo tenue">{g.descrizione()}</span>
                {(g.id === 'ordini' || g.id === 'vendite') && daFare > 0 && (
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
