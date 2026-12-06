import { useCallback, useEffect, useRef, useState } from 'react'
import { HUB } from './config'
import { notifica, suonaAvviso } from './lib/avvisi'
import { formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'
import { apriNelGioco, testoFinestraInviata } from './lib/mercato'
import { cambiaPreferiti, aggiungiPreferito, cercaOggetto, quotazioni, togliPreferito, usePreferiti, type Quotazione } from './lib/preferiti'
import { tasseDelPersonaggio } from './lib/tasse'

const CINQUE_MINUTI = 5 * 60_000
const percentuale = (n: number) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(n)

export default function Preferiti({ characterId, attiva }: { characterId: number; attiva: boolean }) {
  const imp = useImpostazioni()
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  const pref = usePreferiti()
  const [righe, setRighe] = useState<Quotazione[] | null>(null)
  const [quando, setQuando] = useState<Date | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [caricamento, setCaricamento] = useState(false)
  const [nome, setNome] = useState('')
  const [erroreNome, setErroreNome] = useState<string | null>(null)
  const [soglia, setSoglia] = useState(String(Math.round(pref.soglia * 1000) / 10).replace('.', locale.startsWith('it') ? ',' : '.'))
  const [erroreSoglia, setErroreSoglia] = useState(false)
  const [messaggio, setMessaggio] = useState<string | null>(null)
  // Oggetti già sopra la soglia: l'avviso suona solo quando ci entrano
  const sopra = useRef<Set<number> | null>(null)

  const aggiorna = useCallback(async () => {
    if (!pref.ids.length) {
      setRighe([])
      return
    }
    setCaricamento(true)
    try {
      const tasse = await tasseDelPersonaggio(characterId, hub.stazione)
      const q = await quotazioni(hub, pref.ids, tasse)
      const ora = new Set(q.filter((x) => x.margine !== null && x.margine >= pref.soglia).map((x) => x.typeId))
      if (sopra.current) {
        const nuovi = q.filter((x) => ora.has(x.typeId) && !sopra.current!.has(x.typeId))
        if (nuovi.length) {
          if (imp.avvisoSonoro) suonaAvviso()
          if (imp.notifiche)
            notifica(
              t('Preferiti: buon margine'),
              nuovi.map((x) => `${x.nome}: ${percentuale(x.margine!)}`).join(', '),
              undefined,
              '#/trading/preferiti',
            )
        }
      }
      sopra.current = ora
      setRighe(q)
      setQuando(new Date())
      setErrore(null)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCaricamento(false)
    }
  }, [characterId, hub, pref.ids, pref.soglia, imp.avvisoSonoro, imp.notifiche])

  // Si aggiorna appena cambia la lista, e poi ogni 5 minuti anche con un'altra scheda aperta
  useEffect(() => {
    aggiorna()
    const id = setInterval(aggiorna, CINQUE_MINUTI)
    return () => clearInterval(id)
  }, [aggiorna])

  // Cambiando stazione si riparte da zero: niente avvisi per il confronto con l'altra stazione
  useEffect(() => {
    sopra.current = null
  }, [hub.stazione])

  const aggiungi = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!nome.trim()) {
      setErroreNome(t('Scrivi il nome di un oggetto.'))
      return
    }
    try {
      const o = await cercaOggetto(nome)
      aggiungiPreferito(o.id)
      setNome('')
      setErroreNome(null)
      setMessaggio(t('{nome} aggiunto ai preferiti', { nome: o.nome }))
    } catch (err) {
      setErroreNome((err as Error).message)
    }
  }

  const salvaSoglia = (testo: string) => {
    setSoglia(testo)
    const n = Number(testo.replace(',', '.'))
    if (!testo.trim() || !Number.isFinite(n) || n < 0 || n > 500) {
      setErroreSoglia(true)
      return
    }
    setErroreSoglia(false)
    cambiaPreferiti({ soglia: n / 100 })
  }

  const apri = async (id: number) => {
    try {
      await apriNelGioco(id)
      setMessaggio(testoFinestraInviata())
    } catch (e) {
      setMessaggio((e as Error).message)
    }
  }

  const ordinate = righe ? [...righe].sort((a, b) => (b.margine ?? -Infinity) - (a.margine ?? -Infinity)) : null

  return (
    <section className="preferiti" hidden={!attiva}>
      <div className="ordini-testata">
        <h2>{t('Oggetti preferiti')}</h2>
        <button onClick={aggiorna} disabled={caricamento || !pref.ids.length}>
          {caricamento ? t('Aggiorno…') : t('Aggiorna')}
        </button>
      </div>
      <p className="tenue piccolo">
        {t(
          'Gli oggetti che segui, con il guadagno di oggi se compri e rivendi nella stessa stazione (tasse incluse). Si aggiorna ogni 5 minuti e ti avvisa quando il margine supera la soglia.',
        )}
      </p>

      <form className="filtri" onSubmit={aggiungi}>
        <label>
          <span className="etichetta">{t('Stazione')}</span>
          <select value={imp.hubIndice} onChange={(e) => cambiaImpostazioni({ hubIndice: Number(e.target.value) })}>
            {HUB.map((h, i) => (
              <option key={h.stazione} value={i}>
                {h.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={`etichetta ${erroreNome ? 'da-correggere' : ''}`}>
            {t('Aggiungi un oggetto (nome in inglese)')} {erroreNome && <em>{t('da correggere')}</em>}
          </span>
          <input
            value={nome}
            placeholder="Tritanium"
            aria-invalid={erroreNome ? true : undefined}
            aria-describedby={erroreNome ? 'preferiti-errore-nome' : undefined}
            onChange={(e) => {
              setNome(e.target.value)
              setErroreNome(null)
            }}
          />
        </label>
        <button type="submit" className="primario">
          ⭐ {t('Aggiungi')}
        </button>
        <label>
          <span className={`etichetta ${erroreSoglia ? 'da-correggere' : ''}`}>
            {t('Avvisami sopra il margine (%)')} {erroreSoglia && <em>{t('da correggere')}</em>}
          </span>
          <input
            inputMode="decimal"
            value={soglia}
            aria-invalid={erroreSoglia || undefined}
            onChange={(e) => salvaSoglia(e.target.value)}
          />
        </label>
      </form>
      {erroreNome && (
        <div className="errore" role="alert" id="preferiti-errore-nome">
          {erroreNome}
        </div>
      )}
      {messaggio && (
        <div className="messaggio" role="status">
          {messaggio}
        </div>
      )}
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {!imp.avvisoSonoro && !imp.notifiche && (
        <p className="tenue piccolo">{t('Suono e notifiche sono spenti: li accendi in Impostazioni.')}</p>
      )}

      {pref.ids.length === 0 ? (
        <p className="tenue">
          {t('Ancora nessun preferito. Scrivi il nome di un oggetto qui sopra, oppure premi ☆ su un’occasione nella scheda «Occasioni in stazione».')}
        </p>
      ) : !ordinate ? (
        <p className="tenue">{t('Calcolo…')}</p>
      ) : (
        <>
          <ul className="elenco preferiti-elenco">
            {ordinate.map((q) => {
              const buono = q.margine !== null && q.margine >= pref.soglia
              return (
                <li key={q.typeId} className={`preferito ${buono ? 'buono' : ''}`}>
                  <img src={iconaOggetto(q.typeId)} alt="" width={40} height={40} />
                  <div className="preferito-corpo">
                    <div className="piano-testa">
                      <strong>{q.nome}</strong>
                      {q.margine === null ? (
                        <span className="tenue">{t('Nessun prezzo a {hub}', { hub: hub.nome })}</span>
                      ) : buono ? (
                        <span className="stato-ok">✔ {t('Sopra la soglia: {m}', { m: percentuale(q.margine) })}</span>
                      ) : (
                        <span className={q.margine < 0 ? 'negativo' : 'tenue'}>
                          {t('Margine {m}', { m: percentuale(q.margine) })}
                        </span>
                      )}
                    </div>
                    <div className="piano-dati piccolo">
                      {q.acquisto !== null && <span>{t('Compra a {p}', { p: formattaIsk(q.acquisto) })}</span>}
                      {q.vendita !== null && <span>{t('Vendi a {p}', { p: formattaIsk(q.vendita) })}</span>}
                      {q.guadagno !== null && (
                        <span className={q.guadagno > 0 ? 'positivo' : 'negativo'}>
                          {t('{isk} a pezzo', { isk: formattaIsk(q.guadagno) })}
                        </span>
                      )}
                      {q.volumeGiornaliero !== null && (
                        <span className="tenue">
                          {t('{n} pezzi al giorno', { n: formattaNumero(Math.round(q.volumeGiornaliero)) })}
                        </span>
                      )}
                    </div>
                    <div className="azioni">
                      <button onClick={() => apri(q.typeId)}>{t('Apri nel gioco')}</button>
                      <button className="nascondi" onClick={() => togliPreferito(q.typeId)}>
                        {t('Togli dai preferiti')}
                      </button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
          {quando && (
            <p className="tenue piccolo">
              {t('Aggiornato alle {ora}. Prezzi da Fuzzwork Market, volumi da CCP.', {
                ora: quando.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
              })}
            </p>
          )}
        </>
      )}
    </section>
  )
}
