import { useEffect, useMemo, useRef, useState } from 'react'
import { SCENARI_TRADING, TEMPO_TRADING, type ScenarioTrading } from './config'
import { oggettiOggi } from './lib/tempoTrading'
import { capitaleDisponibile, type OrdineCapitale } from './lib/capitale'
import { useRiempiUnaVolta } from './lib/riempiUnaVolta'
import { esiGet, formattaData, formattaIsk, formattaNumero } from './lib/esi'
import { QUOTA_MASSIMA } from './lib/divisione'
import { Annullato, dividiInSottofondo, type RispostaDivisione } from './lib/sottofondo'
import type { Limite } from './lib/ottimizza'
import { testoTempo } from './lib/velocita'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'
import { costruisciLotti } from './lib/lotti'
import { categoriaDi, type Occasione } from './lib/occasioni'
import { leggiOrigini } from './lib/origini'
import { transazioniSalvate } from './lib/profitti'
import type { Punteggio } from './lib/punteggio'
import { caricaSkill, ordiniMassimi } from './lib/skill'

const milioni = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n / 1_000_000) + ' M'

/** Propone quanto mettere su ogni occasione con il capitale che vuoi investire. */
const nomeLimite = (l: Limite) =>
  ({
    volumi: t('scenario dei volumi'),
    oggetto: t('quota per oggetto'),
    categoria: t('quota per categoria'),
    capitale: t('capitale disponibile'),
    'resa-marginale': t('resa che cala'),
  })[l]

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
  const imp = useImpostazioni()
  const fondo = imp.fondiPersonali[String(characterId)] ?? 0
  const [testoFondo, setTestoFondo] = useState(() => (fondo ? String(fondo / 1_000_000) : '0'))
  const [capitale, setCapitale] = useState('')
  const [ordiniLiberi, setOrdiniLiberi] = useState<number | null>(null)
  const [ordini, setOrdini] = useState<{ lista: OrdineCapitale[]; ora: Date } | null>(null)
  const [gruppi, setGruppi] = useState<Map<number, string>>(new Map())

  useEffect(() => {
    Promise.all([
      caricaSkill(characterId),
      esiGet<{ type_id: number; is_buy_order?: boolean; volume_remain: number; escrow?: number }[]>(`/characters/${characterId}/orders`, true),
    ])
      .then(([s, o]) => {
        setOrdiniLiberi(Math.max(0, ordiniMassimi(s) - o.length))
        setOrdini({
          lista: o.map((x) => ({ typeId: x.type_id, acquisto: !!x.is_buy_order, rimanenti: x.volume_remain, escrow: x.escrow })),
          ora: new Date(),
        })
      })
      .catch(() => {
        setOrdiniLiberi(null)
        setOrdini(null)
      })
  }, [characterId])

  // Merce comprata e non venduta, al prezzo pagato (contabilità per lotto sullo storico salvato)
  const lotti = useMemo(() => costruisciLotti(transazioniSalvate(), [], leggiOrigini()).lotti, [])
  const ultimaTransazione = useMemo(() => transazioniSalvate().reduce<string | null>((m, x) => (m === null || x.date > m ? x.date : m), null), [])
  const cap = useMemo(
    () =>
      saldo === null || ordini === null
        ? null
        : capitaleDisponibile(saldo, fondo, ordini.lista, lotti, (id) => gruppi.get(id) ?? t('Altro')),
    [saldo, fondo, ordini, lotti, gruppi],
  )

  // Categoria di mercato degli oggetti già esposti, per i limiti per categoria
  const tipiEsposti = cap?.esposizioni.map((e) => e.typeId).sort((a, b) => a - b).join(',') ?? ''
  useEffect(() => {
    if (!tipiEsposti) return
    let vivo = true
    const ids = tipiEsposti.split(',').map(Number).slice(0, 60)
    Promise.all(ids.map((id) => categoriaDi(id).then((c) => [id, c ?? 'unknown'] as const).catch(() => [id, 'unknown'] as const))).then(
      (r) => vivo && setGruppi(new Map(r)),
    )
    return () => {
      vivo = false
    }
  }, [tipiEsposti])

  useRiempiUnaVolta(cap !== null, () =>
    setCapitale((v) => (v === '' ? String(Math.max(0, Math.floor(cap!.spendibile / 1_000_000))) : v)),
  )

  const valoreFondo = Number(testoFondo.replace(',', '.')) * 1_000_000
  const fondoValido = testoFondo.trim() !== '' && Number.isFinite(valoreFondo) && valoreFondo >= 0
  const salvaFondo = (testo: string) => {
    setTestoFondo(testo)
    const v = Number(testo.replace(',', '.')) * 1_000_000
    if (testo.trim() !== '' && Number.isFinite(v) && v >= 0)
      cambiaImpostazioni({ fondiPersonali: { ...imp.fondiPersonali, [String(characterId)]: v } })
  }

  const richiesto = Number(capitale.replace(',', '.')) * 1_000_000
  const valido = capitale.trim() !== '' && richiesto >= 0 && Number.isFinite(richiesto)
  // Nessuna proposta oltre il capitale spendibile (saldo meno fondo protetto)
  const valore = cap ? Math.min(richiesto, cap.spendibile) : richiesto
  const ridotto = cap !== null && valido && richiesto > cap.spendibile
  const esposizioni = cap?.esposizioni ?? []
  // «Poco lavoro»: non più oggetti di quanti ne segui con il tempo di oggi
  const massimoOggetti = imp.obiettivo === 'pocoLavoro' ? oggettiOggi(imp.tempoTrading, TEMPO_TRADING) : null
  // Il piano si calcola in un Web Worker: la pagina resta reattiva e un calcolo vecchio non
  // sovrascrive mai quello nuovo (ogni richiesta ha il suo id).
  const [piano, setPiano] = useState<RispostaDivisione | null>(null)
  const [avanzamento, setAvanzamento] = useState<number | null>(null)
  const [annullato, setAnnullato] = useState(false)
  const [erroreCalcolo, setErroreCalcolo] = useState<string | null>(null)
  const lavoro = useRef<{ annulla: () => void } | null>(null)
  const [giro, setGiro] = useState(0) // per rifare il calcolo dopo un annullamento
  useEffect(() => {
    setAnnullato(false)
    setErroreCalcolo(null)
    if (!(valido && valore > 0)) {
      setPiano(null)
      setAvanzamento(null)
      return
    }
    setAvanzamento(0)
    const l = dividiInSottofondo(
      {
        occasioni,
        capitale: valore,
        ordiniLiberi,
        esposizioni,
        massimoOggetti,
        scenari: confronto ? (Object.keys(SCENARI_TRADING) as ScenarioTrading[]).map((k) => ({ k, occasioni: confronto[k] })) : null,
      },
      setAvanzamento,
    )
    lavoro.current = l
    let vivo = true
    l.promessa
      .then((r) => {
        if (!vivo) return
        setPiano(r)
        setAvanzamento(null)
      })
      .catch((e: Error) => {
        if (!vivo) return
        setAvanzamento(null)
        if (e instanceof Annullato) setAnnullato(true)
        else setErroreCalcolo(e.message)
      })
    return () => {
      vivo = false
      l.annulla()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [occasioni, confronto, valore, valido, ordiniLiberi, cap, massimoOggetti, giro])
  // Dopo un annullamento il piano di prima non vale per i dati nuovi: non lo mostro
  const mostra = valido && valore > 0 && !annullato
  const d = mostra ? (piano?.d ?? null) : null
  const perScenario = mostra ? (piano?.perScenario ?? null) : null

  return (
    <details className="pannello divisione">
      <summary>
        <b>{t('Come dividere il budget')}</b>{' '}
        <span className="tenue piccolo">{t('quanto mettere su ogni occasione')}</span>
      </summary>
      <div className="capitale">
        <h4>{t('Il tuo capitale')}</h4>
        <div className="filtri">
          <label>
            <span className={`etichetta ${fondoValido ? '' : 'da-correggere'}`}>
              {t('Fondo per nave e fitting (milioni ISK)')} {!fondoValido && <em>{t('da correggere')}</em>}
            </span>
            <input inputMode="decimal" value={testoFondo} aria-invalid={!fondoValido || undefined} onChange={(e) => salvaFondo(e.target.value)} />
          </label>
        </div>
        {cap ? (
          <>
            <div className="riepilogo">
              <div className="riquadro">
                <div className="etichetta">{t('Saldo liquido')}</div>
                <div className="valore isk-piccolo">{milioni(cap.liquido)}</div>
              </div>
              <div className="riquadro">
                <div className="etichetta">{t('Fondo protetto')}</div>
                <div className="valore isk-piccolo">{milioni(cap.fondoProtetto)}</div>
              </div>
              <div className="riquadro">
                <div className="etichetta">{t('Capitale spendibile')}</div>
                <div className="valore isk-piccolo">{milioni(cap.spendibile)}</div>
              </div>
            </div>
            <ul className="piccolo voci-conto">
              <li>{t('Saldo liquido: il portafoglio in alto. Il gioco ha già tolto gli ISK fermi negli ordini di acquisto: non li tolgo una seconda volta.')}</li>
              <li>{t('ISK fermi negli ordini di acquisto (escrow): {isk}.', { isk: milioni(cap.escrow) })}</li>
              <li>
                {t('Merce comprata e non ancora venduta, al prezzo pagato: {isk}. Il prezzo a cui speri di venderla non è capitale disponibile.', {
                  isk: milioni(cap.inventarioACosto),
                })}
              </li>
              {cap.senzaCosto.length > 0 && (
                <li>
                  {t('Pezzi in vendita senza un acquisto salvato: {pezzi} su {n} oggetti. Il loro costo non è noto: non lo conto come zero.', {
                    pezzi: formattaNumero(cap.senzaCosto.reduce((s, x) => s + x.pezzi, 0)),
                    n: cap.senzaCosto.length,
                  })}
                </li>
              )}
              {cap.perGruppo.length > 0 && (
                <li>
                  {t('Già esposti per categoria: {elenco}. Il piano ne tiene conto nei limiti per oggetto e per categoria.', {
                    elenco: cap.perGruppo
                      .slice(0, 5)
                      .map((g) => `${g.gruppo === 'unknown' ? t('Altro') : g.gruppo} ${milioni(g.isk)}`)
                      .join(', '),
                  })}
                </li>
              )}
              <li className="tenue">
                {t('Ordini letti alle {ora}; CCP li aggiorna ogni 20 minuti.', {
                  ora: ordini!.ora.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
                })}{' '}
                {ultimaTransazione
                  ? t('Compravendite salvate fino al {data}: apri Profitti o Lotti per aggiornarle.', { data: formattaData(ultimaTransazione) })
                  : t('Nessuna compravendita salvata: apri Profitti o Lotti per leggerle da CCP.')}
              </li>
            </ul>
          </>
        ) : (
          <p className="tenue piccolo">{t('Leggo saldo e ordini…')}</p>
        )}
      </div>
      <div className="filtri">
        <label>
          <span className={`etichetta ${valido ? '' : 'da-correggere'}`}>
            {t('Capitale da investire (milioni ISK)')} {!valido && <em>{t('da correggere')}</em>}
          </span>
          <input inputMode="decimal" value={capitale} aria-invalid={!valido || undefined} onChange={(e) => setCapitale(e.target.value)} />
        </label>
      </div>
      {ridotto && (
        <p className="piccolo negativo">
          {t('Ridotto a {isk}: è tutto il capitale spendibile dopo il fondo protetto.', { isk: milioni(cap!.spendibile) })}
        </p>
      )}
      {cap && cap.spendibile === 0 && (
        <p className="piccolo negativo">{t('Nessun capitale spendibile: il fondo protetto copre tutto il saldo. Niente nuove proposte.')}</p>
      )}
      <p className="tenue piccolo">
        {t('Il piano conserva il 20% liquido e limita le nuove proposte per categoria. Gli ordini liberi devono essere verificati.')}{' '}
        {t('Conto anche quello che hai già in gioco: ISK negli ordini di acquisto e merce non venduta, al prezzo pagato.')}{' '}
        {t(
          'Provo più quantità per ogni occasione e scelgo la combinazione con il profitto atteso al giorno più alto: al massimo il {quota} del capitale su un oggetto solo, e solo quante ne puoi seguire con gli ordini liberi (ogni oggetto ne usa due: acquisto e vendita). Non è obbligatorio investire tutto.',
          { quota: new Intl.NumberFormat(locale, { style: 'percent' }).format(QUOTA_MASSIMA) },
        )}
        {ordiniLiberi !== null && ' ' + t('Ordini liberi adesso: {n}.', { n: ordiniLiberi })}
      </p>
      {avanzamento !== null && (
        <div className="piccolo calcolo-piano" role="status">
          {t('Calcolo il piano… {p}', { p: new Intl.NumberFormat(locale, { style: 'percent' }).format(avanzamento) })}{' '}
          {piano && t('(sotto vedi ancora il piano di prima)')}{' '}
          <button onClick={() => lavoro.current?.annulla()}>{t('Annulla il calcolo')}</button>
        </div>
      )}
      {annullato && (
        <p className="piccolo" role="status">
          {t('Calcolo annullato.')}{' '}
          <button onClick={() => setGiro((g) => g + 1)}>{t('Rifai il calcolo')}</button>
        </p>
      )}
      {erroreCalcolo && (
        <div className="errore" role="alert">
          {erroreCalcolo}
        </div>
      )}
      {d && d.parti.length === 0 && (
        <p className="tenue">
          {massimoOggetti === 0
            ? t('Oggi non hai abbastanza tempo per seguire un oggetto: cambia il tempo disponibile in «Poco lavoro».')
            : ordiniLiberi === null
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
                  <th scope="col">{t('Durata del giro')}</th>
                  <th scope="col">{t('Quantità fermata da')}</th>
                </tr>
              </thead>
              <tbody>
                {d.parti.map((x) => (
                  <tr key={x.o.typeId}>
                    <th scope="row">{x.o.nome}</th>
                    <td>{milioni(x.isk)}</td>
                    <td>{formattaNumero(x.pezzi)}</td>
                    <td className="positivo">{formattaIsk(x.profitto)}</td>
                    <td>{testoTempo(x.giorni)}</td>
                    <td>{nomeLimite(x.limitatoDa)}</td>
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
          <p className="tenue piccolo">
            {d.esatto
              ? t('Il piano migliore fra le quantità provate.')
              : t("Miglior piano trovato: la ricerca si è fermata al limite di calcolo, potrebbe esisterne uno un po' migliore.")}{' '}
            {d.profitto > d.profittoGreedy + 1
              ? t('Il metodo semplice (prima le occasioni che rendono di più per ISK) darebbe {isk} al giorno.', { isk: formattaIsk(d.profittoGreedy) })
              : t('Il metodo semplice (prima le occasioni che rendono di più per ISK) dà lo stesso risultato.')}{' '}
            {t('Sono stime con lo scenario dei volumi scelto, non guadagni garantiti.')}
          </p>
          {d.fermatoDagliOrdini && (
            <p className="tenue piccolo">{t('Mi sono fermato perché gli ordini liberi sono finiti.')}</p>
          )}
          {d.fermatoDalTempo && massimoOggetti !== null && (
            <p className="tenue piccolo">
              {t('Con il tempo che hai oggi segui al massimo {n} oggetti: tengo i più redditizi, gli altri ISK restano liberi.', {
                n: massimoOggetti,
              })}
            </p>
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
