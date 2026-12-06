import { useState } from 'react'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'
import { parametriPer } from './lib/profiliRaffinazione'

const comeTesto = (frazione: number) => (Math.round(frazione * 10000) / 100).toLocaleString(locale, { maximumFractionDigits: 2 })
const leggi = (s: string) => Number(s.trim().replace(',', '.'))

/**
 * Resa base e tassa per una stazione o struttura precisa (dove sta la merce). Valgono solo lì;
 * senza, si usano i valori generali, e lo dico.
 */
export function ProfiloLuogo({ luogo, nome }: { luogo: number; nome: string }) {
  const imp = useImpostazioni()
  const p = parametriPer(luogo, imp.profiliRaffinazione, { resa: imp.resaBaseRaffinazione, tassa: imp.tassaRaffinazione })
  const [base, setBase] = useState(() => comeTesto(p.resa))
  const [tassa, setTassa] = useState(() => comeTesto(p.tassa))
  const baseOk = base.trim() !== '' && leggi(base) > 0 && leggi(base) <= 100
  const tassaOk = tassa.trim() !== '' && leggi(tassa) >= 0 && leggi(tassa) <= 100
  const salva = (b: string, x: string, confermato: boolean) => {
    const rb = leggi(b)
    const rt = leggi(x)
    if (b.trim() && x.trim() && rb > 0 && rb <= 100 && rt >= 0 && rt <= 100)
      cambiaImpostazioni({ profiliRaffinazione: { ...imp.profiliRaffinazione, [String(luogo)]: { resa: rb / 100, tassa: rt / 100, confermato } } })
  }
  const togli = () => {
    const altri = { ...imp.profiliRaffinazione }
    delete altri[String(luogo)]
    cambiaImpostazioni({ profiliRaffinazione: altri })
    setBase(comeTesto(imp.resaBaseRaffinazione))
    setTassa(comeTesto(imp.tassaRaffinazione))
  }
  return (
    <fieldset className="profilo-raffinazione">
      <legend>{t('Raffinazione a {luogo}', { luogo: nome })}</legend>
      <p className="piccolo tenue" role="status">
        {p.origine === 'generale'
          ? t('Uso i valori generali: questo posto non ha valori suoi. Scrivili qui se la sua resa o la sua tassa sono diverse.')
          : p.confermato
            ? t('Valori di questo posto, controllati nel gioco.')
            : t('Valori di questo posto, non ancora controllati nel gioco.')}
      </p>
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
            salva(e.target.value, tassa, false)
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
            salva(base, e.target.value, false)
          }}
        />
      </label>
      <label className="scelta">
        <input
          type="checkbox"
          checked={p.origine === 'luogo' && p.confermato}
          disabled={!baseOk || !tassaOk}
          onChange={(e) => salva(base, tassa, e.target.checked)}
        />{' '}
        {t('Li ho controllati nella finestra di raffinazione del gioco')}
      </label>
      {p.origine === 'luogo' && <button onClick={togli}>{t('Usa i valori generali')}</button>}
    </fieldset>
  )
}

/**
 * Resa base e tassa generali, per i posti che non hanno valori propri. Si salvano nelle
 * impostazioni, così valgono per «Minerale», «Il mio mining» e «Cosa farne» insieme.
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
          {t('Resa base generale (%)')} {!baseOk && <em>{t('da correggere')}</em>}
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
          {t('Tassa di raffinazione generale (%)')} {!tassaOk && <em>{t('da correggere')}</em>}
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
