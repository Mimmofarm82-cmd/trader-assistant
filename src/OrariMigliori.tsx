import { useEffect, useMemo, useState } from 'react'
import { attivaNotifiche, notifica, suonaAvviso } from './lib/avvisi'
import { formattaBreve as breve, formattaNumero } from './lib/esi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'
import { calcolaOrari, nomeGiorno, testoFascia, VENDITE_MINIME, type Fuso } from './lib/orari'
import { transazioniSalvate } from './lib/profitti'

/** Pannello di Statistiche: giorni e ore in cui vendi di più. `versione` cambia quando lo storico è stato riletto. */
export default function OrariMigliori({ versione }: { versione: unknown }) {
  const imp = useImpostazioni()
  const [fuso, setFuso] = useState<Fuso>('locale')
  const o = useMemo(() => calcolaOrari(transazioniSalvate(), fuso), [fuso, versione])
  const massimo = Math.max(...o.griglia.flat().map((f) => f.isk), 1)
  const pochi = o.vendite < VENDITE_MINIME

  const promemoria = async (acceso: boolean) => {
    if (acceso && !imp.notifiche) {
      // Il promemoria arriva come notifica: se sono spente, le chiedo ora
      const ok = await attivaNotifiche()
      if (ok) cambiaImpostazioni({ notifiche: true })
    }
    cambiaImpostazioni({ promemoriaOrari: acceso })
  }

  return (
    <div className="pannello blocco orari">
      <h3>{t('Orari migliori')}</h3>
      <p className="tenue piccolo">
        {t(
          'Quando incassi di più, per giorno della settimana e fascia di 2 ore. In quelle ore i compratori sono tanti: è il momento di essere al computer e tenere i prezzi aggiornati.',
        )}
      </p>
      <div className="segmenti" role="group" aria-label={t('Orario')}>
        <button className={fuso === 'locale' ? 'attiva' : ''} aria-pressed={fuso === 'locale'} onClick={() => setFuso('locale')}>
          {t('Ora del tuo computer')}
        </button>
        <button className={fuso === 'eve' ? 'attiva' : ''} aria-pressed={fuso === 'eve'} onClick={() => setFuso('eve')}>
          {t('Ora di EVE')}
        </button>
      </div>

      {o.vendite === 0 ? (
        <p className="tenue">{t('Ancora nessuna vendita salvata.')}</p>
      ) : (
        <>
          {pochi && (
            <p className="piccolo">
              ⚠ {t('Solo {n} vendite salvate: gli orari diventano affidabili dopo almeno {min}.', { n: o.vendite, min: VENDITE_MINIME })}
            </p>
          )}
          <ol className="orari-migliori">
            {o.migliori.map((f, i) => (
              <li key={`${f.giorno}-${f.ora}`}>
                <b>
                  {i + 1}. {nomeGiorno(f.giorno)} {testoFascia(f.ora)}
                </b>{' '}
                <span className="tenue">
                  {t('{isk} ISK in {n} vendite', { isk: breve(f.isk), n: formattaNumero(f.vendite) })}
                </span>
              </li>
            ))}
          </ol>
          <p className="piccolo">{t('Il giorno in cui incassi di più: {giorno}.', { giorno: nomeGiorno(o.giornoMigliore) })}</p>

          <div className="tabella-scorre">
            <table className="mappa-orari">
              <caption className="solo-lettori">{t('ISK incassati per giorno e fascia di 2 ore')}</caption>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="solo-lettori">{t('Giorno')}</span>
                  </th>
                  {o.griglia[0].map((f) => (
                    <th key={f.ora} scope="col">
                      {String(f.ora).padStart(2, '0')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {o.griglia.map((riga, g) => (
                  <tr key={g}>
                    <th scope="row">{nomeGiorno(g, 'short')}</th>
                    {riga.map((f) => {
                      const testo = t('{giorno} {fascia}: {isk} ISK in {n} vendite', {
                        giorno: nomeGiorno(g),
                        fascia: testoFascia(f.ora),
                        isk: breve(f.isk),
                        n: formattaNumero(f.vendite),
                      })
                      return (
                        <td key={f.ora} title={testo}>
                          <span className="solo-lettori">{testo}</span>
                          <span
                            className={`cella ${o.migliori.includes(f) ? 'top' : ''}`}
                            aria-hidden="true"
                            style={{ opacity: f.isk ? 0.15 + 0.85 * (f.isk / massimo) : 0.04 }}
                          />
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="tenue piccolo">
            {t('Più il riquadro è pieno, più hai incassato in quella fascia. Le tre fasce migliori hanno il bordo.')}
          </p>
        </>
      )}

      <label className="interruttore">
        <input type="checkbox" checked={imp.promemoriaOrari} onChange={(e) => promemoria(e.target.checked)} />
        {t('Avvisami quando inizia una delle mie tre fasce migliori')}
      </label>
      <p className="tenue piccolo">{t('Funziona quando il programma è aperto, anche in un’altra scheda. Segue l’ora del tuo computer.')}</p>
    </div>
  )
}

const CHIAVE_ULTIMO = 'ta.promemoria-orari' // localStorage: l'ultima fascia già annunciata

/** Sempre montato: all'inizio di una delle tre fasce migliori suona e manda una notifica. */
export function PromemoriaOrari() {
  const imp = useImpostazioni()
  useEffect(() => {
    if (!imp.promemoriaOrari) return
    const controlla = () => {
      const o = calcolaOrari(transazioniSalvate(), 'locale')
      if (o.vendite < VENDITE_MINIME) return
      const ora = new Date()
      const giorno = (ora.getDay() + 6) % 7
      const fascia = o.migliori.find((f) => f.giorno === giorno && f.ora === Math.floor(ora.getHours() / 2) * 2)
      if (!fascia) return
      const chiave = `${ora.toDateString()} ${fascia.ora}`
      if (localStorage.getItem(CHIAVE_ULTIMO) === chiave) return
      localStorage.setItem(CHIAVE_ULTIMO, chiave)
      if (imp.avvisoSonoro) suonaAvviso()
      if (imp.notifiche)
        notifica(
          t('Sono le tue ore migliori'),
          t('Di solito {giorno} {fascia} vendi molto: controlla che i tuoi ordini siano i migliori.', {
            giorno: nomeGiorno(fascia.giorno),
            fascia: testoFascia(fascia.ora),
          }),
          undefined,
          '#/ordini/ordini',
        )
    }
    controlla()
    const id = setInterval(controlla, 60_000)
    return () => clearInterval(id)
  }, [imp.promemoriaOrari, imp.avvisoSonoro, imp.notifiche])
  return null
}
