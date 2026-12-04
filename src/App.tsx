import { useEffect, useState } from 'react'
import './App.css'
import {
  avviaLogin,
  clientIdPresente,
  completaLogin,
  esci,
  leggiSessione,
  type Sessione,
} from './lib/eveAuth'
import { esiGet, formattaIsk, ritratto } from './lib/esi'
import { DONAZIONI } from './config'
import { cambiaLingua, lingua, LINGUE, t, tx, type Lingua } from './lib/lingua'
import Occasioni from './Occasioni'
import Ordini from './Ordini'
import Profilo from './Profilo'
import Profitti from './Profitti'
import Traguardi from './Traguardi'
import Trasporto from './Trasporto'

function App() {
  const [sessione, setSessione] = useState<Sessione | null>(() => leggiSessione())
  const [errore, setErrore] = useState<string | null>(null)
  const [inCorso, setInCorso] = useState(window.location.pathname === '/callback')

  // Ritorno dal login di CCP
  useEffect(() => {
    if (window.location.pathname !== '/callback') return
    completaLogin()
      .then(setSessione)
      .catch((e: Error) => setErrore(e.message))
      .finally(() => {
        window.history.replaceState(null, '', '/')
        setInCorso(false)
      })
  }, [])

  return (
    <div className="app">
      <header className="testata">
        <h1>
          Trader <span>Assistant</span>
        </h1>
        <div className="testata-azioni">
          <SceltaLingua />
          {sessione && (
            <button
              onClick={async () => {
                await esci()
                setSessione(null)
              }}
            >
              {t('Esci')}
            </button>
          )}
        </div>
      </header>

      {inCorso ? (
        <div className="pannello benvenuto">
          <p>{t('Collegamento con EVE in corso…')}</p>
        </div>
      ) : sessione ? (
        <Personaggio sessione={sessione} />
      ) : (
        <Benvenuto />
      )}

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}

      <Sostieni />

      <p className="nota">
        {t(
          "Strumento non ufficiale, non associato a CCP. Legge i tuoi dati tramite l'API di CCP e non compra né vende al posto tuo. Prezzi di mercato: ESI e Fuzzwork Market.",
        )}
      </p>
    </div>
  )
}

function SceltaLingua() {
  return (
    <select
      className="lingua"
      aria-label="Lingua / Language"
      value={lingua}
      onChange={(e) => cambiaLingua(e.target.value as Lingua)}
    >
      {LINGUE.map((l) => (
        <option key={l.id} value={l.id}>
          {l.nome}
        </option>
      ))}
    </select>
  )
}

function Sostieni() {
  const [copiato, setCopiato] = useState(false)
  return (
    <div className="pannello sostieni">
      <strong>💛 {t('Gratis per tutti')}</strong>
      <p>
        {tx(
          'Trader Assistant non costa niente e non ha funzioni a pagamento. Se ti fa guadagnare e vuoi sostenerlo, nel gioco fai clic destro su {personaggio} e scegli «Give Money»: ogni ISK aiuta a migliorarlo.',
          { personaggio: <b>{DONAZIONI.personaggio}</b> },
        )}
      </p>
      <button
        onClick={async () => {
          await navigator.clipboard.writeText(DONAZIONI.personaggio)
          setCopiato(true)
          setTimeout(() => setCopiato(false), 2000)
        }}
      >
        {copiato ? '✔ ' + t('Nome copiato') : t('Copia il nome del personaggio')}
      </button>
    </div>
  )
}

function Benvenuto() {
  if (!clientIdPresente()) {
    return (
      <div className="pannello benvenuto">
        <p>
          {tx('Manca il Client ID: inseriscilo nel file {file} e riavvia il programma.', {
            file: <code>.env.local</code>,
          })}
        </p>
      </div>
    )
  }
  return (
    <div className="pannello benvenuto">
      <p>
        {t('Collega il tuo personaggio per vedere ordini, portafoglio e profitti.')}
        <br />
        {t('Il login avviene sul sito ufficiale di CCP: la tua password non passa da qui.')}
      </p>
      <button className="primario" onClick={() => avviaLogin()}>
        {t('Entra con EVE Online')}
      </button>
    </div>
  )
}

function Personaggio({ sessione }: { sessione: Sessione }) {
  const [saldo, setSaldo] = useState<number | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [scheda, setScheda] = useState<Scheda>('occasioni')
  const [daFare, setDaFare] = useState(0)

  useEffect(() => {
    esiGet<number>(`/characters/${sessione.characterId}/wallet`, true)
      .then(setSaldo)
      .catch((e: Error) => setErrore(e.message))
  }, [sessione.characterId])

  return (
    <>
      <div className="pannello">
        <div className="personaggio">
          <img src={ritratto(sessione.characterId)} alt={t('Ritratto di {nome}', { nome: sessione.characterName })} />
          <div>
            <h2>{sessione.characterName}</h2>
            <div className="etichetta">{t('Portafoglio')}</div>
            <div className="isk">{saldo === null ? '…' : formattaIsk(saldo)}</div>
          </div>
        </div>
        {errore && (
          <div className="errore" role="alert">
            {errore}
          </div>
        )}
      </div>

      <nav className="schede" role="tablist">
        {SCHEDE.map((s) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={scheda === s.id}
            className={scheda === s.id ? 'attiva' : ''}
            onClick={() => setScheda(s.id)}
          >
            {t(s.etichetta)}
            {s.id === 'ordini' && daFare > 0 && (
              <span className="badge" aria-label={t('{n} da sistemare', { n: daFare })}>
                {daFare}
              </span>
            )}
          </button>
        ))}
      </nav>

      {/* Gli ordini restano montati per continuare il controllo ogni 5 minuti */}
      <div hidden={scheda !== 'occasioni'}>
        <Occasioni characterId={sessione.characterId} saldo={saldo} />
      </div>
      <div hidden={scheda !== 'trasporto'}>
        <Trasporto characterId={sessione.characterId} saldo={saldo} />
      </div>
      <div hidden={scheda !== 'ordini'}>
        <Ordini
          characterId={sessione.characterId}
          attiva={scheda === 'ordini'}
          onDaFare={setDaFare}
        />
      </div>
      <div hidden={scheda !== 'profitti'}>
        <Profitti characterId={sessione.characterId} attiva={scheda === 'profitti'} />
      </div>
      <div hidden={scheda !== 'traguardi'}>
        <Traguardi characterId={sessione.characterId} attiva={scheda === 'traguardi'} />
      </div>
      {scheda === 'profilo' && <Profilo characterId={sessione.characterId} />}
    </>
  )
}

type Scheda = 'occasioni' | 'trasporto' | 'ordini' | 'profitti' | 'traguardi' | 'profilo'

const SCHEDE: { id: Scheda; etichetta: string }[] = [
  { id: 'occasioni', etichetta: 'Occasioni' },
  { id: 'trasporto', etichetta: 'Trasporto' },
  { id: 'ordini', etichetta: 'Ordini' },
  { id: 'profitti', etichetta: 'Profitti' },
  { id: 'traguardi', etichetta: 'Traguardi' },
  { id: 'profilo', etichetta: 'Base e skill' },
]

export default App
