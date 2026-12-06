import { useEffect, useMemo, useState } from 'react'
import { HUB, STATISTICHE_MERCATO } from './config'
import { formattaBreve, formattaData, formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { locale, t, tx } from './lib/lingua'
import { apriNelGioco, testoFinestraInviata } from './lib/mercato'
import { caricaStatistiche, type GiornoVendite, type StatOggetto } from './lib/statisticheMercato'

type Classifica = 'pezzi' | 'isk'

const percentuale = (n: number) =>
  new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0, signDisplay: 'exceptZero' }).format(n)

/** Menu «Analisi del mercato»: gli oggetti che si vendono di più in un hub, per pezzi o per ISK. */
export default function StatisticheMercato() {
  const imp = useImpostazioni()
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  const [dati, setDati] = useState<StatOggetto[] | null>(null)
  const [avanzamento, setAvanzamento] = useState<string | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [aggiornato, setAggiornato] = useState<Date | null>(null)
  const [classifica, setClassifica] = useState<Classifica>('pezzi')
  const [categoria, setCategoria] = useState('tutte')

  const carica = async (forza = false) => {
    setErrore(null)
    setAvanzamento(t('Avvio la ricerca…'))
    try {
      setDati(await caricaStatistiche(hub, setAvanzamento, forza))
      setAggiornato(new Date())
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setAvanzamento(null)
    }
  }

  // Si carica da sola quando apri il menu o cambi hub
  useEffect(() => {
    setDati(null)
    setCategoria('tutte')
    carica()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hub.stazione])

  const categorie = useMemo(() => {
    const conti = new Map<string, number>()
    dati?.forEach((d) => conti.set(d.categoria, (conti.get(d.categoria) ?? 0) + 1))
    return [...conti.entries()].sort((a, b) => b[1] - a[1])
  }, [dati])

  const elenco = useMemo(
    () =>
      (dati ?? [])
        .filter((d) => categoria === 'tutte' || d.categoria === categoria)
        .sort((a, b) => (classifica === 'pezzi' ? b.pezziAlGiorno - a.pezziAlGiorno : b.iskAlGiorno - a.iskAlGiorno))
        .slice(0, STATISTICHE_MERCATO.inClassifica),
    [dati, categoria, classifica],
  )

  return (
    <section className="statistiche-mercato">
      <h2>📊 {t('Analisi del mercato')}</h2>
      <p className="tenue">
        {t('I prodotti che si vendono di più nella regione di un hub, negli ultimi 30 giorni. Dati di vendita veri di CCP.')}
      </p>

      <div className="filtri">
        <label>
          <span className="etichetta">{t('Hub')}</span>
          <select value={imp.hubIndice} onChange={(e) => cambiaImpostazioni({ hubIndice: Number(e.target.value) })}>
            {HUB.map((h, i) => (
              <option key={h.stazione} value={i}>
                {h.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="etichetta">{t('Categoria')}</span>
          <select value={categoria} onChange={(e) => setCategoria(e.target.value)} disabled={!dati}>
            <option value="tutte">{t('Tutte le categorie')}</option>
            {categorie.map(([nome, n]) => (
              <option key={nome} value={nome}>
                {nome} ({n})
              </option>
            ))}
          </select>
        </label>
        <button onClick={() => carica(true)} disabled={avanzamento !== null}>
          {avanzamento ? t('Aggiorno…') : t('Aggiorna')}
        </button>
      </div>

      <div className="segmenti" role="radiogroup" aria-label={t('Classifica')}>
        <button
          role="radio"
          aria-checked={classifica === 'pezzi'}
          className={classifica === 'pezzi' ? 'attiva' : ''}
          onClick={() => setClassifica('pezzi')}
        >
          📦 {t('Pezzi venduti')}
        </button>
        <button
          role="radio"
          aria-checked={classifica === 'isk'}
          className={classifica === 'isk' ? 'attiva' : ''}
          onClick={() => setClassifica('isk')}
        >
          💰 {t('ISK scambiati')}
        </button>
      </div>
      <p className="tenue piccolo">
        {classifica === 'pezzi'
          ? t('Quanti pezzi si vendono in media al giorno: di solito munizioni, minerali e materiali.')
          : t('Quanti ISK passano di mano al giorno (pezzi × prezzo): di solito navi, moduli e oggetti costosi.')}
      </p>

      {avanzamento && (
        <div className="avanzamento" role="status">
          <span className="rotella" aria-hidden="true" /> {avanzamento}
        </div>
      )}
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}

      {dati && elenco.length === 0 && <p className="tenue">{t('Nessun oggetto in questa categoria.')}</p>}

      <ol className="elenco classifica-mercato">
        {elenco.map((d, i) => (
          <Riga key={d.typeId} d={d} posizione={i + 1} classifica={classifica} />
        ))}
      </ol>

      {aggiornato && dati && (
        <p className="tenue piccolo">
          {t('Aggiornato alle {ora}. Controllati {n} oggetti fra i più scambiati a {hub}. Le vendite sono di tutta la regione; i prezzi «adesso» sono quelli della stazione.', {
            ora: aggiornato.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
            n: dati.length,
            hub: hub.nome,
          })}
        </p>
      )}
    </section>
  )
}

function Riga({ d, posizione, classifica }: { d: StatOggetto; posizione: number; classifica: Classifica }) {
  const [aperto, setAperto] = useState(false)
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const apri = async () => {
    try {
      await apriNelGioco(d.typeId)
      setMessaggio(testoFinestraInviata())
    } catch (e) {
      setMessaggio((e as Error).message)
    }
    setTimeout(() => setMessaggio(null), 6000)
  }
  const pezzi = t('{n} pezzi al giorno', { n: formattaNumero(Math.round(d.pezziAlGiorno)) })
  const isk = t('{isk} ISK al giorno', { isk: formattaBreve(d.iskAlGiorno) })
  const tendenza = d.andamento > 0.1 ? 'in-salita' : d.andamento < -0.1 ? 'in-calo' : 'stabile'

  return (
    <li className="riga-mercato">
      <div className="posizione" aria-hidden="true">
        {posizione}
      </div>
      <img src={iconaOggetto(d.typeId)} alt="" width={40} height={40} />
      <div className="riga-mercato-corpo">
        <div className="riga-mercato-testa">
          <div>
            <strong className="nome">{d.nome}</strong>
            <div className="tenue piccolo">{d.categoria}</div>
          </div>
          <MiniVolumi storia={d.storia} />
        </div>
        <div className="ordine-riga dati">
          <span className="metrica-mercato">{classifica === 'pezzi' ? pezzi : isk}</span>
          <span className="tenue">{classifica === 'pezzi' ? isk : pezzi}</span>
          <span className={`tendenza ${tendenza}`}>
            {tendenza === 'in-salita' ? '↗' : tendenza === 'in-calo' ? '↘' : '→'}{' '}
            {t('{pct} questa settimana', { pct: percentuale(d.andamento) })}
          </span>
        </div>
        <div className="ordine-riga dati tenue piccolo">
          <span>{tx('Prezzo medio {prezzo}', { prezzo: <b>{formattaIsk(d.prezzoMedio)}</b> })}</span>
          {d.migliorVendita !== null && <span>{t('Si vende adesso a {prezzo}', { prezzo: formattaIsk(d.migliorVendita) })}</span>}
          {d.migliorAcquisto !== null && <span>{t('Si compra adesso a {prezzo}', { prezzo: formattaIsk(d.migliorAcquisto) })}</span>}
        </div>
        <div className="azioni">
          <button onClick={() => setAperto((a) => !a)} aria-expanded={aperto}>
            📈 {aperto ? t('Chiudi il grafico') : t('Grafico 30 giorni')}
          </button>
          <button onClick={apri}>{t('Apri nel gioco')}</button>
        </div>
        {messaggio && (
          <div className="messaggio" role="status">
            {messaggio}
          </div>
        )}
        {aperto && <GraficiVendite storia={d.storia} />}
      </div>
    </li>
  )
}

/** Barrette dei pezzi venduti negli ultimi 30 giorni, accanto al nome. */
function MiniVolumi({ storia }: { storia: GiornoVendite[] }) {
  const max = Math.max(1, ...storia.map((g) => g.volume))
  const w = 90
  const h = 28
  const passo = w / storia.length
  return (
    <svg className="mini-volumi" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true">
      {storia.map((g, i) => {
        const alto = Math.max(1, (h * g.volume) / max)
        return <rect key={g.data} x={i * passo + 0.5} y={h - alto} width={Math.max(1, passo - 1)} height={alto} rx={1} />
      })}
    </svg>
  )
}

/** Due grafici separati (stessa scala di giorni): pezzi venduti e prezzo medio. */
function GraficiVendite({ storia }: { storia: GiornoVendite[] }) {
  const L = 300
  const A = 90
  const M = 4
  const x = (i: number) => M + ((L - 2 * M) * (i + 0.5)) / storia.length
  const larghezza = Math.max(1, (L - 2 * M) / storia.length - 2)
  const vMax = Math.max(1, ...storia.map((g) => g.volume))
  const pMin = Math.min(...storia.map((g) => g.media))
  const pMax = Math.max(...storia.map((g) => g.media))
  const y = (p: number) => M + (A - 2 * M) * (1 - (p - pMin) / (pMax - pMin || 1))
  const linea = storia.map((g, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(g.media).toFixed(1)}`).join(' ')
  const dal = storia[0]?.data
  const al = storia[storia.length - 1]?.data

  return (
    <div className="grafici-vendite">
      <figure>
        <figcaption className="piccolo">
          <b>{t('Pezzi venduti al giorno')}</b>{' '}
          <span className="tenue">{t('(massimo {n})', { n: formattaNumero(vMax) })}</span>
        </figcaption>
        <svg
          viewBox={`0 0 ${L} ${A}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={t('Pezzi venduti al giorno dal {dal} al {al}, fino a {n}.', {
            dal: dal ? formattaData(dal) : '',
            al: al ? formattaData(al) : '',
            n: formattaNumero(vMax),
          })}
        >
          {storia.map((g, i) => {
            const h = Math.max(1, ((A - 2 * M) * g.volume) / vMax)
            return (
              <rect key={g.data} className="gv-barra" x={x(i) - larghezza / 2} y={A - M - h} width={larghezza} height={h} rx={2}>
                <title>
                  {formattaData(g.data)}: {t('{n} pezzi', { n: formattaNumero(g.volume) })}
                </title>
              </rect>
            )
          })}
        </svg>
      </figure>
      <figure>
        <figcaption className="piccolo">
          <b>{t('Prezzo medio')}</b>{' '}
          <span className="tenue">
            {t('(da {min} a {max})', { min: formattaIsk(pMin), max: formattaIsk(pMax) })}
          </span>
        </figcaption>
        <svg
          viewBox={`0 0 ${L} ${A}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={t('Prezzo medio dal {dal} al {al}, tra {min} e {max}.', {
            dal: dal ? formattaData(dal) : '',
            al: al ? formattaData(al) : '',
            min: formattaIsk(pMin),
            max: formattaIsk(pMax),
          })}
        >
          <path d={linea} className="gv-linea" />
          {storia.map((g, i) => (
            <rect key={g.data} x={x(i) - (L - 2 * M) / storia.length / 2} y={0} width={(L - 2 * M) / storia.length} height={A} className="gv-zona">
              <title>
                {formattaData(g.data)}: {formattaIsk(g.media)}
              </title>
            </rect>
          ))}
        </svg>
      </figure>
      <p className="tenue piccolo">
        {dal && al && t('Dal {dal} al {al}. Passa sopra il grafico per leggere ogni giorno.', { dal: formattaData(dal), al: formattaData(al) })}
      </p>
    </div>
  )
}
