// Barra fissa in fondo allo schermo: lo stato degli ordini sempre in vista, in ogni menu,
// e gli errori di prezzo trovati nel tuo hub. Legge quello che il programma controlla già
// da solo: nessuna richiesta in più a CCP.
import { formattaBreve } from './lib/esi'
import { useCoseDaFare } from './lib/daFare'
import { cambiaImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'
import { riassunto, useMieiOrdini } from './lib/mieiOrdini'
import { useAdesso } from './lib/orologio'

export default function BarraOrdini() {
  const ultimi = useMieiOrdini()
  const cose = useCoseDaFare()
  const fermi = cose.filter((c) => c.fonte === 'fermi').length
  const errori = cose.filter((c) => c.fonte === 'errori').length
  const adesso = useAdesso()

  const apri = () => cambiaImpostazioni({ gruppo: 'ordini', schedaOrdini: 'ordini' })

  // Gli errori di prezzo hanno il loro pulsante: portano a «Cosa fare adesso», con prezzo e pezzi
  const pulsanteErrori = errori > 0 && (
    <button className="bo-errori" onClick={() => cambiaImpostazioni({ gruppo: 'inizio' })}>
      💥 {errori === 1 ? t('1 errore di prezzo') : t('{n} errori di prezzo', { n: errori })}
    </button>
  )

  if (!ultimi)
    return (
      <div className="barra-ordini">
        {pulsanteErrori}
        <button className="bo-ordini" onClick={apri} aria-label={t('Apri «I miei ordini»')}>
          <span className="bo-voce tenue">🕒 {t('Controllo degli ordini in corso…')}</span>
        </button>
      </div>
    )

  const acq = riassunto(ultimi.ordini, true)
  const ven = riassunto(ultimi.ordini, false)
  const superati = acq.superati + ven.superati
  const minuti = Math.floor((adesso - ultimi.ora.getTime()) / 60_000)
  const quando = ultimi.inCorso
    ? t('controllo in corso…')
    : minuti < 1
      ? t('controllati adesso')
      : t('controllati {n} min fa', { n: minuti })

  return (
    <div className="barra-ordini">
      {pulsanteErrori}
      <button className="bo-ordini" onClick={apri} aria-label={t('Apri «I miei ordini»')}>
        <span className="bo-voce">
          📥 {acq.quanti === 1 ? t('1 acquisto') : t('{n} acquisti', { n: acq.quanti })}
          <span className="tenue"> · {formattaBreve(acq.isk)} ISK</span>
        </span>
        <span className="bo-voce">
          📤 {ven.quanti === 1 ? t('1 vendita') : t('{n} vendite', { n: ven.quanti })}
          <span className="tenue"> · {formattaBreve(ven.isk)} ISK</span>
        </span>
        <span className={`bo-voce ${superati ? 'bo-allarme' : 'bo-ok'}`}>
          {superati
            ? '⚠ ' + (superati === 1 ? t('1 superato') : t('{n} superati', { n: superati }))
            : '✔ ' + t('nessuno superato')}
        </span>
        {fermi > 0 && (
          <span className="bo-voce bo-attenzione">⏸ {fermi === 1 ? t('1 fermo') : t('{n} fermi', { n: fermi })}</span>
        )}
        <span className="bo-voce tenue">🕒 {quando}</span>
      </button>
    </div>
  )
}
