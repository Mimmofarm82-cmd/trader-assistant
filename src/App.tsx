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
import Occasioni from './Occasioni'
import Ordini from './Ordini'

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
        {sessione && (
          <button
            onClick={async () => {
              await esci()
              setSessione(null)
            }}
          >
            Esci
          </button>
        )}
      </header>

      {inCorso ? (
        <div className="pannello benvenuto">
          <p>Collegamento con EVE in corso…</p>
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

      <p className="nota">
        Strumento non ufficiale. Legge i tuoi dati tramite l'API di CCP e non compra né vende al
        posto tuo. Prezzi di mercato: ESI e Fuzzwork Market.
      </p>
    </div>
  )
}

function Benvenuto() {
  if (!clientIdPresente()) {
    return (
      <div className="pannello benvenuto">
        <p>
          Manca il Client ID: inseriscilo nel file <code>.env.local</code> e riavvia il programma.
        </p>
      </div>
    )
  }
  return (
    <div className="pannello benvenuto">
      <p>
        Collega il tuo personaggio per vedere ordini, portafoglio e profitti.
        <br />
        Il login avviene sul sito ufficiale di CCP: la tua password non passa da qui.
      </p>
      <button className="primario" onClick={() => avviaLogin()}>
        Entra con EVE Online
      </button>
    </div>
  )
}

function Personaggio({ sessione }: { sessione: Sessione }) {
  const [saldo, setSaldo] = useState<number | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [scheda, setScheda] = useState<'occasioni' | 'ordini'>('occasioni')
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
          <img src={ritratto(sessione.characterId)} alt={`Ritratto di ${sessione.characterName}`} />
          <div>
            <h2>{sessione.characterName}</h2>
            <div className="etichetta">Portafoglio</div>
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
        <button
          role="tab"
          aria-selected={scheda === 'occasioni'}
          className={scheda === 'occasioni' ? 'attiva' : ''}
          onClick={() => setScheda('occasioni')}
        >
          Cerca occasioni
        </button>
        <button
          role="tab"
          aria-selected={scheda === 'ordini'}
          className={scheda === 'ordini' ? 'attiva' : ''}
          onClick={() => setScheda('ordini')}
        >
          I tuoi ordini
          {daFare > 0 && (
            <span className="badge" aria-label={`${daFare} da sistemare`}>
              {daFare}
            </span>
          )}
        </button>
      </nav>

      {/* Gli ordini restano montati per continuare il controllo ogni 5 minuti */}
      <div hidden={scheda !== 'occasioni'}>
        <Occasioni characterId={sessione.characterId} saldo={saldo} />
      </div>
      <div hidden={scheda !== 'ordini'}>
        <Ordini
          characterId={sessione.characterId}
          attiva={scheda === 'ordini'}
          onDaFare={setDaFare}
        />
      </div>
    </>
  )
}

export default App
