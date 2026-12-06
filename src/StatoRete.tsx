// Avvisi in cima alla pagina: senza connessione, e quando il browser non riesce a salvare i dati.
import { useEffect, useState } from 'react'
import { cambiaImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'
import { useInLinea } from './lib/rete'
import { ascoltaScrittura, chiudiSegnale, problemaScrittura, type ProblemaScrittura } from './lib/spazio'

const ora = (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })

export default function StatoRete() {
  const { inLinea, daQuando } = useInLinea()
  const [problema, setProblema] = useState<ProblemaScrittura | null>(problemaScrittura())
  useEffect(() => ascoltaScrittura(setProblema), [])

  return (
    <>
      {!inLinea && (
        <div className="avviso-rete" role="status">
          <b>📴 {t('Offline dalle {ora}', { ora: ora(daQuando) })}</b>{' '}
          {t('Puoi guardare quello che è salvato in questo browser (storico, contabilità, lotti, simulazioni), con la data di ogni dato. Prezzi, ordini e occasioni non si aggiornano: quelli che vedi sono vecchi e non sono occasioni nuove.')}
        </div>
      )}
      {problema && (
        <div className="errore avviso-rete" role="alert">
          <b>
            {problema.pieno
              ? t('Lo spazio del browser è pieno: le ultime modifiche non sono state salvate.')
              : t('Il browser non ha salvato le ultime modifiche.')}
          </b>{' '}
          {t('Restano in uso finché la pagina è aperta. In Personaggio → Spazio e dati puoi fare una copia di sicurezza e spostare i personaggi parcheggiati per liberare spazio.')}
          <div className="azioni">
            <button
              onClick={() => {
                cambiaImpostazioni({ gruppo: 'personaggio', schedaPersonaggio: 'base' })
                chiudiSegnale()
                setTimeout(() => document.getElementById('spazio-dati')?.scrollIntoView({ behavior: 'smooth' }), 100)
              }}
            >
              {t('Vai a Spazio e dati')}
            </button>
            <button onClick={chiudiSegnale}>{t('Chiudi')}</button>
          </div>
        </div>
      )}
    </>
  )
}
