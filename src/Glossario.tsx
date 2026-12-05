import { useMemo, useState } from 'react'
import { GLOSSARIO } from './lib/glossario'
import { locale, t } from './lib/lingua'

export default function Glossario() {
  const [cerca, setCerca] = useState('')
  const voci = useMemo(() => {
    const q = cerca.trim().toLocaleLowerCase(locale)
    return GLOSSARIO.map((v) => ({ termine: v.termine(), spiegazione: v.spiegazione() }))
      .filter((v) => !q || v.termine.toLocaleLowerCase(locale).includes(q) || v.spiegazione.toLocaleLowerCase(locale).includes(q))
      .sort((a, b) => a.termine.localeCompare(b.termine, locale))
  }, [cerca])

  return (
    <section className="glossario">
      <p className="tenue piccolo">{t('Le parole di EVE e del programma spiegate semplici. Scrivi una parola per cercarla.')}</p>
      <label className="glossario-cerca">
        <span className="etichetta">{t('Cerca una parola')}</span>
        <input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={t('es. margine')} />
      </label>
      {voci.length === 0 ? (
        <p className="tenue">{t('Nessuna parola trovata.')}</p>
      ) : (
        <dl className="glossario-elenco">
          {voci.map((v) => (
            <div key={v.termine}>
              <dt>{v.termine}</dt>
              <dd className="piccolo">{v.spiegazione}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
