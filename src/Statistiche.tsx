import { useCallback, useEffect, useState } from 'react'
import {
  formattaBreve as breve,
  formattaData as dataIt,
  formattaIsk,
  formattaNumero,
  iconaOggetto,
} from './lib/esi'
import { esportaCompravendite, esportaGiorni } from './lib/esporta'
import OrariMigliori from './OrariMigliori'
import PrevisioniRealta from './PrevisioniRealta'
import Apprendimento from './Apprendimento'
import { locale, t } from './lib/lingua'
import { caricaStatistiche, type Settimana, type StatOggetto, type Statistiche as Dati } from './lib/statistiche'

const ORA = 3_600_000
/** Giorno e mese, per le etichette delle barre: la data intera sta nel testo per i lettori di schermo. */
const giornoMese = (d: string) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString(locale, { day: '2-digit', month: '2-digit', timeZone: 'UTC' })
const segno = (n: number) => (n > 0 ? 'positivo' : n < 0 ? 'negativo' : '')
const percento = (q: number) => `${formattaNumero(Math.round(q * 1000) / 10)}%`
const conSegno = (n: number) => (n > 0 ? '+' : '') + breve(n)

/** Una durata in parole: minuti, ore o giorni. */
function durata(ms: number): string {
  if (ms < ORA) return t('{n} minuti', { n: formattaNumero(Math.max(1, Math.round(ms / 60_000))) })
  if (ms < 48 * ORA) return t('{n} ore', { n: formattaNumero(Math.round((ms / ORA) * 10) / 10) })
  return t('{n} giorni', { n: formattaNumero(Math.round((ms / (24 * ORA)) * 10) / 10) })
}

export default function Statistiche({ characterId, attiva }: { characterId: number; attiva: boolean }) {
  const [dati, setDati] = useState<Dati | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [caricamento, setCaricamento] = useState(false)

  const carica = useCallback(async () => {
    setCaricamento(true)
    try {
      setDati(await caricaStatistiche(characterId))
      setErrore(null)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCaricamento(false)
    }
  }, [characterId])

  useEffect(() => {
    if (attiva) carica()
  }, [attiva, carica])

  return (
    <section className="statistiche">
      <div className="ordini-testata">
        <h2>{t('Statistiche')}</h2>
        <button onClick={carica} disabled={caricamento}>
          {caricamento ? t('Calcolo…') : t('Aggiorna')}
        </button>
      </div>

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {!dati && !errore && <p className="tenue">{t('Calcolo…')}</p>}

      {dati && (
        <>
          <p className="tenue piccolo">
            {dati.daQuando
              ? t("Calcolate da tutto lo storico salvato in questo browser, dal {data}. I giorni e le ore seguono l'ora di EVE.", {
                  data: dataIt(dati.daQuando),
                })
              : t('Ancora nessuna compravendita salvata: torna dopo aver comprato e venduto qualcosa.')}
          </p>
          <Andamento a={dati.andamento} />
          <CostiPagati c={dati.costi} settimane={dati.andamento.settimane} />
          <Oggetti migliori={dati.migliori} peggiori={dati.peggiori} />
          <Ordini d={dati} />
          <OrariMigliori versione={dati} />
          <PrevisioniRealta characterId={characterId} attiva={attiva} />
          <Apprendimento attiva={attiva} />
          <Esporta characterId={characterId} />
        </>
      )}
    </section>
  )
}

// ---------- esporta ----------

function Esporta({ characterId }: { characterId: number }) {
  const [errore, setErrore] = useState<string | null>(null)
  const [inCorso, setInCorso] = useState(false)
  const scarica = async (f: (id: number) => Promise<void>) => {
    setInCorso(true)
    try {
      await f(characterId)
      setErrore(null)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setInCorso(false)
    }
  }
  return (
    <div className="pannello blocco">
      <h3>{t('Scarica i dati per Excel')}</h3>
      <p className="tenue piccolo">
        {t('Un file CSV che si apre con Excel, LibreOffice o Google Fogli. Contiene tutto lo storico salvato in questo browser.')}
      </p>
      <div className="azioni">
        <button onClick={() => scarica(esportaCompravendite)} disabled={inCorso}>
          ⬇ {t('Compravendite')}
        </button>
        <button onClick={() => scarica(esportaGiorni)} disabled={inCorso}>
          ⬇ {t('Guadagno per giorno')}
        </button>
      </div>
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
    </div>
  )
}

// ---------- andamento ----------

