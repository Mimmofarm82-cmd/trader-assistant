import { useCallback, useEffect, useState } from 'react'
import { HUB } from './config'
import { caricaContratti, confrontoPrezzo, nomeTipo, type Contratti as Dati, type Contratto, type Situazione } from './lib/contratti'
import { formattaBreve as breve, formattaData, formattaIsk, formattaNumero } from './lib/esi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'
import { mancano } from './lib/lavori'
import Rotta from './Rotta'

const SITUAZIONE: Record<Situazione, { testo: () => string; classe: string }> = {
  aperto: { testo: () => '⏳ ' + t('In attesa'), classe: '' },
  scaduto: { testo: () => '⚠ ' + t('Scaduto'), classe: 'negativo' },
  'in-viaggio': { testo: () => '🚚 ' + t('In viaggio'), classe: '' },
  concluso: { testo: () => '✔ ' + t('Concluso'), classe: 'stato-ok' },
  annullato: { testo: () => '✖ ' + t('Annullato o rifiutato'), classe: 'tenue' },
  fallito: { testo: () => '✖ ' + t('Fallito'), classe: 'negativo' },
}

export default function Contratti({ characterId }: { characterId: number }) {
  const imp = useImpostazioni()
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  const [dati, setDati] = useState<Dati | null | undefined>(undefined) // null = manca il permesso
  const [errore, setErrore] = useState<string | null>(null)
  const [caricamento, setCaricamento] = useState(false)

  const carica = useCallback(async () => {
    setCaricamento(true)
    try {
      setDati(await caricaContratti(characterId, hub))
      setErrore(null)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCaricamento(false)
    }
  }, [characterId, hub])

  useEffect(() => {
    carica()
  }, [carica])

  return (
    <section className="contratti">
      <div className="ordini-testata">
        <h2>{t('I miei contratti')}</h2>
        <button onClick={carica} disabled={caricamento || dati === null}>
          {caricamento ? t('Aggiorno…') : t('Aggiorna')}
        </button>
      </div>
      <p className="tenue piccolo">
        {t(
          'I contratti degli ultimi 30 giorni che hai aperto, ricevuto o accettato: scambi di oggetti, trasporti e aste. Per quelli aperti ti dico quanto vale la merce a confronto con il prezzo.',
        )}
      </p>
      <div className="filtri">
        <label>
          <span className="etichetta">{t('Prezzi di')}</span>
          <select value={imp.hubIndice} onChange={(e) => cambiaImpostazioni({ hubIndice: Number(e.target.value) })}>
            {HUB.map((h, i) => (
              <option key={h.stazione} value={i}>
                {h.nome}
              </option>
            ))}
          </select>
        </label>
      </div>

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {dati === undefined && !errore && <p className="tenue">{t('Calcolo…')}</p>}
      {dati === null && (
        <p>
          <b>{t('Per vedere i contratti esci e rifai il login una volta: il programma chiede un permesso nuovo, solo per leggerli.')}</b>
        </p>
      )}

      {dati && (
        <>
          <div className="riepilogo">
            <div className="riquadro">
              <div className="etichetta">{t('Aperti o in viaggio')}</div>
              <div className="valore">{dati.attivi.filter((c) => c.situazione !== 'scaduto').length}</div>
            </div>
            <div className={`riquadro ${dati.attivi.some((c) => c.situazione === 'scaduto') ? 'allarme' : ''}`}>
              <div className="etichetta">{t('Scaduti da sistemare')}</div>
              <div className="valore">{dati.attivi.filter((c) => c.situazione === 'scaduto').length}</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('ISK in attesa (miei in vendita)')}</div>
              <div className="valore">
                {breve(
                  dati.attivi
                    .filter((c) => c.mio && c.situazione === 'aperto' && c.tipo === 'item_exchange')
                    .reduce((s, c) => s + c.prezzo, 0),
                )}{' '}
                ISK
              </div>
            </div>
          </div>

          <div className="pannello blocco">
            <h3>{t('Aperti')}</h3>
            {dati.attivi.length === 0 ? (
              <p className="tenue">{t('Nessun contratto aperto.')}</p>
            ) : (
              <ul className="elenco preferiti-elenco">
                {dati.attivi.map((c) => (
                  <Voce key={c.id} c={c} hub={hub.nome} />
                ))}
              </ul>
            )}
          </div>

          <div className="pannello blocco">
            <h3>{t('Chiusi di recente')}</h3>
            {dati.chiusi.length === 0 ? (
              <p className="tenue">{t('Nessun contratto chiuso negli ultimi 30 giorni.')}</p>
            ) : (
              <ul className="elenco preferiti-elenco">
                {dati.chiusi.map((c) => (
                  <Voce key={c.id} c={c} hub={hub.nome} />
                ))}
              </ul>
            )}
          </div>
          <p className="tenue piccolo">
            {t('Accettare, annullare o ritirare un contratto lo fai tu nel gioco. CCP aggiorna questi dati ogni 5 minuti circa.')}
          </p>
        </>
      )}
    </section>
  )
}

