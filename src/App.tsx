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
import Bentornato from './Bentornato'
import Occasioni from './Occasioni'
import Ordini from './Ordini'
import Profilo from './Profilo'
import Magazzino from './Magazzino'
import PianoSkill from './PianoSkill'
import Preferiti from './Preferiti'
import Profitti from './Profitti'
import Statistiche from './Statistiche'
import Traguardi from './Traguardi'
import Trasporto from './Trasporto'
import Industria from './Industria'
import Calcolatore from './Calcolatore'
import Contratti from './Contratti'
import CosaFarne from './CosaFarne'
import Guida from './Guida'
import Lavori from './Lavori'
import Mining from './Mining'
import { PromemoriaOrari } from './OrariMigliori'
import { cambiaImpostazioni, useImpostazioni, type Gruppo, type Impostazioni } from './lib/impostazioni'
import { altriPersonaggi, cambiaPersonaggio, parcheggia, riprendi } from './lib/personaggi'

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
          {sessione && <SceltaPersonaggio sessione={sessione} />}
          {sessione && (
            <button
              onClick={async () => {
                await esci()
                // Se ci sono altri personaggi collegati, si passa al primo
                const altro = altriPersonaggi()[0]
                if (altro && riprendi(altro.id)) window.location.replace('/')
                else setSessione(null)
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

/** Cambia personaggio o ne collega un altro: i dati di ciascuno restano separati. */
function SceltaPersonaggio({ sessione }: { sessione: Sessione }) {
  const altri = altriPersonaggi()
  return (
    <select
      className="lingua"
      aria-label={t('Personaggio')}
      value={sessione.characterId}
      onChange={(e) => {
        const v = e.target.value
        if (v === 'nuovo') {
          parcheggia()
          avviaLogin()
        } else cambiaPersonaggio(Number(v))
      }}
    >
      <option value={sessione.characterId}>{sessione.characterName}</option>
      {altri.map((a) => (
        <option key={a.id} value={a.id}>
          {a.nome}
        </option>
      ))}
      <option value="nuovo">➕ {t('Collega un altro personaggio')}</option>
    </select>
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
      {altriPersonaggi().length > 0 && (
        <div className="azioni">
          <span className="tenue piccolo">{t('Oppure torna a un personaggio già collegato:')}</span>
          {altriPersonaggi().map((a) => (
            <button
              key={a.id}
              onClick={() => {
                riprendi(a.id)
                window.location.replace('/')
              }}
            >
              {a.nome}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Personaggio({ sessione }: { sessione: Sessione }) {
  const [saldo, setSaldo] = useState<number | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const imp = useImpostazioni()
  const gruppo = imp.gruppo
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

      <Bentornato characterId={sessione.characterId} daFare={daFare} />

      <nav className="schede" role="tablist" aria-label={t('Sezioni')}>
        {GRUPPI.map((g) => (
          <button
            key={g.id}
            role="tab"
            aria-selected={gruppo === g.id}
            className={gruppo === g.id ? 'attiva' : ''}
            onClick={() => cambiaImpostazioni({ gruppo: g.id })}
          >
            {t(g.etichetta)}
            {g.id === 'ordini' && daFare > 0 && (
              <span className="badge" aria-label={t('{n} da sistemare', { n: daFare })}>
                {daFare}
              </span>
            )}
          </button>
        ))}
      </nav>

      {gruppo === 'affari' && (
        <Sottoschede
          etichetta={t('Affari')}
          voci={[
            { id: 'stazione', etichetta: t('Nella stazione') },
            { id: 'trasporto', etichetta: t('Trasporto') },
            { id: 'preferiti', etichetta: t('Preferiti') },
            { id: 'calcolatore', etichetta: t('Calcolatore e storico') },
            { id: 'contratti', etichetta: t('Contratti') },
            { id: 'guida', etichetta: t('Guida') },
          ]}
          attiva={imp.schedaAffari}
          scegli={(id) => cambiaImpostazioni({ schedaAffari: id as Impostazioni['schedaAffari'] })}
        />
      )}
      {gruppo === 'industria' && (
        <Sottoschede
          etichetta={t('Industria')}
          voci={[
            { id: 'classifica', etichetta: t('Cosa costruire') },
            { id: 'calcolatore', etichetta: t('Calcolatore') },
            { id: 'minerale', etichetta: t('Minerale') },
            { id: 'mining', etichetta: t('Il mio mining') },
            { id: 'cosafarne', etichetta: t('Cosa farne') },
            { id: 'lavori', etichetta: t('Lavori in corso') },
          ]}
          attiva={imp.schedaIndustria}
          scegli={(id) => cambiaImpostazioni({ schedaIndustria: id as Impostazioni['schedaIndustria'] })}
        />
      )}
      {gruppo === 'risultati' && (
        <Sottoschede
          etichetta={t('Risultati')}
          voci={[
            { id: 'profitti', etichetta: t('Profitti') },
            { id: 'statistiche', etichetta: t('Statistiche') },
            { id: 'traguardi', etichetta: t('Traguardi') },
          ]}
          attiva={imp.schedaRisultati}
          scegli={(id) => cambiaImpostazioni({ schedaRisultati: id as Impostazioni['schedaRisultati'] })}
        />
      )}
      {gruppo === 'personaggio' && (
        <Sottoschede
          etichetta={t('Personaggio')}
          voci={[
            { id: 'base', etichetta: t('Base e skill') },
            { id: 'piano', etichetta: t('Piano skill') },
            { id: 'magazzino', etichetta: t('Magazzino') },
          ]}
          attiva={imp.schedaPersonaggio}
          scegli={(id) => cambiaImpostazioni({ schedaPersonaggio: id as Impostazioni['schedaPersonaggio'] })}
        />
      )}

      {/* Le schede restano montate: gli ordini continuano il controllo ogni 5 minuti */}
      <div hidden={!(gruppo === 'affari' && imp.schedaAffari === 'stazione')}>
        <Occasioni characterId={sessione.characterId} saldo={saldo} />
      </div>
      <div hidden={!(gruppo === 'affari' && imp.schedaAffari === 'trasporto')}>
        <Trasporto characterId={sessione.characterId} saldo={saldo} />
      </div>
      {/* Sempre montata: controlla i preferiti ogni 5 minuti e avvisa anche da un'altra scheda */}
      <Preferiti
        characterId={sessione.characterId}
        attiva={gruppo === 'affari' && imp.schedaAffari === 'preferiti'}
      />
      {gruppo === 'affari' && imp.schedaAffari === 'calcolatore' && <Calcolatore characterId={sessione.characterId} />}
      {gruppo === 'affari' && imp.schedaAffari === 'contratti' && <Contratti characterId={sessione.characterId} />}
      {gruppo === 'affari' && imp.schedaAffari === 'guida' && <Guida />}
      <div hidden={gruppo !== 'industria'}>
        <Industria characterId={sessione.characterId} saldo={saldo} />
      </div>
      {/* Sempre montata: avvisa quando un lavoro di industria finisce, anche da un'altra scheda */}
      <Lavori characterId={sessione.characterId} attiva={gruppo === 'industria' && imp.schedaIndustria === 'lavori'} />
      <PromemoriaOrari />
      {gruppo === 'industria' && imp.schedaIndustria === 'mining' && <Mining characterId={sessione.characterId} />}
      {gruppo === 'industria' && imp.schedaIndustria === 'cosafarne' && <CosaFarne characterId={sessione.characterId} />}
      <div hidden={gruppo !== 'ordini'}>
        <Ordini characterId={sessione.characterId} attiva={gruppo === 'ordini'} onDaFare={setDaFare} />
      </div>
      <div hidden={!(gruppo === 'risultati' && imp.schedaRisultati === 'profitti')}>
        <Profitti
          characterId={sessione.characterId}
          attiva={gruppo === 'risultati' && imp.schedaRisultati === 'profitti'}
        />
      </div>
      <div hidden={!(gruppo === 'risultati' && imp.schedaRisultati === 'statistiche')}>
        <Statistiche
          characterId={sessione.characterId}
          attiva={gruppo === 'risultati' && imp.schedaRisultati === 'statistiche'}
        />
      </div>
      <div hidden={!(gruppo === 'risultati' && imp.schedaRisultati === 'traguardi')}>
        <Traguardi
          characterId={sessione.characterId}
          attiva={gruppo === 'risultati' && imp.schedaRisultati === 'traguardi'}
        />
      </div>
      {gruppo === 'personaggio' && imp.schedaPersonaggio === 'base' && <Profilo characterId={sessione.characterId} />}
      {gruppo === 'personaggio' && imp.schedaPersonaggio === 'piano' && <PianoSkill characterId={sessione.characterId} />}
      {gruppo === 'personaggio' && imp.schedaPersonaggio === 'magazzino' && <Magazzino characterId={sessione.characterId} />}
    </>
  )
}

function Sottoschede({
  etichetta,
  voci,
  attiva,
  scegli,
}: {
  etichetta: string
  voci: { id: string; etichetta: string }[]
  attiva: string
  scegli: (id: string) => void
}) {
  return (
    <div className="schede piccole sottoschede" role="tablist" aria-label={etichetta}>
      {voci.map((v) => (
        <button
          key={v.id}
          role="tab"
          aria-selected={attiva === v.id}
          className={attiva === v.id ? 'attiva' : ''}
          onClick={() => scegli(v.id)}
        >
          {v.etichetta}
        </button>
      ))}
    </div>
  )
}

// Schede principali, divise per cosa stai facendo. Ordini resta da sola: si usa ogni giorno.
const GRUPPI: { id: Gruppo; etichetta: string }[] = [
  { id: 'affari', etichetta: 'Affari' },
  { id: 'industria', etichetta: 'Industria' },
  { id: 'ordini', etichetta: 'Ordini' },
  { id: 'risultati', etichetta: 'Risultati' },
  { id: 'personaggio', etichetta: 'Personaggio' },
]

export default App