function Andamento({ a }: { a: Dati['andamento'] }) {
  const max = Math.max(1, ...a.settimane.map((s) => Math.abs(s.profitto)))
  // Con qualche settimana in perdita lo zero sta al centro; altrimenti le barre partono da sinistra.
  const centro = a.settimane.some((s) => s.profitto < 0) ? 50 : 0
  return (
    <div className="pannello blocco">
      <h3>{t('Andamento settimana per settimana')}</h3>
      <div className="riepilogo">
        <Riquadro etichetta={t('Giorni in attivo')} valore={formattaNumero(a.giorniInAttivo)} classe="positivo" />
        <Riquadro etichetta={t('Giorni in perdita')} valore={formattaNumero(a.giorniInPerdita)} classe={a.giorniInPerdita ? 'negativo' : ''} />
        <Riquadro
          etichetta={t('Settimana migliore')}
          valore={a.migliore ? `${conSegno(a.migliore.profitto)} ISK` : '—'}
          nota={a.migliore ? t('dal {data}', { data: dataIt(a.migliore.inizio) }) : undefined}
          classe={a.migliore ? segno(a.migliore.profitto) : ''}
        />
        <Riquadro
          etichetta={t('Settimana peggiore')}
          valore={a.peggiore ? `${conSegno(a.peggiore.profitto)} ISK` : '—'}
          nota={a.peggiore ? t('dal {data}', { data: dataIt(a.peggiore.inizio) }) : undefined}
          classe={a.peggiore ? segno(a.peggiore.profitto) : ''}
        />
      </div>
      {a.giorniInAttivo > 0 && (
        <p className="piccolo">
          {t('In un giorno in attivo guadagni in media {isk} ISK.', { isk: breve(a.mediaGiornoAttivo) })}
        </p>
      )}

      <ul className={`barre-settimane ${centro ? '' : 'semplici'}`} aria-label={t('Profitto netto per settimana')}>
        {a.settimane.map((s) => {
          const quota = (Math.abs(s.profitto) / max) * (100 - centro)
          const testo = t('Settimana dal {data}: {isk} ISK, {attivo} giorni in attivo e {perdita} in perdita', {
            data: dataIt(s.inizio),
            isk: conSegno(s.profitto),
            attivo: s.giorniInAttivo,
            perdita: s.giorniInPerdita,
          })
          return (
            <li key={s.inizio} title={testo}>
              <span className="barra-etichetta" aria-hidden="true">{giornoMese(s.inizio)}</span>
              <span className="barra-pista" aria-hidden="true">
                <span
                  className={`barra-valore ${s.profitto >= 0 ? 'su' : 'giu'}`}
                  style={s.profitto >= 0 ? { left: `${centro}%`, width: `${quota}%` } : { right: `${centro}%`, width: `${quota}%` }}
                />
              </span>
              <span className={`barra-numero ${segno(s.profitto)}`}>
                <span className="solo-lettori">{testo}</span>
                <span aria-hidden="true">{conSegno(s.profitto)}</span>
              </span>
            </li>
          )
        })}
      </ul>
      <p className="tenue piccolo">
        {t('Profitto netto: vendite meno il costo medio dei pezzi, meno tasse e commissioni. La data è il lunedì della settimana.')}
      </p>
    </div>
  )
}

// ---------- tasse e commissioni ----------

function CostiPagati({ c, settimane }: { c: Dati['costi']; settimane: Settimana[] }) {
  const max = Math.max(1, ...settimane.map((s) => s.costi))
  return (
    <div className="pannello blocco">
      <h3>{t('Tasse e commissioni')}</h3>
      <div className="riepilogo">
        <Riquadro etichetta={t('Tasse di vendita')} valore={formattaIsk(c.tasse)} />
        <Riquadro etichetta={t('Commissioni broker')} valore={formattaIsk(c.commissioni)} />
        <Riquadro etichetta={t("Sul totale incassato")} valore={c.quota !== null ? percento(c.quota) : '—'} nota={t('incassato: {isk} ISK', { isk: breve(c.incasso) })} />
      </div>
      {c.quota !== null && (
        <p className="piccolo">
          {t('Ogni 100 ISK che incassi, {n} ISK se ne vanno in tasse e commissioni. Le skill Accounting e Broker Relations le abbassano.', {
            n: formattaNumero(Math.round(c.quota * 1000) / 10),
          })}
        </p>
      )}
      <ul className="barre-settimane semplici" aria-label={t('Tasse e commissioni per settimana')}>
        {settimane.map((s) => {
          const testo = t('Settimana dal {data}: {isk} ISK di tasse e commissioni', { data: dataIt(s.inizio), isk: breve(s.costi) })
          return (
            <li key={s.inizio} title={testo}>
              <span className="barra-etichetta" aria-hidden="true">{giornoMese(s.inizio)}</span>
              <span className="barra-pista" aria-hidden="true">
                <span className="barra-valore costo" style={{ left: 0, width: `${(s.costi / max) * 100}%` }} />
              </span>
              <span className="barra-numero">
                <span className="solo-lettori">{testo}</span>
                <span aria-hidden="true">{breve(s.costi)}</span>
              </span>
            </li>
          )
        })}
      </ul>
      <p className="tenue piccolo">
        {t('CCP non dice a quale oggetto si riferisce ogni commissione, per questo non le dividiamo per oggetto.')}
      </p>
    </div>
  )
}

// ---------- oggetti ----------

