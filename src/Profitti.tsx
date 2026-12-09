import { useCallback, useEffect, useState } from 'react'
import { formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { formattaData } from './lib/esi'
import { t } from './lib/lingua'
import { leggiPrevisioni } from './lib/previsioni'
import { cambiaImpostazioni } from './lib/impostazioni'
import { calcolaProfitti, type Riepilogo } from './lib/profitti'

const PERIODI: { etichetta: string; giorni: number | null }[] = [
  { etichetta: t('24 ore'), giorni: 1 },
  { etichetta: t('7 giorni'), giorni: 7 },
  { etichetta: t('30 giorni'), giorni: 30 },
  { etichetta: t('Tutto'), giorni: null },
]

const eIncompleto = (d: Riepilogo) =>
  d.incompleto.ultimaLettura || d.incompleto.buchiRegistro.length > 0 || d.incompleto.buchiTransazioni.length > 0

export default function Profitti({ characterId, attiva }: { characterId: number; attiva: boolean }) {
  const [periodo, setPeriodo] = useState(1)
  const [dati, setDati] = useState<Riepilogo | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [caricamento, setCaricamento] = useState(false)
  const incompleto = dati !== null && eIncompleto(dati)

  const carica = useCallback(async () => {
    setCaricamento(true)
    try {
      setDati(await calcolaProfitti(characterId, PERIODI[periodo].giorni))
      setErrore(null)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCaricamento(false)
    }
  }, [characterId, periodo])

  // Carica solo quando apri la scheda (e quando cambi periodo).
  useEffect(() => {
    if (attiva) carica()
  }, [attiva, carica])

  const segno = (n: number) => (n >= 0 ? 'positivo' : 'negativo')

  return (
    <section className="profitti">
      <div className="ordini-testata">
        <h2>{t('Profitti')}</h2>
        <button onClick={carica} disabled={caricamento}>
          {caricamento ? t('Calcolo…') : t('Aggiorna')}
        </button>
      </div>

      <div className="schede piccole" role="tablist" aria-label={t('Periodo')}>
        {PERIODI.map((p, i) => (
          <button
            key={p.etichetta}
            role="tab"
            aria-selected={periodo === i}
            className={periodo === i ? 'attiva' : ''}
            onClick={() => setPeriodo(i)}
          >
            {p.etichetta}
          </button>
        ))}
      </div>

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}

      {dati && (
        <>
          <div className="riepilogo">
            <div className="riquadro">
              <div className={`etichetta ${incompleto ? 'da-correggere' : ''}`}>
                {t('Profitto netto')} {incompleto && <em>{t('incompleto')}</em>}
              </div>
              <div className={`valore isk-piccolo ${segno(dati.profittoNetto)}`}>
                {formattaIsk(dati.profittoNetto)}
              </div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('Venduto')}</div>
              <div className="valore isk-piccolo">{formattaIsk(dati.incasso)}</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('Comprato')}</div>
              <div className="valore isk-piccolo">{formattaIsk(dati.spesa)}</div>
            </div>
          </div>
          <p className="tenue piccolo">
            {t(
              'Profitto sulle vendite {lordo} − tasse di vendita {tasse} − commissioni broker {commissioni}. Ogni pezzo venduto costa quanto i pezzi comprati per primi, prima della vendita (FIFO): un acquisto successivo non cambia il profitto di una vendita già fatta. Le commissioni sono quelle pagate nel periodo, anche per ordini ancora aperti.',
              {
                lordo: formattaIsk(dati.profittoLordo),
                tasse: formattaIsk(dati.tasse),
                commissioni: formattaIsk(dati.commissioni),
              },
            )}
            {dati.daQuando && ' ' + t('Storico salvato dal {data}.', { data: formattaData(dati.daQuando) })}
          </p>
          {dati.pezziSenzaCosto > 0 && (
            <p className="tenue piccolo" role="status">
              {t('{pezzi} pezzi venduti senza un acquisto salvato prima della vendita: il loro incasso ({isk}, tolte le tasse) non è contato come profitto di trading.', {
                pezzi: formattaNumero(dati.pezziSenzaCosto),
                isk: formattaIsk(Object.values(dati.ricavoSenzaCosto).reduce((s, x) => s + x, 0)),
              })}{' '}
              <button className="collegamento" onClick={() => cambiaImpostazioni({ gruppo: 'risultati', schedaRisultati: 'lotti' })}>
                {t('Dichiara da dove vengono (Lotti)')}
              </button>
            </p>
          )}
          {dati.tassaDaVerificare > 0 && (
            <p className="tenue piccolo" role="status">
              {t('{n} vendite senza la loro tassa nel registro letto: il profitto netto può essere più alto del vero.', { n: formattaNumero(dati.tassaDaVerificare) })}
            </p>
          )}
          {incompleto && (
            <div className="avviso-copertura pannello blocco" role="status">
              <strong>{t('Conti incompleti')}</strong>
              <ul className="piccolo">
                {dati.incompleto.ultimaLettura && (
                  <li>{t('L’ultima lettura da CCP non è arrivata tutta (una pagina è mancata o i dati sono cambiati a metà): riprova fra qualche minuto.')}</li>
                )}
                {dati.incompleto.buchiRegistro.length > 0 && (
                  <li>
                    {t('Registro del portafoglio non letto per intero in questi periodi: {periodi}.', {
                      periodi: dati.incompleto.buchiRegistro.slice(0, 4).map((x) => `${formattaData(x.da)}–${formattaData(x.a)}`).join(', '),
                    })}
                  </li>
                )}
                {dati.incompleto.buchiTransazioni.length > 0 && (
                  <li>
                    {t('Compravendite non lette per intero in questi periodi: {periodi}.', {
                      periodi: dati.incompleto.buchiTransazioni.slice(0, 4).map((x) => `${formattaData(x.da)}–${formattaData(x.a)}`).join(', '),
                    })}
                  </li>
                )}
              </ul>
              <p className="tenue piccolo">{t('In quei periodi tasse e commissioni possono mancare: il profitto netto può essere più alto del vero.')}</p>
            </div>
          )}

          <p className="tenue piccolo">
            {t(
              'Previsioni salvate: {n}. Il confronto con i tuoi guadagni veri è in Risultati → Statistiche.',
              { n: leggiPrevisioni().length },
            )}
          </p>

          {dati.righe.length === 0 && (
            <p className="tenue">{t('Nessuna compravendita in questo periodo.')}</p>
          )}

          <ul className="elenco">
            {dati.righe.map((r) => (
              <li key={r.typeId} className="ordine">
                <img src={iconaOggetto(r.typeId)} alt="" width={40} height={40} />
                <div className="ordine-corpo">
                  <strong className="nome">{r.nome}</strong>
                  <div className="ordine-riga dati">
                    <span>
                      {t('Comprati {comprati} pz · venduti {venduti} pz', {
                        comprati: formattaNumero(r.compratiPz),
                        venduti: formattaNumero(r.vendutiPz),
                      })}
                    </span>
                    {r.profitto !== null ? (
                      <span className={`profitto-riga ${segno(r.profitto)}`}>
                        {r.profitto >= 0 ? t('Guadagno') : t('Perdita')} {formattaIsk(r.profitto)}
                        {r.senzaCostoPz > 0 && (
                          <span className="tenue"> · {t('{n} pz senza costo, non contati', { n: formattaNumero(r.senzaCostoPz) })}</span>
                        )}
                      </span>
                    ) : (
                      <span className="tenue">
                        {r.vendutiPz > 0 ? t('costo d’acquisto sconosciuto') : t('ancora da vendere')}
                      </span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
