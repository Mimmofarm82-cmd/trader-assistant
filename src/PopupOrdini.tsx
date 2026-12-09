// Riquadri in alto a destra per ogni acquisto o vendita avvenuti: restano finché non premi «OK».
import { useEffect, useState } from 'react'
import { attivaNotifiche, numeroSullIcona, percheNoNotifiche } from './lib/avvisi'
import { iconaOggetto } from './lib/esi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'
import { chiudiPopup, chiudiTuttiPopup, testoPopup, testoProfitto, titoloPopup, usePopupOrdini } from './lib/popupOrdini'

const VISIBILI = 3

export default function PopupOrdini() {
  const popup = usePopupOrdini()
  const imp = useImpostazioni()
  const [negato, setNegato] = useState<string | null>(null)
  // Il numero sull'icona dell'app installata: quanti acquisti e vendite aspettano il tuo «OK»
  useEffect(() => numeroSullIcona(popup.length), [popup.length])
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
            <span aria-hidden="true">{p.tipo === 'acquisto' ? '🛒' : p.tipo === 'verifica' ? '❔' : '💰'}</span>
            <strong>{titoloPopup(p)}</strong>
            <span className="tenue piccolo">{ora(p.quando)}</span>
          </div>
          <div className="po-corpo">
            <img src={iconaOggetto(p.typeId, 32)} alt="" width={32} height={32} />
            <span>
              {testoPopup(p, false)}
              {testoProfitto(p) && (
                <strong className={`po-profitto ${p.profitto == null ? 'tenue' : p.profitto >= 0 ? 'guadagno' : 'perdita'}`}>{testoProfitto(p)}</strong>
              )}
            </span>
          </div>
          <div className="azioni">
            <button className="primario" onClick={() => chiudiPopup(p.id)}>
              {t('OK')}
            </button>
            {p.tipo === 'acquisto' && (
              <button
                onClick={() => {
                  chiudiPopup(p.id)
                  cambiaImpostazioni({ gruppo: 'ordini', schedaOrdini: 'rivendere' })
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
            <span className="piccolo negativo">{negato}</span>
          ) : (
            <button
              className="collegamento"
              onClick={async () => {
                const ok = await attivaNotifiche()
                cambiaImpostazioni({ notifiche: ok })
                setNegato(ok ? null : percheNoNotifiche())
              }}
            >
              {t('Ricevili anche come notifica sul computer e sul telefono')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
