// Riquadri in alto a destra per ogni acquisto o vendita avvenuti: restano finché non premi «OK».
import { useState } from 'react'
import { attivaNotifiche } from './lib/avvisi'
import { iconaOggetto } from './lib/esi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'
import { chiudiPopup, chiudiTuttiPopup, testoPopup, titoloPopup, usePopupOrdini } from './lib/popupOrdini'

const VISIBILI = 3

export default function PopupOrdini() {
  const popup = usePopupOrdini()
  const imp = useImpostazioni()
  const [negato, setNegato] = useState(false)
  if (!popup.length) return null

  // I più recenti in alto
  const elenco = [...popup].reverse()
  const visibili = elenco.slice(0, VISIBILI)
  const altri = elenco.length - visibili.length
  const ora = (ms: number) =>
    new Date(ms).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

  return (
    <div className="popup-ordini" role="region" aria-label={t('Acquisti e vendite avvenuti')} aria-live="polite">
      {visibili.map((p) => (
        <div key={p.id} className={`popup-ordine ${p.tipo}`}>
          <div className="po-testa">
            <span aria-hidden="true">{p.tipo === 'acquisto' ? '🛒' : '💰'}</span>
            <strong>{titoloPopup(p)}</strong>
            <span className="tenue piccolo">{ora(p.quando)}</span>
          </div>
          <div className="po-corpo">
            <img src={iconaOggetto(p.typeId, 32)} alt="" width={32} height={32} />
            <span>{testoPopup(p)}</span>
          </div>
          <div className="azioni">
            <button className="primario" onClick={() => chiudiPopup(p.id)}>
              {t('OK')}
            </button>
            {p.tipo === 'acquisto' && (
              <button
                onClick={() => {
                  chiudiPopup(p.id)
                  cambiaImpostazioni({ gruppo: 'ordini', schedaOrdini: 'acquisti' })
                }}
              >
                {t('Prepara la vendita')}
              </button>
            )}
          </div>
        </div>
      ))}
      {(altri > 0 || popup.length > 1) && (
        <div className="po-piede">
          {altri > 0 && <span className="tenue piccolo">{t('e altri {n}', { n: altri })}</span>}
          <button onClick={chiudiTuttiPopup}>{t('OK a tutti ({n})', { n: popup.length })}</button>
        </div>
      )}
      {!imp.notifiche && (
        <div className="po-piede">
          {negato ? (
            <span className="piccolo negativo">{t('Il browser non ha dato il permesso per le notifiche.')}</span>
          ) : (
            <button
              className="collegamento"
              onClick={async () => {
                const ok = await attivaNotifiche()
                cambiaImpostazioni({ notifiche: ok })
                setNegato(!ok)
              }}
            >
              {t('Ricevili anche come notifica di Windows')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
