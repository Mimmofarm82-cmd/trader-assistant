import { useEffect, useMemo, useState } from 'react'
import { SCENARI_TRADING, type ScenarioTrading } from './config'
import { useRiempiUnaVolta } from './lib/riempiUnaVolta'
import { esiGet, formattaIsk, formattaNumero } from './lib/esi'
import { dividi, QUOTA_MASSIMA } from './lib/divisione'
import { locale, t } from './lib/lingua'
import type { Occasione } from './lib/occasioni'
import type { Punteggio } from './lib/punteggio'
import { caricaSkill, ordiniMassimi } from './lib/skill'

const milioni = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n / 1_000_000) + ' M'

/** Propone quanto mettere su ogni occasione con il capitale che vuoi investire. */
export default function Divisione({
  characterId,
  saldo,
  occasioni,
  confronto,
}: {
  characterId: number
  saldo: number | null
  occasioni: { o: Occasione; p: Punteggio }[]
  confronto?: Record<ScenarioTrading, { o: Occasione; p: Punteggio }[]>
}) {
  const [capitale, setCapitale] = useState('')
  const [ordiniLiberi, setOrdiniLiberi] = useState<number | null>(null)

  useRiempiUnaVolta(saldo !== null, () =>
    setCapitale((v) => (v === '' ? String(Math.max(1, Math.floor(saldo! / 1_000_000))) : v)),
  )

  useEffect(() => {
    Promise.all([caricaSkill(characterId), esiGet<unknown[]>(`/characters/${characterId}/orders`, true)])
      .then(([s, o]) => setOrdiniLiberi(Math.max(0, ordiniMassimi(s) - o.length)))
      .catch(() => setOrdiniLiberi(null))
  }, [characterId])

  const valore = Number(capitale.replace(',', '.')) * 1_000_000
  const valido = capitale.trim() !== '' && valore > 0
  const d = useMemo(() => (valido ? dividi(occasioni, valore, ordiniLiberi) : null), [occasioni, valore, valido, ordiniLiberi])
  // Confronto fra scenari: lo STESSO capitale diviso davvero in ognuno (riserva, commissioni, limiti,
  // ordini liberi), non la somma di occasioni indipendenti.
  const perScenario = useMemo(
    () =>
      valido && confronto
        ? (Object.keys(SCENARI_TRADING) as ScenarioTrading[]).map((k) => ({ k, d: dividi(confronto[k], valore, ordiniLiberi) }))
        : null,
    [confronto, valore, valido, ordiniLiberi],
  )

  return (
    <details className="pannello divisione">
      <summary>
        <b>{t('Come dividere il budget')}</b>{' '}
        <span className="tenue piccolo">{t('quanto mettere su ogni occasione')}</span>
      </summary>
      <div className="filtri">
        <label>
          <span className={`etichetta ${valido ? '' : 'da-correggere'}`}>
            {t('Capitale da investire (milioni ISK)')} {!valido && <em>{t('da correggere')}</em>}
          </span>
          <input inputMode="decimal" value={capitale} aria-invalid={!valido || undefined} onChange={(e) => setCapitale(e.target.value)} />
        </label>
      </div>
      <p className="tenue piccolo">
        {t('Il piano conserva il 20% liquido e limita le nuove proposte per categoria. Gli ordini liberi devono essere verificati.')}{' '}
        {t('Le esposizioni già aperte e il magazzino vanno inclusi separatamente prima di aumentare gli investimenti.')}{' '}
        {t(
          'Prima le occasioni che rendono di più per ogni ISK, al massimo il {quota} del capitale su un oggetto solo, e solo quante ne puoi seguire con gli ordini liberi (ogni oggetto ne usa due: acquisto e vendita).',
          { quota: new Intl.NumberFormat(locale, { style: 'percent' }).format(QUOTA_MASSIMA) },
        )}
        {ordiniLiberi !== null && ' ' + t('Ordini liberi adesso: {n}.', { n: ordiniLiberi })}
      </p>
      {d && d.parti.length === 0 && (
        <p className="tenue">
          {ordiniLiberi === null
            ? t('Ordini disponibili non verificati: il piano resta in attesa, non presume slot illimitati.')
            : ordiniLiberi === 0
            ? t('Non hai ordini liberi: chiudi qualche ordine o allena Trade e Retail.')
            : t('Nessuna occasione da dividere: cerca prima le occasioni qui sotto.')}
        </p>
      )}
      {d && d.parti.length > 0 && (
        <>
          <div className="tabella-scorre">
            <table className="tabella-minerale">
              <thead>
                <tr>
                  <th scope="col">{t('Oggetto')}</th>
                  <th scope="col">{t('ISK da investire')}</th>
                  <th scope="col">{t('Pezzi da comprare')}</th>
                  <th scope="col">{t('Profitto atteso al giorno')}</th>
                </tr>
              </thead>
              <tbody>
                {d.parti.map((x) => (
                  <tr key={x.o.typeId}>
                    <th scope="row">{x.o.nome}</th>
                    <td>{milioni(x.isk)}</td>
                    <td>{formattaNumero(x.pezzi)}</td>
                    <td className="positivo">{formattaIsk(x.profitto)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            {t('Investi {investito} su {n} oggetti, restano liberi {liberi}. Profitto atteso: circa {profitto} al giorno.', {
              investito: milioni(d.investito),
              n: d.parti.length,
              liberi: milioni(d.liberi),
              profitto: formattaIsk(d.profitto),
            })}
          </p>
          {d.liberi > d.investito * 0.2 && !d.fermatoDagliOrdini && (
            <p className="tenue piccolo">
              {t('Restano molti ISK liberi: le occasioni di adesso non reggono di più. Alza il budget per oggetto e cerca di nuovo per trovarne altre.')}
            </p>
          )}
          {d.fermatoDagliOrdini && (
            <p className="tenue piccolo">{t('Mi sono fermato perché gli ordini liberi sono finiti.')}</p>
          )}
        </>
      )}
      {perScenario && (
        <div className="confronto-scenari">
          <h4>{t('Confronto fra scenari dei volumi')}</h4>
          <p className="tenue piccolo">
            {t(
              'Simulazione, non guadagni osservati: lo stesso capitale di {capitale} diviso in ogni scenario con la riserva, le commissioni, i limiti per oggetto e categoria e gli ordini liberi. Tutte le quote sono provvisorie.',
              { capitale: milioni(valore) },
            )}
          </p>
          {ordiniLiberi === null ? (
            <p className="tenue piccolo">{t('Ordini disponibili non verificati: il piano resta in attesa, non presume slot illimitati.')}</p>
          ) : (
            <div className="tabella-scorre">
              <table className="tabella-minerale">
                <thead>
                  <tr>
                    <th scope="col">{t('Scenario')}</th>
                    <th scope="col">{t('Quote ipotizzate')}</th>
                    <th scope="col">{t('Oggetti nel piano')}</th>
                    <th scope="col">{t('Investiti')}</th>
                    <th scope="col">{t('Restano liberi')}</th>
                    <th scope="col">{t('Profitto simulato al giorno')}</th>
                  </tr>
                </thead>
                <tbody>
                  {perScenario.map(({ k, d: x }) => (
                    <tr key={k}>
                      <th scope="row">{nomeScenario(k)}</th>
                      <td>
                        {t('stazione {stazione}, tu {personale}', {
                          stazione: percento(SCENARI_TRADING[k].quotaStazione),
                          personale: percento(SCENARI_TRADING[k].quotaPersonale),
                        })}
                      </td>
                      <td>{formattaNumero(x.parti.length)}</td>
                      <td>{milioni(x.investito)}</td>
                      <td>{milioni(x.liberi)}</td>
                      <td>{formattaIsk(x.profitto)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </details>
  )
}

const percento = (n: number) => new Intl.NumberFormat(locale, { style: 'percent' }).format(n)

/** Nome dello scenario dei volumi, nella lingua scelta. */
export function nomeScenario(k: ScenarioTrading): string {
  return k === 'prudente' ? t('Prudente (riferimento)') : k === 'intermedio' ? t('Intermedio') : t('Ottimistico')
}