function Oggetti({ migliori, peggiori }: { migliori: StatOggetto[]; peggiori: StatOggetto[] }) {
  return (
    <div className="pannello blocco">
      <h3>{t('Gli oggetti che ti rendono di più')}</h3>
      {migliori.length ? <ElencoOggetti voci={migliori} /> : <p className="tenue">{t('Ancora nessun oggetto venduto in attivo.')}</p>}
      <h3>{t('Gli oggetti su cui perdi')}</h3>
      {peggiori.length ? (
        <ElencoOggetti voci={peggiori} />
      ) : (
        <p className="stato-ok">✔ {t('Nessun oggetto in perdita. Ottimo!')}</p>
      )}
      <p className="tenue piccolo">
        {t('Guadagno prima di tasse e commissioni. Margine = guadagno diviso quanto ti erano costati i pezzi venduti.')}
      </p>
    </div>
  )
}

function ElencoOggetti({ voci }: { voci: StatOggetto[] }) {
  return (
    <ol className="elenco oggetti-stat">
      {voci.map((o) => (
        <li key={o.typeId} className="ordine">
          <img src={iconaOggetto(o.typeId)} alt="" width={40} height={40} />
          <div className="ordine-corpo">
            <strong className="nome">{o.nome}</strong>
            <div className="ordine-riga dati">
              <span>
                {t('{pezzi} pz venduti · {isk} ISK al pezzo · margine {margine}', {
                  pezzi: formattaNumero(o.pezzi),
                  isk: conSegno(o.perPezzo),
                  margine: percento(o.margine),
                })}
              </span>
              <span className={`profitto-riga ${segno(o.profitto)}`}>
                {o.profitto >= 0 ? t('Guadagno') : t('Perdita')} {formattaIsk(o.profitto)}
              </span>
            </div>
          </div>
        </li>
      ))}
    </ol>
  )
}

// ---------- ordini e ore ----------

function Ordini({ d }: { d: Dati }) {
  const o = d.ordini
  const maxOra = Math.max(...d.perOra)
  const oraTop = maxOra > 0 ? d.perOra.indexOf(maxOra) : null
  const due = (h: number) => String(h).padStart(2, '0') + ':00'
  return (
    <div className="pannello blocco">
      <h3>{t('Ordini e tempi')}</h3>
      {o ? (
        <>
          <div className="riepilogo">
            <Riquadro etichetta={t('Ordini completati')} valore={formattaNumero(o.completati)} classe="positivo" />
            <Riquadro etichetta={t('Scaduti con merce dentro')} valore={formattaNumero(o.scaduti)} />
            <Riquadro etichetta={t('Annullati da te')} valore={formattaNumero(o.annullati)} />
            <Riquadro
              etichetta={t('Tempo per vendere')}
              valore={o.tempoMedianoVendita !== null ? durata(o.tempoMedianoVendita) : '—'}
              nota={
                o.vendutiMisurati
                  ? t('valore tipico su {n} ordini di vendita', { n: formattaNumero(o.vendutiMisurati) })
                  : t('servono ordini di vendita completati')
              }
            />
          </div>
          <p className="tenue piccolo">
            {t(
              "Dagli ordini chiusi negli ultimi 90 giorni (CCP non ne conserva di più). Il tempo va da quando metti l'ordine alla vendita che lo esaurisce: è una stima.",
            )}
          </p>
        </>
      ) : (
        <p className="tenue">{t('CCP non ha dato lo storico degli ordini: riprova con Aggiorna.')}</p>
      )}

      <h3>{t('A che ora vendi di più')}</h3>
      {oraTop === null ? (
        <p className="tenue">{t('Ancora nessuna vendita salvata.')}</p>
      ) : (
        <>
          <p className="piccolo">
            {t('Vendi di più tra le {da} e le {a} (ora di EVE): {n} vendite.', {
              da: due(oraTop),
              a: due((oraTop + 1) % 24),
              n: formattaNumero(maxOra),
            })}
          </p>
          <ol className="barre-ore" aria-label={t('Vendite per ora del giorno, ora di EVE')}>
            {d.perOra.map((n, h) => {
              const testo = t('{ora}: {n} vendite', { ora: due(h), n: formattaNumero(n) })
              return (
                <li key={h} title={testo} className={h === oraTop ? 'top' : ''}>
                  <span className="solo-lettori">{testo}</span>
                  <span className="colonna" aria-hidden="true" style={{ height: `${(n / maxOra) * 100}%` }} />
                  <span className="ora" aria-hidden="true">
                    {h % 6 === 0 ? due(h).slice(0, 2) : ''}
                  </span>
                </li>
              )
            })}
          </ol>
        </>
      )}
    </div>
  )
}

function Riquadro({ etichetta, valore, nota, classe = '' }: { etichetta: string; valore: string; nota?: string; classe?: string }) {
  return (
    <div className="riquadro">
      <div className="etichetta">{etichetta}</div>
      <div className={`valore isk-piccolo ${classe}`}>{valore}</div>
      {nota && <div className="piccolo tenue">{nota}</div>}
    </div>
  )
}
