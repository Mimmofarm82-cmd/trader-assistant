import { useEffect, useState } from 'react'
import { OMEGA } from './config'
import { esiGet, formattaBreve as breve, formattaNumero } from './lib/esi'
import { t } from './lib/lingua'
import { aggiornaStorico } from './lib/profitti'
import { statistiche } from './lib/traguardi'

const GIORNO = 86_400_000

interface OrdinePlex {
  is_buy_order: boolean
  price: number
}

/** Quanto costa l'Omega in ISK con il PLEX di oggi e quanti giorni di trading servono per pagarlo. */
export default function Omega({ characterId }: { characterId: number }) {
  const [prezzo, setPrezzo] = useState<number | null>(null)
  const [alGiorno, setAlGiorno] = useState<number | null>(null)
  const [errore, setErrore] = useState<string | null>(null)

  useEffect(() => {
    esiGet<OrdinePlex[]>(`/markets/${OMEGA.regionePlex}/orders?type_id=${OMEGA.plex}&order_type=sell`)
      .then((o) => setPrezzo(o.length ? Math.min(...o.map((x) => x.price)) : null))
      .catch((e: Error) => setErrore(e.message))
    aggiornaStorico(characterId)
      .then(({ transazioni, registro }) => {
        const da = new Date(Date.now() - 30 * GIORNO).toISOString().slice(0, 10)
        const giorni = statistiche(transazioni, registro, 0).giorni.filter((g) => g.data >= da)
        setAlGiorno(giorni.reduce((a, g) => a + g.profitto, 0) / 30)
      })
      .catch(() => setAlGiorno(null))
  }, [characterId])

  return (
    <div className="pannello blocco">
      <h3>{t('Omega con gli ISK')}</h3>
      <p className="tenue piccolo">
        {t('Nel negozio del gioco l’Omega si paga anche in PLEX, e il PLEX si compra con gli ISK al mercato. Prezzo del PLEX: l’offerta più bassa di adesso.')}
      </p>
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {prezzo === null && !errore && <p className="tenue">{t('Calcolo…')}</p>}
      {prezzo !== null && (
        <>
          <p>{t('1 PLEX costa {isk} ISK.', { isk: breve(prezzo) })}</p>
          <div className="tabella-scorre">
            <table className="tabella-minerale">
              <thead>
                <tr>
                  <th scope="col">{t('Omega')}</th>
                  <th scope="col">PLEX</th>
                  <th scope="col">{t('Costo in ISK')}</th>
                  <th scope="col">{t('Al mese')}</th>
                  {alGiorno !== null && alGiorno > 0 && <th scope="col">{t('Giorni di trading')}</th>}
                </tr>
              </thead>
              <tbody>
                {OMEGA.pacchetti.map((p) => {
                  const isk = p.plex * prezzo
                  return (
                    <tr key={p.mesi}>
                      <th scope="row">{p.mesi === 1 ? t('1 mese') : t('{n} mesi', { n: p.mesi })}</th>
                      <td>{formattaNumero(p.plex)}</td>
                      <td>{breve(isk)}</td>
                      <td>{breve(isk / p.mesi)}</td>
                      {alGiorno !== null && alGiorno > 0 && <td>{formattaNumero(Math.ceil(isk / alGiorno))}</td>}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {alGiorno !== null && alGiorno > 0 ? (
            <p>
              {t('Negli ultimi 30 giorni hai guadagnato in media {isk} ISK al giorno: un mese di Omega ti costa {giorni} giorni di guadagno.', {
                isk: breve(alGiorno),
                giorni: formattaNumero(Math.ceil((OMEGA.pacchetti[0].plex * prezzo) / alGiorno)),
              })}
            </p>
          ) : (
            <p className="tenue">{t('Quando avrai qualche giorno di guadagni ti dirò anche quanti giorni di trading servono per pagarlo.')}</p>
          )}
          <p className="tenue piccolo">
            {t('I PLEX per ogni pacchetto sono indicativi: controllali nel negozio del gioco prima di comprare. Compri e paghi tu nel gioco.')}
          </p>
        </>
      )}
    </div>
  )
}
