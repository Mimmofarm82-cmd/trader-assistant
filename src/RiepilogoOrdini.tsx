import { cambiaImpostazioni, type Impostazioni } from './lib/impostazioni'
import { formattaIsk, formattaNumero } from './lib/esi'
import { locale, t } from './lib/lingua'
import { riassunto, useMieiOrdini } from './lib/mieiOrdini'

/** In Inizio: i tuoi ordini di acquisto e di vendita in due riquadri; premi per vederli. */
export default function RiepilogoOrdini({ incorporato = false }: { incorporato?: boolean }) {
  const ultimi = useMieiOrdini()
  const vai = (filtroOrdini: Impostazioni['filtroOrdini']) =>
    cambiaImpostazioni({ gruppo: 'ordini', schedaOrdini: 'ordini', filtroOrdini })

  return (
    // Dentro lo spazio di lavoro il titolo e la cornice li mette il pannello
    <section
      className={incorporato ? 'riepilogo-ordini' : 'pannello blocco riepilogo-ordini'}
      aria-labelledby={incorporato ? undefined : 'riepilogo-ordini-titolo'}
    >
      {!incorporato && (
        <h2 id="riepilogo-ordini-titolo">
          <span aria-hidden="true">📋</span> {t('I tuoi ordini al mercato')}
        </h2>
      )}
      {!ultimi ? (
        <p className="tenue">{t('Carico i tuoi ordini…')}</p>
      ) : ultimi.ordini.length === 0 ? (
        <p className="tenue">{t('Non hai ordini aperti al mercato.')}</p>
      ) : (
        <>
          <div className="riepilogo-lati">
            {[true, false].map((acquisto) => {
              const r = riassunto(ultimi.ordini, acquisto)
              const quota = r.pezziTotali ? r.pezziFatti / r.pezziTotali : 0
              return (
                <button
                  key={String(acquisto)}
                  className={`lato-riquadro ${acquisto ? 'lato-acquisto' : 'lato-vendita'}`}
                  onClick={() => vai(acquisto ? 'acquisto' : 'vendita')}
                >
                  <span className="lato-titolo">
                    <span aria-hidden="true">{acquisto ? '📥' : '📤'}</span>{' '}
                    {acquisto ? t('Acquisto') : t('Vendita')}
                  </span>
                  <span className="lato-numero">
                    {r.quanti === 1 ? t('1 ordine') : t('{n} ordini', { n: r.quanti })}
                  </span>
                  <span className="piccolo">
                    {acquisto ? t('ISK impegnati') : t('Valore in vendita')}: <b>{formattaIsk(r.isk)}</b>
                  </span>
                  {r.quanti > 0 && (
                    <span className="piccolo">
                      {acquisto
                        ? t('Comprati {fatti} pezzi su {totali}', {
                            fatti: formattaNumero(r.pezziFatti),
                            totali: formattaNumero(r.pezziTotali),
                          })
                        : t('Venduti {fatti} pezzi su {totali}', {
                            fatti: formattaNumero(r.pezziFatti),
                            totali: formattaNumero(r.pezziTotali),
                          })}
                      <span className={`barra-riempimento ${acquisto ? 'acquisto' : 'vendita'}`} aria-hidden="true">
                        <span style={{ width: `${quota * 100}%` }} />
                      </span>
                    </span>
                  )}
                  <span className={`piccolo ${r.superati ? 'negativo' : 'positivo'}`}>
                    {r.superati
                      ? r.superati === 1
                        ? '⚠ ' + t('1 superato')
                        : '⚠ ' + t('{n} superati', { n: r.superati })
                      : r.quanti
                        ? '✔ ' + t('nessuno superato')
                        : ''}
                  </span>
                </button>
              )
            })}
          </div>
          <p className="tenue piccolo">
            {t('Aggiornati alle {ora}. Premi un riquadro per vedere gli ordini.', {
              ora: ultimi.ora.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
            })}
          </p>
        </>
      )}
    </section>
  )
}
