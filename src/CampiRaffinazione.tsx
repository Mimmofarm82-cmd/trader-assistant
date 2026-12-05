import { useState } from 'react'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'

const comeTesto = (frazione: number) => (Math.round(frazione * 10000) / 100).toLocaleString(locale, { maximumFractionDigits: 2 })
const leggi = (s: string) => Number(s.trim().replace(',', '.'))

/**
 * Resa base e tassa del posto dove raffini. Si salvano nelle impostazioni, così valgono
 * per «Minerale», «Il mio mining» e «Cosa farne» insieme.
 */
export default function CampiRaffinazione() {
  const imp = useImpostazioni()
  const [base, setBase] = useState(() => comeTesto(imp.resaBaseRaffinazione))
  const [tassa, setTassa] = useState(() => comeTesto(imp.tassaRaffinazione))
  const baseOk = base.trim() !== '' && leggi(base) > 0 && leggi(base) <= 100
  const tassaOk = tassa.trim() !== '' && leggi(tassa) >= 0 && leggi(tassa) <= 100

  return (
    <>
      <label>
        <span className={`etichetta ${baseOk ? '' : 'da-correggere'}`}>
          {t('Resa base della struttura (%)')} {!baseOk && <em>{t('da correggere')}</em>}
        </span>
        <input
          inputMode="decimal"
          value={base}
          aria-invalid={!baseOk || undefined}
          onChange={(e) => {
            setBase(e.target.value)
            const n = leggi(e.target.value)
            if (e.target.value.trim() && n > 0 && n <= 100) cambiaImpostazioni({ resaBaseRaffinazione: n / 100 })
          }}
        />
      </label>
      <label>
        <span className={`etichetta ${tassaOk ? '' : 'da-correggere'}`}>
          {t('Tassa di raffinazione (%)')} {!tassaOk && <em>{t('da correggere')}</em>}
        </span>
        <input
          inputMode="decimal"
          value={tassa}
          aria-invalid={!tassaOk || undefined}
          onChange={(e) => {
            setTassa(e.target.value)
            const n = leggi(e.target.value)
            if (e.target.value.trim() && n >= 0 && n <= 100) cambiaImpostazioni({ tassaRaffinazione: n / 100 })
          }}
        />
      </label>
    </>
  )
}
