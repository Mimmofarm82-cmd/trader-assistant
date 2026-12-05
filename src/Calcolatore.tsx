import { useEffect, useState } from 'react'
import { HUB } from './config'
import Grafico from './Grafico'
import { formattaBreve as breve, formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { lingua, locale, t } from './lib/lingua'
import { apriNelGioco } from './lib/mercato'
import { aggiungiPreferito, cercaOggetto, usePreferiti } from './lib/preferiti'
import { prezzoSopra, prezzoSotto } from './lib/prezzi'
import { caricaStorico, conto, GIORNI_STORICO, type Modo, type Storico } from './lib/storico'
import { tasseDelPersonaggio, type Tasse } from './lib/tasse'

const percentuale = (n: number) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(n)

/** «1.234.567,89» (o «1,234,567.89» in inglese) → numero; null se non è un numero valido. */
function leggiNumero(testo: string): number | null {
  const s = testo.replace(/\s/g, '')
  if (!s) return null
  const pulito = lingua === 'it' ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  const n = Number(pulito)
  return Number.isFinite(n) && n >= 0 ? n : null
}
const scrivi = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 2 })

export default function Calcolatore({ characterId }: { characterId: number }) {
  const imp = useImpostazioni()
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  const pref = usePreferiti()
  const [tasse, setTasse] = useState<Tasse | null>(null)
  const [acquisto, setAcquisto] = useState('')
  const [vendita, setVendita] = useState('')
  const [quantita, setQuantita] = useState('1')
  const [comeCompri, setComeCompri] = useState<Modo>('ordine')
  const [comeVendi, setComeVendi] = useState<Modo>('ordine')
  const [nome, setNome] = useState('')
  const [erroreNome, setErroreNome] = useState<string | null>(null)
  const [oggetto, setOggetto] = useState<{ id: number; nome: string } | null>(null)
  const [storico, setStorico] = useState<Storico | null>(null)
  const [caricamento, setCaricamento] = useState(false)
  const [messaggio, setMessaggio] = useState<string | null>(null)

  useEffect(() => {
    tasseDelPersonaggio(characterId, hub.stazione).then(setTasse).catch(() => setTasse(null))
  }, [characterId, hub.stazione])

  // Cambiando hub si rilegge lo storico dell'oggetto scelto
  useEffect(() => {
    if (!oggetto) return
    let vivo = true
    setCaricamento(true)
    caricaStorico(hub, oggetto.id)
      .then((s) => {
        if (!vivo) return
        setStorico(s)
        // I prezzi a cui metteresti gli ordini adesso: appena sopra il miglior acquisto, appena sotto la miglior vendita
        if (s.acquisto !== null) setAcquisto(scrivi(prezzoSopra(s.acquisto)))
        if (s.vendita !== null) setVendita(scrivi(prezzoSotto(s.vendita)))
        setErroreNome(null)
      })
      .catch((e: Error) => vivo && setErroreNome(e.message))
      .finally(() => vivo && setCaricamento(false))
    return () => {
      vivo = false
    }
  }, [hub, oggetto])

  const cerca = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!nome.trim()) {
      setErroreNome(t('Scrivi il nome di un oggetto.'))
      return
    }
    try {
      setOggetto(await cercaOggetto(nome))
      setStorico(null)
      setMessaggio(null)
    } catch (err) {
      setErroreNome((err as Error).message)
    }
  }

  const a = leggiNumero(acquisto)
  const v = leggiNumero(vendita)
  const q = leggiNumero(quantita)
  const qOk = q !== null && q >= 1 && Number.isInteger(q)
  const c = tasse && a !== null && v !== null && a > 0 && qOk ? conto(a, v, q, tasse, comeCompri, comeVendi) : null

  const campo = (
    etichetta: string,
    valore: string,
    cambia: (s: string) => void,
    ok: boolean,
    id: string,
    segnaposto: string,
    modo: 'decimal' | 'numeric' = 'decimal',
  ) => (
    <label>
      <span className={`etichetta ${ok ? '' : 'da-correggere'}`}>
        {etichetta} {!ok && <em>{t('da correggere')}</em>}
      </span>
      <input id={id} inputMode={modo} value={valore} placeholder={segnaposto} aria-invalid={!ok || undefined} onChange={(e) => cambia(e.target.value)} />
    </label>
  )

  return (
    <section className="calcolatore-veloce">
      <h2>{t('Calcolatore veloce')}</h2>
      <p className="tenue piccolo">
        {t(
          'Scrivi a quanto compri e a quanto rivendi: ti dico il guadagno vero con le tue tasse e il prezzo sotto cui perdi. Se scegli un oggetto, metto io i prezzi di adesso e ti mostro come è andato negli ultimi 90 giorni.',
        )}
      </p>

      <form className="filtri" onSubmit={cerca}>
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
            {t('Oggetto (nome in inglese, facoltativo)')} {erroreNome && <em>{t('da correggere')}</em>}
          </span>
          <input
            value={nome}
            placeholder="Tritanium"
            aria-invalid={erroreNome ? true : undefined}
            aria-describedby={erroreNome ? 'calcolatore-errore-nome' : undefined}
            onChange={(e) => {
              setNome(e.target.value)
              setErroreNome(null)
            }}
          />
        </label>
        <button type="submit" className="primario" disabled={caricamento}>
          {caricamento ? t('Calcolo…') : t('Prendi i prezzi di adesso')}
        </button>
      </form>
      {erroreNome && (
        <div className="errore" role="alert" id="calcolatore-errore-nome">
          {erroreNome}
        </div>
      )}

      <div className="pannello blocco">
        <div className="filtri">
          {campo(t('Prezzo di acquisto (ISK)'), acquisto, setAcquisto, acquisto === '' || (a !== null && a > 0), 'calc-acquisto', '100,50')}
          {campo(t('Prezzo di vendita (ISK)'), vendita, setVendita, vendita === '' || v !== null, 'calc-vendita', '120,00')}
          {campo(t('Quantità'), quantita, setQuantita, qOk, 'calc-quantita', '1', 'numeric')}
        </div>
        <div className="filtri">
          <label>
            <span className="etichetta">{t('Come compri')}</span>
            <select value={comeCompri} onChange={(e) => setComeCompri(e.target.value as Modo)}>
              <option value="ordine">{t('Con un ordine di acquisto (paghi la commissione)')}</option>
              <option value="subito">{t('Subito, dagli ordini di vendita')}</option>
            </select>
          </label>
          <label>
            <span className="etichetta">{t('Come vendi')}</span>
            <select value={comeVendi} onChange={(e) => setComeVendi(e.target.value as Modo)}>
              <option value="ordine">{t('Con un ordine di vendita (commissione e tassa)')}</option>
              <option value="subito">{t('Subito, agli ordini di acquisto (solo la tassa)')}</option>
            </select>
          </label>
        </div>

        {!tasse ? (
          <p className="tenue">{t('Calcolo…')}</p>
        ) : !c ? (
          <p className="tenue">{t('Scrivi i due prezzi e la quantità per vedere il conto.')}</p>
        ) : (
          <>
            <div className="riepilogo">
              <div className={`riquadro ${c.guadagno > 0 ? 'raggiunto' : 'allarme'}`}>
                <div className="etichetta">{t('Guadagno totale')}</div>
                <div className={`valore ${c.guadagno > 0 ? 'positivo' : 'negativo'}`}>{formattaIsk(c.totale)}</div>
              </div>
              <div className="riquadro">
                <div className="etichetta">{t('A pezzo')}</div>
                <div className="valore isk-piccolo">{formattaIsk(c.guadagno)}</div>
              </div>
              <div className="riquadro">
                <div className="etichetta">{t('Margine')}</div>
                <div className="valore">{percentuale(c.margine)}</div>
              </div>
              <div className="riquadro">
                <div className="etichetta">{t('Vendi almeno a')}</div>
                <div className="valore isk-piccolo">{formattaIsk(c.pareggio)}</div>
              </div>
            </div>
            <p className={c.guadagno > 0 ? 'piccolo' : 'piccolo negativo'}>
              {c.guadagno > 0
                ? t('Guadagni {isk}. Sotto {pareggio} a pezzo ci perdi.', { isk: formattaIsk(c.totale), pareggio: formattaIsk(c.pareggio) })
                : t('Così ci perdi: per andare in pari devi vendere almeno a {pareggio} a pezzo.', { pareggio: formattaIsk(c.pareggio) })}
            </p>
            <p className="tenue piccolo">
              {t('Commissioni e tasse in tutto: {isk}. Le tue: commissione {broker}, tassa di vendita {vendita}.', {
                isk: formattaIsk(c.tassePagate),
                broker: percentuale(tasse.broker),
                vendita: percentuale(tasse.vendita),
              })}{' '}
              {t('Ogni modifica di prezzo di un ordine costa un’altra piccola commissione, qui non contata.')}
            </p>
          </>
        )}
      </div>

      {oggetto && storico && (
        <div className="pannello blocco">
          <div className="piano-testa">
            <h3>
              <img src={iconaOggetto(oggetto.id)} alt="" width={32} height={32} className="icona-titolo" /> {oggetto.nome}
            </h3>
            {storico.posizione && (
              <span className={storico.posizione === 'basso' ? 'positivo' : storico.posizione === 'alto' ? 'negativo' : 'tenue'}>
                {storico.posizione === 'basso'
                  ? t('Prezzo di oggi basso')
                  : storico.posizione === 'alto'
                    ? t('Prezzo di oggi alto')
                    : t('Prezzo di oggi nella media')}
              </span>
            )}
          </div>
          {storico.giorni.length < 2 ? (
            <p className="tenue">{t('A {hub} questo oggetto non si è quasi scambiato negli ultimi 90 giorni.', { hub: hub.nome })}</p>
          ) : (
            <>
              <Grafico
                storia={storico.giorni}
                acquisto={a ?? storico.acquisto ?? 0}
                vendita={v ?? storico.vendita ?? 0}
                variazione7={storico.variazione7}
                grande
              />
              <div className="piano-dati piccolo">
                {storico.media !== null && <span>{t('Media {giorni} giorni: {isk}', { giorni: GIORNI_STORICO, isk: formattaIsk(storico.media) })}</span>}
                {storico.minimo !== null && storico.massimo !== null && (
                  <span>{t('tra {min} e {max} ISK', { min: breve(storico.minimo), max: breve(storico.massimo) })}</span>
                )}
                {storico.volumeGiornaliero !== null && (
                  <span>{t('{n} pezzi al giorno', { n: formattaNumero(Math.round(storico.volumeGiornaliero)) })}</span>
                )}
              </div>
              <div className="piano-dati piccolo tenue">
                {storico.acquisto !== null && <span>{t('Miglior acquisto adesso: {isk}', { isk: formattaIsk(storico.acquisto) })}</span>}
                {storico.vendita !== null && <span>{t('Miglior vendita adesso: {isk}', { isk: formattaIsk(storico.vendita) })}</span>}
              </div>
              {storico.posizione && (
                <p className="tenue piccolo">
                  {storico.posizione === 'basso'
                    ? t('Il prezzo di vendita di oggi è tra i più bassi degli ultimi 90 giorni: buon momento per comprare, meno per vendere.')
                    : storico.posizione === 'alto'
                      ? t('Il prezzo di vendita di oggi è tra i più alti degli ultimi 90 giorni: buon momento per vendere, rischioso per comprare.')
                      : t('Il prezzo di vendita di oggi è in linea con gli ultimi 90 giorni.')}
                </p>
              )}
            </>
          )}
          <div className="azioni">
            <button
              onClick={() =>
                apriNelGioco(oggetto.id)
                  .then(() => setMessaggio(t('Finestra aperta nel gioco')))
                  .catch(() => setMessaggio(t('Non riesco ad aprirla: il gioco è acceso con questo personaggio?')))
              }
            >
              {t('Apri nel gioco')}
            </button>
            {!pref.ids.includes(oggetto.id) && (
              <button
                onClick={() => {
                  aggiungiPreferito(oggetto.id)
                  setMessaggio(t('{nome} aggiunto ai preferiti', { nome: oggetto.nome }))
                }}
              >
                ☆ {t('Aggiungi ai preferiti')}
              </button>
            )}
          </div>
          {messaggio && (
            <div className="messaggio" role="status">
              {messaggio}
            </div>
          )}
          <p className="tenue piccolo">{t('Storico della regione di {hub} da CCP, prezzi di adesso da Fuzzwork Market.', { hub: hub.nome })}</p>
        </div>
      )}
    </section>
  )
}
