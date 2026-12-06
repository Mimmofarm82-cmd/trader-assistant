// Campanella in alto, sempre visibile: dice se le notifiche sono attive su questo dispositivo,
// le accende con un tocco e manda una notifica di prova.
import { useState } from 'react'
import { attivaNotifiche, notifica, percheNoNotifiche } from './lib/avvisi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'

export default function CampanellaNotifiche() {
  const imp = useImpostazioni()
  const [aperto, setAperto] = useState(false)
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const permesso = 'Notification' in window && Notification.permission === 'granted'
  const attive = imp.notifiche && permesso

  const accendi = async () => {
    const ok = await attivaNotifiche()
    cambiaImpostazioni({ notifiche: ok })
    if (ok) {
      notifica(t('Notifiche attive'), t('Da adesso ti avviso qui di acquisti, vendite, ordini superati ed errori di prezzo.'), {
        tag: 'prova',
      })
      setMessaggio(t('Fatto: ti ho mandato una notifica di prova.'))
    } else setMessaggio(percheNoNotifiche())
  }

  return (
    <div className="campanella">
      <button
        className={attive ? '' : 'spenta'}
        aria-expanded={aperto}
        aria-label={attive ? t('Notifiche attive') : t('Notifiche spente')}
        onClick={() => {
          setAperto(!aperto)
          setMessaggio(null)
        }}
      >
        {attive ? '🔔' : '🔕'} <span className="campanella-testo">{attive ? t('Notifiche attive') : t('Notifiche spente')}</span>
      </button>
      {aperto && (
        <div className="campanella-pannello pannello" role="dialog" aria-label={t('Notifiche')}>
          <strong>{attive ? '🔔 ' + t('Notifiche attive su questo dispositivo') : '🔕 ' + t('Notifiche spente su questo dispositivo')}</strong>
          <p className="piccolo">
            {t('Ti avviso di acquisti e vendite, ordini superati o fermi, errori di prezzo e occasioni. Va attivato una volta su ogni dispositivo: computer, telefono, app installata.')}
          </p>
          <div className="azioni">
            {attive ? (
              <>
                <button
                  className="primario"
                  onClick={() => {
                    notifica(t('Prova riuscita'), t('Le notifiche di Trader Assistant arrivano su questo dispositivo.'), { tag: 'prova' })
                    setMessaggio(t('Inviata: se non la vedi, controlla che il sistema non blocchi le notifiche del browser.'))
                  }}
                >
                  {t('Manda una notifica di prova')}
                </button>
                <button onClick={() => cambiaImpostazioni({ notifiche: false })}>{t('Spegni')}</button>
              </>
            ) : (
              <button className="primario" onClick={accendi}>
                {t('Attiva le notifiche')}
              </button>
            )}
          </div>
          {messaggio && (
            <p className="messaggio piccolo" role="status">
              {messaggio}
            </p>
          )}
          <p className="tenue piccolo">
            {t('Arrivano finché il programma resta aperto, anche in secondo piano. Sul telefono il sistema lo mette in pausa poco dopo che cambi app.')}
          </p>
        </div>
      )}
    </div>
  )
}
