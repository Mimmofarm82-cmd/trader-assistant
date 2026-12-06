import { useCallback, useEffect, useRef, useState } from 'react'
import { notifica, suonaAvviso } from './lib/avvisi'
import { formattaData, formattaIsk, iconaOggetto } from './lib/esi'
import { pubblica, type Cosa } from './lib/daFare'
import { useImpostazioni } from './lib/impostazioni'
import { caricaLavori, mancano, pubblicaLavori, nomeAttivita, type Lavori as Dati, type Linea } from './lib/lavori'
import { locale, t } from './lib/lingua'
import { useAdesso } from './lib/orologio'
import Rotta from './Rotta'

const CINQUE_MINUTI = 5 * 60_000
const percentuale = (n: number) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(n)

const NOMI_LINEE: Record<Linea, () => string> = {
  produzione: () => t('Produzione'),
  ricerca: () => t('Ricerca, copie e invenzione'),
  reazioni: () => t('Reazioni'),
}

/** Sempre montata: avvisa quando un lavoro finisce, anche con un'altra scheda aperta. */
export default function Lavori({ characterId, attiva }: { characterId: number; attiva: boolean }) {
  const imp = useImpostazioni()
  const adesso = useAdesso()
  const [dati, setDati] = useState<Dati | null | undefined>(undefined) // null = manca il permesso
  const [errore, setErrore] = useState<string | null>(null)
  const [caricamento, setCaricamento] = useState(false)
  // Lavori già annunciati come pronti (o già pronti alla prima lettura)
  const annunciati = useRef<Set<number> | null>(null)

  const carica = useCallback(async () => {
    setCaricamento(true)
    try {
      const d = await caricaLavori(characterId)
      setDati(d)
      pubblicaLavori(d)
      setErrore(null)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCaricamento(false)
    }
  }, [characterId])

  useEffect(() => {
    annunciati.current = null
    carica()
    const id = setInterval(carica, CINQUE_MINUTI)
    return () => clearInterval(id)
  }, [carica])

  // L'avviso parte quando l'orologio passa l'ora di fine, non solo a ogni lettura
  useEffect(() => {
    if (!dati) return
    const pronti = dati.lavori.filter((l) => !l.inPausa && l.fine <= adesso)
    if (!annunciati.current) {
      annunciati.current = new Set(pronti.map((l) => l.id))
      return
    }
    const nuovi = pronti.filter((l) => !annunciati.current!.has(l.id))
    if (!nuovi.length) return
    nuovi.forEach((l) => annunciati.current!.add(l.id))
    if (imp.avvisoSonoro) suonaAvviso()
    if (imp.notifiche)
      notifica(
        t('Industria: lavoro finito'),
        nuovi.map((l) => `${nomeAttivita(l.attivita)}: ${l.nome}`).join(', '),
        undefined,
        '#/industria/lavori',
      )
  }, [dati, adesso, imp.avvisoSonoro, imp.notifiche])

  // «Cosa fare adesso»: lavori pronti da consegnare e linee rimaste ferme
  const prontiOra = dati ? dati.lavori.filter((l) => !l.inPausa && l.fine <= adesso).length : 0
  useEffect(() => {
    if (!dati) {
      pubblica('lavori', [])
      return
    }
    const cose: Cosa[] = []
    const pronti = dati.lavori.filter((l) => !l.inPausa && l.fine <= Date.now())
    const perLuogo = new Map<string, number>()
    pronti.forEach((l) => perLuogo.set(l.luogo, (perLuogo.get(l.luogo) ?? 0) + 1))
    perLuogo.forEach((n, luogo) =>
      cose.push({
        id: `lavori-pronti-${luogo}`,
        fonte: 'lavori',
        priorita: 1,
        icona: '🏭',
        titolo: n === 1 ? t('1 lavoro pronto da consegnare') : t('{n} lavori pronti da consegnare', { n }),
        dettaglio: t('A {luogo}: nella finestra Industria del gioco premi «Deliver».', { luogo }),
        vai: { etichetta: t('Vedi i lavori'), dove: { gruppo: 'industria', schedaIndustria: 'lavori' } },
      }),
    )
    ;(Object.keys(dati.linee) as Linea[]).forEach((l) => {
      const { usate, massimo } = dati.linee[l]
      const libere = massimo === null ? 0 : massimo - usate // un lavoro pronto occupa la linea finché non lo consegni
      if (libere > 0 && massimo !== null && massimo > 1)
        cose.push({
          id: `linee-${l}`,
          fonte: 'lavori',
          priorita: 3,
          icona: '⚙️',
          titolo: t('Linee libere: {n} su {massimo} ({tipo})', { n: libere, massimo, tipo: NOMI_LINEE[l]() }),
          dettaglio: t('Una linea ferma non guadagna: guarda cosa conviene costruire.'),
          vai: { etichetta: t('Apri «Cosa costruire»'), dove: { gruppo: 'industria', schedaIndustria: 'classifica' } },
        })
    })
    pubblica('lavori', cose)
  }, [dati, prontiOra])

  if (!attiva) return null

  const lavori = dati?.lavori ?? []
  const pronti = lavori.filter((l) => !l.inPausa && l.fine <= adesso)
  const inCorso = lavori.filter((l) => l.inPausa || l.fine > adesso)
  const prossimo = inCorso.find((l) => !l.inPausa)
  const luoghiPronti = [...new Map(pronti.map((l) => [l.luogoId, l.luogo])).entries()]

  return (
    <section className="lavori">
      <div className="ordini-testata">
        <h2>{t('Lavori di industria')}</h2>
        <button onClick={carica} disabled={caricamento || dati === null}>
          {caricamento ? t('Aggiorno…') : t('Aggiorna')}
        </button>
      </div>
      <p className="tenue piccolo">
        {t(
          'I lavori che hai lanciato nella finestra Industria del gioco: quando finiscono e quante linee ti restano libere. Ti avviso quando un lavoro è pronto da consegnare; consegnarlo lo fai tu nel gioco.',
        )}
      </p>

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {dati === undefined && !errore && <p className="tenue">{t('Calcolo…')}</p>}
      {dati === null && (
        <p>
          <b>{t('Per vedere i lavori esci e rifai il login una volta: il programma chiede un permesso nuovo, solo per leggerli.')}</b>
        </p>
      )}

      {dati && (
        <>
          <div className="riepilogo">
            <div className={`riquadro ${pronti.length ? 'raggiunto' : ''}`}>
              <div className="etichetta">{t('Pronti da consegnare')}</div>
              <div className="valore">{pronti.length}</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('In corso')}</div>
              <div className="valore">{inCorso.length}</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('Il prossimo finisce tra')}</div>
              <div className="valore">{prossimo ? mancano(prossimo.fine - adesso) : '—'}</div>
            </div>
          </div>

          <div className="pannello blocco">
            <h3>{t('Linee libere')}</h3>
            <ul className="elenco coda-skill luoghi">
              {(Object.keys(NOMI_LINEE) as Linea[]).map((l) => {
                const { usate, massimo } = dati.linee[l]
                if (massimo === null)
                  return (
                    <li key={l}>
                      <span>{NOMI_LINEE[l]()}</span>
                      <span>{t('In uso: {usate}', { usate })}</span>
                    </li>
                  )
                const libere = Math.max(0, massimo - usate)
                return (
                  <li key={l}>
                    <span>{NOMI_LINEE[l]()}</span>
                    <span className={libere > 0 ? 'positivo' : 'tenue'}>
                      {t('Libere: {libere} su {massimo}', { libere, massimo })}
                    </span>
                  </li>
                )
              })}
            </ul>
            <p className="tenue piccolo">
              {t('Le linee in più vengono dalle skill Mass Production, Laboratory Operation, Mass Reactions e dalle loro versioni Advanced.')}
            </p>
          </div>

          {lavori.length === 0 ? (
            <p className="tenue">{t('Nessun lavoro in corso. Quando ne lanci uno nel gioco, lo vedi qui.')}</p>
          ) : (
            <ul className="elenco preferiti-elenco">
              {[...pronti, ...inCorso].map((l) => {
                const pronto = !l.inPausa && l.fine <= adesso
                const fatto = Math.min(1, Math.max(0, (adesso - l.inizio) / Math.max(1, l.fine - l.inizio)))
                return (
                  <li key={l.id} className={`preferito ${pronto ? 'buono' : ''}`}>
                    <img
                      src={
                        // Ricerca, copie e invenzione danno un blueprint: la sua immagine è a un altro indirizzo
                        l.linea === 'ricerca' ? `https://images.evetech.net/types/${l.tipoId}/bp?size=64` : iconaOggetto(l.tipoId)
                      }
                      alt=""
                      width={40}
                      height={40}
                    />
                    <div className="preferito-corpo">
                      <div className="piano-testa">
                        <strong>
                          {l.nome} {l.runs > 1 && <span className="tenue">× {l.runs}</span>}
                        </strong>
                        {pronto ? (
                          <span className="stato-ok">✔ {t('Pronto: consegnalo nel gioco')}</span>
                        ) : l.inPausa ? (
                          <span className="tenue">⏸ {t('In pausa')}</span>
                        ) : (
                          <span>⏳ {t('Mancano {tempo}', { tempo: mancano(l.fine - adesso) })}</span>
                        )}
                      </div>
                      {!pronto && (
                        <div
                          className="barra sottile"
                          role="progressbar"
                          aria-label={t('Avanzamento')}
                          aria-valuenow={Math.round(fatto * 100)}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div className="barra-piena" style={{ width: `${fatto * 100}%` }} />
                        </div>
                      )}
                      <div className="piano-dati piccolo">
                        <span>{nomeAttivita(l.attivita)}</span>
                        {l.blueprint !== l.nome && <span className="tenue">{l.blueprint}</span>}
                        <span>{t('finisce il {data}', { data: formattaData(new Date(l.fine).toISOString()) })}</span>
                        {l.probabilita !== null && (
                          <span className="tenue">{t('probabilità di riuscita {p}', { p: percentuale(l.probabilita) })}</span>
                        )}
                        {l.costo > 0 && <span className="tenue">{t('costo {isk}', { isk: formattaIsk(l.costo) })}</span>}
                      </div>
                      <div className="piano-dati piccolo tenue">
                        <span>{l.luogo}</span>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}

          {luoghiPronti.length > 0 && (
            <div className="azioni">
              {luoghiPronti
                .filter(([id]) => id >= 60_000_000)
                .map(([id, nome]) => (
                  <Rotta key={id} destinazione={id} nome={nome} />
                ))}
            </div>
          )}
          {!imp.avvisoSonoro && !imp.notifiche && (
            <p className="tenue piccolo">{t('Suono e notifiche sono spenti: li accendi in Impostazioni.')}</p>
          )}
          <p className="tenue piccolo">{t('CCP aggiorna questi dati ogni 5 minuti circa.')}</p>
        </>
      )}
    </section>
  )
}
