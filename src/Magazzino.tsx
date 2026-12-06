import { useCallback, useEffect, useState } from 'react'
import { HUB } from './config'
import { formattaBreve as breve, formattaNumero } from './lib/esi'
import { scaricaCsv } from './lib/esporta'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'
import { caricaMagazzino, type Magazzino as Dati } from './lib/magazzino'
import ConsigliMagazzino from './ConsigliMagazzino'

export default function Magazzino({ characterId }: { characterId: number }) {
  const imp = useImpostazioni()
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  const [dati, setDati] = useState<Dati | null | undefined>(undefined) // null = manca il permesso
  const [errore, setErrore] = useState<string | null>(null)
  const [caricamento, setCaricamento] = useState(false)

  const carica = useCallback(async () => {
    setCaricamento(true)
    try {
      setDati(await caricaMagazzino(characterId, hub))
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

  const scarica = () => {
    if (!dati) return
    scaricaCsv(
      `magazzino-${new Date().toISOString().slice(0, 10)}.csv`,
      [t('Luogo'), t('Oggetto'), t('Pezzi'), t('Valore vendendo subito (ISK)'), t('Valore con ordine di vendita (ISK)')],
      dati.righe.map((r) => [r.luogo, r.nome, r.quantita, r.subito, r.ordine]),
    )
  }

  return (
    <section className="magazzino">
      <div className="ordini-testata">
        <h2>{t('Il mio magazzino')}</h2>
        <button onClick={carica} disabled={caricamento || dati === null}>
          {caricamento ? t('Calcolo…') : t('Aggiorna')}
        </button>
      </div>
      <p className="tenue piccolo">
        {t('Cosa hai nelle stazioni e nelle strutture, quanto vale e cosa conviene farne: venderla, raffinarla o usarla per costruire.')}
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
          <b>{t('Per vedere il magazzino esci e rifai il login una volta: il programma chiede un permesso nuovo, solo per leggerlo.')}</b>
        </p>
      )}

      {dati && (
        <>
          <div className="riepilogo">
            <div className="riquadro">
              <div className="etichetta">{t('Valore vendendo subito')}</div>
              <div className="valore">{breve(dati.totaleSubito)} ISK</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('Valore con ordini di vendita')}</div>
              <div className="valore">{breve(dati.totaleOrdine)} ISK</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('Oggetti')}</div>
              <div className="valore">{formattaNumero(dati.oggetti)}</div>
            </div>
          </div>
          {dati.senzaPrezzo > 0 && (
            <p className="tenue piccolo">
              {t('Oggetti senza prezzo a {hub}: {n} tipi. Nel conto valgono zero.', { n: dati.senzaPrezzo, hub: hub.nome })}
            </p>
          )}

          <ConsigliMagazzino characterId={characterId} dati={dati} />

          <div className="pannello blocco">
            <h3>{t('Dove sono le tue cose')}</h3>
            <ul className="elenco coda-skill luoghi">
              {dati.luoghi.map((l) => (
                <li key={l.id}>
                  <span>
                    {l.nome}{' '}
                    <span className="tenue piccolo">({t('{n} oggetti', { n: formattaNumero(l.pezzi) })})</span>
                  </span>
                  <span>{breve(Math.max(l.subito, l.ordine))} ISK</span>
                </li>
              ))}
            </ul>
          </div>

          <button onClick={scarica}>⬇ {t('Scarica il magazzino per Excel')}</button>
        </>
      )}
    </section>
  )
}
