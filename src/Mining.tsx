import { useCallback, useEffect, useState } from 'react'
import CampiRaffinazione from './CampiRaffinazione'
import { HUB } from './config'
import { formattaBreve as breve, formattaNumero, iconaOggetto } from './lib/esi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'
import type { Lato } from './lib/minerale'
import { caricaMining, pubblicaMining, type Mining as Dati } from './lib/mining'
import { caricaSkill } from './lib/skill'

const giornoBreve = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })

export default function Mining({ characterId }: { characterId: number }) {
  const imp = useImpostazioni()
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  const [lato, setLato] = useState<Lato>('subito')
  const [dati, setDati] = useState<Dati | null | undefined>(undefined) // null = manca il permesso
  const [errore, setErrore] = useState<string | null>(null)
  const [caricamento, setCaricamento] = useState(false)

  const carica = useCallback(async () => {
    setCaricamento(true)
    try {
      const skill = await caricaSkill(characterId).catch(() => null)
      const d = await caricaMining(characterId, hub, skill, lato, imp.resaBaseRaffinazione, imp.tassaRaffinazione)
      setDati(d)
      pubblicaMining(d)
      setErrore(null)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCaricamento(false)
    }
  }, [characterId, hub, lato, imp.resaBaseRaffinazione, imp.tassaRaffinazione])

  useEffect(() => {
    carica()
  }, [carica])

  const massimo = dati ? Math.max(...dati.giorni.map((g) => g.m3), 1) : 1
  const giorniAttivi = dati ? dati.giorni.filter((g) => g.m3 > 0).length : 0

  return (
    <section className="mining">
      <div className="ordini-testata">
        <h2>{t('Il mio mining')}</h2>
        <button onClick={carica} disabled={caricamento || dati === null}>
          {caricamento ? t('Aggiorno…') : t('Aggiorna')}
        </button>
      </div>
      <p className="tenue piccolo">
        {t('Quanto hai estratto negli ultimi 30 giorni e quanto vale oggi, vendendolo grezzo o raffinandolo con le tue skill.')}
      </p>
      <div className="filtri">
        <label>
          <span className="etichetta">{t('Hub dove vendi')}</span>
          <select value={imp.hubIndice} onChange={(e) => cambiaImpostazioni({ hubIndice: Number(e.target.value) })}>
            {HUB.map((h, i) => (
              <option key={h.stazione} value={i}>
                {h.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="etichetta">{t('Come vendi')}</span>
          <select value={lato} onChange={(e) => setLato(e.target.value as Lato)}>
            <option value="subito">{t('Subito, agli ordini di acquisto')}</option>
            <option value="ordine">{t('Con un ordine di vendita')}</option>
          </select>
        </label>
        <CampiRaffinazione />
      </div>

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {dati === undefined && !errore && <p className="tenue">{t('Calcolo…')}</p>}
      {dati === null && (
        <p>
          <b>{t('Per vedere il tuo mining esci e rifai il login una volta: il programma chiede un permesso nuovo, solo per leggerlo.')}</b>
        </p>
      )}

      {dati && dati.righe.length === 0 && (
        <p className="tenue">{t('Nessun minerale estratto negli ultimi 30 giorni.')}</p>
      )}
      {dati && dati.righe.length > 0 && (
        <>
          <div className="riepilogo">
            <div className="riquadro">
              <div className="etichetta">{t('Estratti')}</div>
              <div className="valore">{breve(dati.m3)} m³</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('Valore vendendo grezzo')}</div>
              <div className="valore">{breve(dati.grezzo)} ISK</div>
            </div>
            <div className="riquadro raggiunto">
              <div className="etichetta">{t('Valore scegliendo la strada migliore')}</div>
              <div className="valore positivo">{breve(dati.migliore)} ISK</div>
            </div>
          </div>
          {dati.migliore > dati.grezzo * 1.01 && (
            <p className="piccolo">
              ⚗ {t('Raffinando le rocce dove conviene guadagneresti {isk} ISK in più.', { isk: breve(dati.migliore - dati.grezzo) })}
            </p>
          )}

          <div className="pannello blocco">
            <h3>{t('Giorno per giorno')}</h3>
            <p className="piccolo">
              {t('Hai minato {n} giorni su 30, in media {m3} m³ nei giorni di lavoro.', {
                n: giorniAttivi,
                m3: formattaNumero(Math.round(giorniAttivi ? dati.m3 / giorniAttivi : 0)),
              })}
            </p>
            <ol className="barre-ore barre-giorni" aria-label={t('m³ estratti per giorno')}>
              {dati.giorni.map((g, i) => {
                const testo = t('{giorno}: {m3} m³', { giorno: giornoBreve(g.data), m3: formattaNumero(Math.round(g.m3)) })
                return (
                  <li key={g.data} title={testo}>
                    <span className="solo-lettori">{testo}</span>
                    <span className="colonna" aria-hidden="true" style={{ height: `${(g.m3 / massimo) * 100}%` }} />
                    <span className="ora" aria-hidden="true">
                      {i % 7 === 0 ? giornoBreve(g.data) : ''}
                    </span>
                  </li>
                )
              })}
            </ol>
          </div>

          <div className="pannello blocco">
            <h3>{t('Cosa hai estratto')}</h3>
            <ul className="elenco preferiti-elenco">
              {dati.righe.map((r) => {
                const raffina = r.raffinato !== null && r.grezzo !== null && r.raffinato > r.grezzo * 1.02
                return (
                  <li key={r.typeId} className="preferito">
                    <img src={iconaOggetto(r.typeId)} alt="" width={40} height={40} />
                    <div className="preferito-corpo">
                      <div className="piano-testa">
                        <strong>{r.nome}</strong>
                        <span className="positivo">{breve(Math.max(r.grezzo ?? 0, r.raffinato ?? 0))} ISK</span>
                      </div>
                      <div className="piano-dati piccolo">
                        <span>{t('{n} pezzi', { n: formattaNumero(r.pezzi) })}</span>
                        <span>{formattaNumero(Math.round(r.m3))} m³</span>
                        {r.grezzo === null && r.raffinato === null ? (
                          <span className="tenue">{t('mancano i prezzi (o ci sono pochi ordini)')}</span>
                        ) : raffina ? (
                          <span>⚗ {t('conviene raffinarla')}</span>
                        ) : (
                          <span>💰 {t('conviene venderla grezza')}</span>
                        )}
                      </div>
                      <div className="piano-dati piccolo tenue">
                        {r.grezzo !== null && <span>{t('grezza: {isk} ISK', { isk: breve(r.grezzo) })}</span>}
                        {r.raffinato !== null && <span>{t('raffinata: {isk} ISK', { isk: breve(r.raffinato) })}</span>}
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>

          {dati.sistemi.length > 0 && (
            <div className="pannello blocco">
              <h3>{t('Dove hai minato')}</h3>
              <ul className="elenco coda-skill luoghi">
                {dati.sistemi.map((s) => (
                  <li key={s.nome}>
                    <span>{s.nome}</span>
                    <span>{formattaNumero(Math.round(s.m3))} m³</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="tenue piccolo">
            {t('Prezzi di {hub} da Fuzzwork Market. Il valore raffinato usa le tue skill (Reprocessing, Reprocessing Efficiency e la skill di ogni roccia) con la resa base e la tassa scritte qui sopra; gli impianti non sono contati. CCP aggiorna il registro minerario qualche volta al giorno.', {
              hub: hub.nome,
            })}
          </p>
        </>
      )}
    </section>
  )
}
