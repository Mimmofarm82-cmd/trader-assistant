// «Spazio e dati»: quanto occupa il programma nel browser, copia di sicurezza in IndexedDB (verificata)
// e spostamento dei personaggi parcheggiati, che si fa solo dopo la tua conferma e si può annullare.
import { useCallback, useEffect, useState } from 'react'
import { locale, t } from './lib/lingua'
import {
  copiaDiSicurezza,
  leggiCopia,
  misuraLocale,
  parcheggiatiArchiviati,
  parcheggiatiLocali,
  ripristinaDallaCopia,
  riportaTutti,
  spostaParcheggiati,
  stimaSpazio,
  type EsitoCopia,
  type Parcheggiato,
} from './lib/memoria'

const mb = (b: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(b / 1_048_576) + ' MB'
const quando = (iso: string) =>
  new Date(iso).toLocaleString(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

const NOMI: Record<string, () => string> = {
  'ta.transazioni': () => t('Transazioni'),
  'ta.registro': () => t('Registro del portafoglio'),
  'ta.copertura': () => t('Periodi letti per intero'),
  'ta.osservazioni': () => t('Riempimenti osservati'),
  'ta.radar-foto': () => t('Fotografie del radar'),
  'ta.impostazioni': () => t('Impostazioni'),
  'ta.previsioni': () => t('Previsioni'),
  'ta.patrimonio': () => t('Patrimonio'),
  'ta.piano-industria': () => t('Piani di produzione seguiti'),
}
const nomeChiave = (k: string) =>
  NOMI[k]?.() ?? (k.startsWith('ta.pg.') ? t('Personaggio parcheggiato {id}', { id: k.slice(6) }) : k)

export default function SpazioDati() {
  const [misure, setMisure] = useState(misuraLocale)
  const [stima, setStima] = useState<{ usato: number; quota: number } | null>(null)
  const [copia, setCopia] = useState<{ quando: string; mancanti: string[] } | null>(null)
  const [esito, setEsito] = useState<EsitoCopia | null>(null)
  const [locali, setLocali] = useState<Parcheggiato[]>(parcheggiatiLocali)
  const [archiviati, setArchiviati] = useState<Parcheggiato[]>([])
  const [conferma, setConferma] = useState(false)
  const [lavoro, setLavoro] = useState(false)
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const [errore, setErrore] = useState<string | null>(null)

  const rileggi = useCallback(() => {
    setMisure(misuraLocale())
    setLocali(parcheggiatiLocali())
    stimaSpazio().then(setStima)
    leggiCopia()
      .then((c) =>
        setCopia(c ? { quando: c.quando, mancanti: Object.keys(c.voci).filter((k) => localStorage.getItem(k) === null) } : null),
      )
      .catch(() => setCopia(null))
    parcheggiatiArchiviati()
      .then(setArchiviati)
      .catch(() => setArchiviati([]))
  }, [])
  useEffect(rileggi, [rileggi])

  const esegui = async (fai: () => Promise<void>) => {
    setLavoro(true)
    setErrore(null)
    setMessaggio(null)
    try {
      await fai()
    } catch (e) {
      setErrore(
        (e as Error).name === 'QuotaExceededError'
          ? t('Il browser non ha spazio nemmeno in IndexedDB: libera spazio nel browser e riprova.')
          : t('Operazione non riuscita: niente è stato cancellato. ({e})', { e: (e as Error).message }),
      )
    } finally {
      setLavoro(false)
      rileggi()
    }
  }

  const totale = misure.reduce((s, x) => s + x.byte, 0)
  // Un personaggio spostato in IndexedDB manca da qui di proposito: non è da rimettere
  const mancanti = (copia?.mancanti ?? []).filter((k) => !archiviati.some((p) => `ta.pg.${p.id}` === k))
  const pesoLocali = locali.reduce((s, x) => s + x.byte, 0)

  return (
    <div className="pannello blocco spazio-dati" id="spazio-dati">
      <h3>{t('Spazio e dati')}</h3>
      <p className="tenue piccolo">
        {t('I tuoi dati restano in questo browser. localStorage di solito ha circa 5 MB; IndexedDB ha molto più spazio. Niente viene cancellato senza la tua conferma.')}
      </p>
      <ul className="piccolo voci-conto">
        <li>{t('Dati del programma in localStorage: {mb}', { mb: mb(totale) })}</li>
        <li>
          {stima
            ? t('Spazio del sito secondo il browser: {usato} usati su {quota} disponibili.', { usato: mb(stima.usato), quota: mb(stima.quota) })
            : t('Il browser non dice quanto spazio resta.')}
        </li>
        {misure.slice(0, 5).map((m) => (
          <li key={m.chiave} className="tenue">
            {nomeChiave(m.chiave)}: {mb(m.byte)}
          </li>
        ))}
      </ul>

      <h4>{t('Copia di sicurezza in IndexedDB')}</h4>
      <p className="tenue piccolo">
        {copia
          ? t('Ultima copia: {data}. Contiene tutto tranne i dati di accesso (la sessione).', { data: quando(copia.quando) })
          : t('Nessuna copia ancora. Contiene tutto tranne i dati di accesso (la sessione).')}
      </p>
      <div className="azioni">
        <button
          disabled={lavoro}
          onClick={() =>
            esegui(async () => {
              const e = await copiaDiSicurezza()
              setEsito(e)
            })
          }
        >
          {t('Fai la copia e verificala')}
        </button>
      </div>
      {esito && (
        <p className={`piccolo ${esito.verificata ? 'positivo' : 'negativo'}`} role="status">
          {esito.verificata
            ? t('✓ Copia verificata: {n} dati, {mb}, riletti uguali.', { n: esito.chiavi, mb: mb(esito.byte) })
            : t('⚠ Copia NON verificata ({n} dati diversi alla rilettura): non usarla per spostare niente.', { n: esito.diverse.length })}
        </p>
      )}
      {mancanti.length > 0 && (
        <div className="piccolo">
          <p>{t('Dati che sono nella copia ma non più qui:')}</p>
          <ul className="mappa-elenco">
            {mancanti.map((k) => (
              <li key={k}>
                {nomeChiave(k)}{' '}
                <button
                  disabled={lavoro}
                  onClick={() =>
                    esegui(async () => {
                      await ripristinaDallaCopia(k)
                      setMessaggio(t('{nome} rimesso dalla copia.', { nome: nomeChiave(k) }))
                    })
                  }
                >
                  {t('Rimetti dalla copia')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <h4>{t('Personaggi parcheggiati')}</h4>
      {locali.length === 0 ? (
        <p className="tenue piccolo">{t('Nessun personaggio parcheggiato in localStorage.')}</p>
      ) : (
        <>
          <p className="piccolo">
            {t('{n} personaggi parcheggiati occupano {mb}: {nomi}.', {
              n: locali.length,
              mb: mb(pesoLocali),
              nomi: locali.map((p) => p.nome || p.id).join(', '),
            })}
          </p>
          {!conferma ? (
            <button disabled={lavoro} onClick={() => setConferma(true)}>
              {t('Sposta in IndexedDB…')}
            </button>
          ) : (
            <div className="conferma-spostamento">
              <p className="piccolo">
                {t('Per ognuno: copio i dati in IndexedDB senza la sessione, li rileggo e li confronto; solo se sono uguali li tolgo da qui. Per usarli di nuovo rifai il login con quel personaggio e i suoi dati tornano. Puoi anche riportarli qui quando vuoi.')}
              </p>
              <div className="azioni">
                <button
                  className="primario"
                  disabled={lavoro}
                  onClick={() =>
                    esegui(async () => {
                      const r = await spostaParcheggiati(locali.map((p) => p.id))
                      setConferma(false)
                      setMessaggio(
                        r.falliti.length
                          ? t('Spostati {n}; {f} non hanno passato la verifica e sono rimasti qui.', { n: r.spostati.length, f: r.falliti.length })
                          : t('Spostati {n} personaggi, verificati.', { n: r.spostati.length }),
                      )
                    })
                  }
                >
                  {t('Conferma e sposta')}
                </button>
                <button onClick={() => setConferma(false)}>{t('Annulla')}</button>
              </div>
            </div>
          )}
        </>
      )}
      {archiviati.length > 0 && (
        <div className="piccolo">
          <p>
            {t('In IndexedDB: {nomi}. Per riprenderli rifai il login con quel personaggio.', {
              nomi: archiviati.map((p) => p.nome || p.id).join(', '),
            })}
          </p>
          <button
            disabled={lavoro}
            onClick={() =>
              esegui(async () => {
                await riportaTutti(archiviati.map((p) => p.id))
                setMessaggio(t('Personaggi riportati in localStorage.'))
              })
            }
          >
            {t('Riporta qui')}
          </button>
        </div>
      )}
      {messaggio && (
        <p className="piccolo" role="status">
          {messaggio}
        </p>
      )}
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
    </div>
  )
}