function Voce({ c, hub }: { c: Contratto; hub: string }) {
  const s = SITUAZIONE[c.situazione]
  const prezzo = confrontoPrezzo(c)
  const valore = c.valoreSubito !== null && c.valoreOrdine !== null ? Math.max(c.valoreSubito, c.valoreOrdine) : null
  const restano = Date.parse(c.scade) - Date.now()
  return (
    <li className={`preferito ${c.situazione === 'scaduto' ? 'da-sistemare' : ''}`}>
      <div className="preferito-corpo">
        <div className="piano-testa">
          <strong>
            {nomeTipo(c.tipo)}
            {c.titolo && <span className="tenue"> · «{c.titolo}»</span>}
          </strong>
          <span className={s.classe}>{s.testo()}</span>
        </div>
        <div className="piano-dati piccolo">
          <span>
            {c.mio
              ? c.controparte
                ? c.situazione === 'aperto' || c.situazione === 'scaduto'
                  ? t('Aperto da te per {nome}', { nome: c.controparte })
                  : t('Aperto da te, accettato da {nome}', { nome: c.controparte })
                : c.pubblico
                  ? t('Aperto da te, pubblico')
                  : t('Aperto da te')
              : t('Da {nome}', { nome: c.controparte ?? t('sconosciuto') })}
          </span>
          {c.tipo === 'courier' ? (
            <>
              <span>{t('Ricompensa {isk}', { isk: formattaIsk(c.ricompensa) })}</span>
              <span>{t('Garanzia {isk}', { isk: formattaIsk(c.garanzia) })}</span>
              <span className="tenue">{formattaNumero(Math.round(c.volume))} m³</span>
            </>
          ) : (
            c.prezzo > 0 && <span>{t('Prezzo {isk}', { isk: formattaIsk(c.prezzo) })}</span>
          )}
        </div>
        {(c.partenza || c.arrivo) && (
          <div className="piano-dati piccolo tenue">
            {c.partenza && <span>{c.arrivo ? t('Da {luogo}', { luogo: c.partenza }) : c.partenza}</span>}
            {c.arrivo && <span>{t('A {luogo}', { luogo: c.arrivo })}</span>}
            {c.giorniPerConsegna !== null && c.situazione === 'in-viaggio' && (
              <span>{t('{n} giorni per consegnare', { n: c.giorniPerConsegna })}</span>
            )}
          </div>
        )}
        {c.oggetti && c.oggetti.length > 0 && (
          <div className="piano-dati piccolo">
            <span>
              {c.oggetti
                .slice(0, 4)
                .map((o) => `${o.nome} × ${formattaNumero(o.quantita)}`)
                .join(', ')}
              {c.oggetti.length > 4 && ' ' + t('e altri {n}', { n: c.oggetti.length - 4 })}
            </span>
            {valore !== null && valore > 0 && (
              <span className="tenue">{t('la merce vale {isk} a {hub}', { isk: formattaIsk(valore), hub })}</span>
            )}
          </div>
        )}
        {c.chiedi && c.chiedi.length > 0 && (
          <div className="piano-dati piccolo tenue">
            <span>
              {t('In cambio chiede: {elenco}', {
                elenco: c.chiedi.map((o) => `${o.nome} × ${formattaNumero(o.quantita)}`).join(', '),
              })}
            </span>
          </div>
        )}
        {prezzo === 'sotto' && (
          <p className="piccolo negativo">
            ⚠ {t('Il prezzo è più basso di quanto pagano subito gli ordini di acquisto a {hub}: vendendo lì incasseresti di più.', { hub })}
          </p>
        )}
        {prezzo === 'sopra' && (
          <p className="piccolo negativo">
            ⚠ {t('Il prezzo è più alto di quanto costa la stessa merce a {hub}: controlla bene prima di accettare.', { hub })}
          </p>
        )}
        <div className="piano-dati piccolo tenue">
          {c.situazione === 'aperto' && <span>{t('scade tra {tempo}', { tempo: mancano(restano) })}</span>}
          {c.situazione === 'scaduto' && (
            <span className="negativo">
              {c.mio
                ? t('Scaduto senza essere accettato: aprilo nel gioco e cancellalo per riavere la merce.')
                : t('Scaduto: non si può più accettare.')}
            </span>
          )}
          {c.concluso ? (
            <span>{t('chiuso il {data}', { data: formattaData(c.concluso) })}</span>
          ) : (
            <span>{t('aperto il {data}', { data: formattaData(c.emesso) })}</span>
          )}
        </div>
        {c.situazione === 'scaduto' && c.mio && c.partenzaId && c.partenza && c.partenzaId >= 60_000_000 && (
          <div className="azioni">
            <Rotta destinazione={c.partenzaId} nome={c.partenza} />
          </div>
        )}
        {c.situazione === 'in-viaggio' && !c.mio && c.arrivoId && c.arrivo && c.arrivoId >= 60_000_000 && (
          <div className="azioni">
            <Rotta destinazione={c.arrivoId} nome={c.arrivo} />
          </div>
        )}
      </div>
    </li>
  )
}
