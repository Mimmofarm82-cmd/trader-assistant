// «E se il mercato scende?»: simula uno scenario su tutta la merce rimasta, con i compratori letti
// adesso. È una simulazione: non cambia lotti, ordini, preferenze o dati salvati.
import { useEffect, useMemo, useState } from 'react'
import { CAPITALE_TRADING } from './config'
import { esiGet, formattaIsk, formattaNumero } from './lib/esi'
import { locale, t } from './lib/lingua'
import type { RisultatoLiquidazione } from './lib/liquidazione'
import { categoriaDi } from './lib/occasioni'
import { SCENARIO_NEUTRO, simulaPatrimonio, type Posizione } from './lib/scenari'

interface Props {
  characterId: number
  r: RisultatoLiquidazione
  tassaVendita: number
  costoDi: (typeId: number, luogo: number) => number
  nome: (typeId: number) => string
}

const percento = (n: number) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(n)

/** Campo in percentuale da 0 a 100: un valore fuori dai limiti è «da correggere». */
function useCampoPercento(iniziale: string) {
  const [testo, setTesto] = useState(iniziale)
  const n = Number(testo.trim().replace(',', '.'))
  const ok = testo.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 100
  return { testo, setTesto, ok, valore: ok ? n / 100 : 0 }
}

export default function SimulaScenario({ characterId, r, tassaVendita, costoDi, nome }: Props) {
  const [categorie, setCategorie] = useState<Map<number, string>>(new Map())
  const [liquido, setLiquido] = useState<number | null>(null)
  const ribasso = useCampoPercento('10')
  const ridotti = useCampoPercento('30')
  const tassaExtra = useCampoPercento('0')
  const extra = useCampoPercento('0')
  const [bersaglio, setBersaglio] = useState('') // «c:Categoria» oppure «o:typeId»

  useEffect(() => {
    let vivo = true
    const ids = [...new Set(r.righe.map((x) => x.typeId))]
    Promise.all(ids.map((id) => categoriaDi(id).then((c) => [id, c ?? t('Altro')] as const).catch(() => [id, t('Altro')] as const))).then(
      (c) => vivo && setCategorie(new Map(c)),
    )
    esiGet<number>(`/characters/${characterId}/wallet`, true)
      .then((s) => vivo && setLiquido(s))
      .catch(() => vivo && setLiquido(null))
    return () => {
      vivo = false
    }
  }, [r, characterId])

  const posizioni: Posizione[] = useMemo(
    () =>
      r.righe.map((x) => ({
        typeId: x.typeId,
        luogo: x.luogo,
        categoria: categorie.get(x.typeId) ?? t('Altro'),
        pezzi: x.pezzi,
        costo: costoDi(x.typeId, x.luogo),
        liquidazione: x,
      })),
    [r, categorie, costoDi],
  )
  const tuttoOk = ribasso.ok && ridotti.ok && tassaExtra.ok && extra.ok
  const esito = useMemo(() => {
    if (!tuttoOk) return null
    const perCategoria: Record<string, number> = {}
    const perOggetto: Record<number, number> = {}
    if (bersaglio.startsWith('c:')) perCategoria[bersaglio.slice(2)] = extra.valore
    if (bersaglio.startsWith('o:')) perOggetto[Number(bersaglio.slice(2))] = extra.valore
    return simulaPatrimonio(
      posizioni,
      { ...SCENARIO_NEUTRO, ribasso: ribasso.valore, compratoriRidotti: ridotti.valore, tassaVenditaExtra: tassaExtra.valore, perCategoria, perOggetto },
      liquido ?? 0,
      tassaVendita,
      CAPITALE_TRADING,
    )
  }, [tuttoOk, posizioni, ribasso.valore, ridotti.valore, tassaExtra.valore, extra.valore, bersaglio, liquido, tassaVendita])

  const campo = (etichetta: string, c: ReturnType<typeof useCampoPercento>) => (
    <label>
      <span className={`etichetta ${c.ok ? '' : 'da-correggere'}`}>
        {etichetta} {!c.ok && <em>{t('da correggere')}</em>}
      </span>
      <input inputMode="decimal" value={c.testo} aria-invalid={!c.ok || undefined} onChange={(e) => c.setTesto(e.target.value)} />
    </label>
  )
  const segno = (n: number) => (n >= 0 ? 'positivo' : 'negativo')
  const nomiCategorie = [...new Set(posizioni.map((p) => p.categoria))].sort()

  return (
    <div className="pannello blocco simula-scenario">
      <h3>{t('E se il mercato scende? (simulazione)')}</h3>
      <p className="tenue piccolo">
        {t('Applico lo scenario ai compratori letti adesso per la merce rimasta. Non cambia lotti, ordini o impostazioni. Le ipotesi le scegli tu: non dico quanto sono probabili. Valori da 0 a 100.')}
      </p>
      <div className="campi-libera">
        {campo(t('Prezzi dei compratori in calo (%)'), ribasso)}
        {campo(t('Compratori che spariscono (%)'), ridotti)}
        {campo(t('Tassa di vendita in più (punti %)'), tassaExtra)}
      </div>
      <div className="campi-libera">
        <label>
          <span className="etichetta">{t('Calo in più solo per')}</span>
          <select value={bersaglio} onChange={(e) => setBersaglio(e.target.value)}>
            <option value="">{t('nessuno')}</option>
            {nomiCategorie.map((c) => (
              <option key={'c' + c} value={'c:' + c}>
                {t('Categoria: {c}', { c })}
              </option>
            ))}
            {[...new Set(posizioni.map((p) => p.typeId))].map((id) => (
              <option key={'o' + id} value={'o:' + id}>
                {t('Oggetto: {o}', { o: nome(id) })}
              </option>
            ))}
          </select>
        </label>
        {bersaglio !== '' && campo(t('Calo in più (%)'), extra)}
      </div>

      {esito && (
        <>
          <ul className="piccolo voci-conto">
            <li>
              {t('Valore contabile (quanto hai pagato la merce): {isk}', { isk: formattaIsk(esito.costo) })}
            </li>
            <li>
              {t('Vendendo subito, oggi: {oggi}; nello scenario: {scenario}.', {
                oggi: formattaIsk(esito.liquidabileOggi),
                scenario: formattaIsk(esito.liquidabileScenario),
              })}
            </li>
            <li className={segno(esito.risultato)}>
              {t('Risultato dello scenario sul costo della merce: {isk} (i pezzi senza compratori contano come non recuperati).', {
                isk: formattaIsk(esito.risultato),
              })}
            </li>
            <li>{t('Capitale che resta bloccato in merce senza compratori: {isk}', { isk: formattaIsk(esito.capitaleBloccato) })}</li>
            <li>
              {liquido === null
                ? t('Saldo del portafoglio non letto: la liquidità dopo lo scenario non è calcolata.')
                : t('ISK liquidi dopo aver venduto tutto il vendibile: {isk}', { isk: formattaIsk(esito.liquiditaDopo) })}
            </li>
            {/* senza saldo letto i limiti di riserva e per oggetto non sono verificabili: non li mostro */}
            {(liquido === null ? [] : esito.vincoli).map((v, i) => (
              <li key={i} className="negativo">
                {v.tipo === 'riserva'
                  ? t('Riserva liquida sotto il {q}: hai {v}, servirebbero {l}.', {
                      q: percento(CAPITALE_TRADING.riserva),
                      v: formattaIsk(v.valore),
                      l: formattaIsk(v.limite),
                    })
                  : t('{o} vale più del {q} del patrimonio dello scenario ({v} su un massimo di {l}).', {
                      o: nome(v.typeId ?? 0),
                      q: percento(CAPITALE_TRADING.quotaOggetto),
                      v: formattaIsk(v.valore),
                      l: formattaIsk(v.limite),
                    })}
              </li>
            ))}
          </ul>
          <div className="tabella-scorre">
            <table className="tabella-minerale">
              <caption className="tenue piccolo">{t('Dalla posizione più vulnerabile')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('Oggetto')}</th>
                  <th scope="col">{t('Calo applicato')}</th>
                  <th scope="col">{t('Vendibili')}</th>
                  <th scope="col">{t('Bloccati')}</th>
                  <th scope="col">{t('Incasso netto')}</th>
                  <th scope="col">{t('Rispetto al costo')}</th>
                </tr>
              </thead>
              <tbody>
                {esito.posizioni.map((e) => (
                  <tr key={`${e.typeId}:${e.luogo}`}>
                    <th scope="row">{nome(e.typeId)}</th>
                    <td>{percento(e.ribasso)}</td>
                    <td>{formattaNumero(e.vendibili)}</td>
                    <td className={e.bloccati > 0 ? 'negativo' : ''}>{formattaNumero(e.bloccati)}</td>
                    <td>{formattaIsk(e.incasso)}</td>
                    <td className={segno(e.perdita)}>{formattaIsk(e.perdita)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="tenue piccolo">
            {t('Conto solo la merce comprata (lotti di trading). Le commissioni già pagate restano nel risultato passato; i limiti di riserva e per oggetto sono quelli del piano del capitale, provvisori.')}
          </p>
        </>
      )}
    </div>
  )
}
