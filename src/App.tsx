import { useEffect, useRef, useState } from 'react'
import './App.css'
import {
  avviaLogin,
  clientIdPresente,
  completaLogin,
  esci,
  leggiSessione,
  type Sessione,
} from './lib/eveAuth'
import { formattaIsk, ritratto } from './lib/esi'
import { usePortafoglio } from './lib/portafoglio'
import { DONAZIONI } from './config'
import { cambiaLingua, lingua, LINGUE, locale, t, tx, type Lingua } from './lib/lingua'
import Bentornato from './Bentornato'
import Occasioni from './Occasioni'
import Ordini from './Ordini'
import Acquisti from './Acquisti'
import { useAcquisti } from './lib/rivendere'
import StatisticheMercato from './StatisticheMercato'
import Profilo from './Profilo'
import StatoRete from './StatoRete'
import Magazzino from './Magazzino'
import PianoSkill from './PianoSkill'
import Preferiti from './Preferiti'
import Profitti from './Profitti'
import Lotti from './Lotti'
import Statistiche from './Statistiche'
import Traguardi from './Traguardi'
import Trasporto from './Trasporto'
import Industria from './Industria'
import Radar from './Radar'
import Strategie from './Strategie'
import Calcolatore from './Calcolatore'
import Contratti from './Contratti'
import CosaFarne from './CosaFarne'
import Lavori from './Lavori'
import Mining from './Mining'
import Minerale from './Minerale'
import GiroGuidato from './GiroGuidato'
import Automazioni from './Automazioni'
import BarraOrdini from './BarraOrdini'
import PopupOrdini from './PopupOrdini'
import CampanellaNotifiche from './CampanellaNotifiche'
import { useCoseDaFare } from './lib/daFare'
import { AIUTO } from './lib/aiuto'
import Inizio, { GRUPPI } from './Inizio'
import { caricaSkill, type Skill } from './lib/skill'
import { PromemoriaOrari } from './OrariMigliori'
import { cambiaImpostazioni, useImpostazioni, type Impostazioni } from './lib/impostazioni'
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
          {sessione && <CampanellaNotifiche />}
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
      <StatoRete />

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
  const { saldo, errore, aggiornato, variazione, aggiorna: aggiornaSaldo } = usePortafoglio(sessione.characterId)
  const imp = useImpostazioni()
  const gruppo = imp.gruppo
  const gruppoAttivo = GRUPPI.find((g) => g.id === gruppo)
  const urgenti = useCoseDaFare().filter((c) => c.priorita === 1).length
  const nuoviAcquisti = useAcquisti().nuovi // ordini di acquisto riempiti che non hai ancora visto
  const schedaAttiva: Record<string, string> = {
    commercio: imp.schedaCommercio,
    ordini: imp.schedaOrdini,
    industria: imp.schedaIndustria,
    mining: imp.schedaMining,
    risultati: imp.schedaRisultati,
    personaggio: imp.schedaPersonaggio,
  }
  const [aiutoAperto, setAiutoAperto] = useState(false)
  const chiaveAiuto = gruppo in schedaAttiva ? `${gruppo}/${schedaAttiva[gruppo]}` : gruppo
  const menu = useRef<HTMLElement>(null)
  // Sul telefono la barra dei menù scorre di lato: il menù scelto resta in vista
  useEffect(() => {
    const scelto = menu.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    const barra = menu.current
    if (scelto && barra) barra.scrollTo({ left: scelto.offsetLeft - barra.offsetLeft - 16, behavior: 'smooth' })
  }, [gruppo])
  const [daFare, setDaFare] = useState(0)

  return (
    <>
      <div className="pannello">
        <div className="personaggio">
          <img src={ritratto(sessione.characterId)} alt={t('Ritratto di {nome}', { nome: sessione.characterName })} />
          <div>
            <h2>{sessione.characterName}</h2>
            <div className="etichetta">{t('Portafoglio')}</div>
            <div className="isk" aria-live="polite">
              {saldo === null ? '…' : formattaIsk(saldo)}
              {variazione !== null && (
                <span className={`variazione ${variazione > 0 ? 'positivo' : 'negativo'}`}>
                  {variazione > 0 ? '+' : '−'}
                  {formattaIsk(Math.abs(variazione))}
                </span>
              )}
            </div>
            {aggiornato && (
              <div className="tenue piccolo saldo-ora">
                <span className="pallino-vivo" aria-hidden="true" />
                {t('Aggiornato alle {ora}, da solo ogni 2 minuti circa', {
                  ora: aggiornato.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
                })}
                <button className="collegamento" onClick={aggiornaSaldo}>
                  {t('Aggiorna ora')}
                </button>
              </div>
            )}
          </div>
        </div>
        {errore && (
          <div className="errore" role="alert">
            {errore}
          </div>
        )}
      </div>

      <Bentornato characterId={sessione.characterId} daFare={daFare} />

      <nav ref={menu} className="schede menu-principale" role="tablist" aria-label={t('Sezioni')}>
        {GRUPPI.map((g) => (
          <button
            key={g.id}
            role="tab"
            data-giro={g.id}
            aria-selected={gruppo === g.id}
            className={gruppo === g.id ? 'attiva' : ''}
            onClick={() => cambiaImpostazioni({ gruppo: g.id })}
          >
            <span className="icona-menu" aria-hidden="true">
              {g.icona}
            </span>
            {t(g.etichetta)}
            {g.id === 'inizio' && urgenti > 0 && (
              <span className="badge" aria-label={t('{n} cose da fare adesso', { n: urgenti })}>
                {urgenti}
              </span>
            )}
            {g.id === 'ordini' && daFare > 0 && (
              <span className="badge" aria-label={t('{n} da sistemare', { n: daFare })}>
                {daFare}
              </span>
            )}
          </button>
        ))}
      </nav>
      {gruppoAttivo && (
        <Aiuto descrizione={gruppoAttivo.descrizione()} chiave={chiaveAiuto} aperto={aiutoAperto} cambia={setAiutoAperto} />
      )}

      {gruppo === 'commercio' && (
        <Sottoschede
          etichetta={t('Commercio')}
          voci={[
            { id: 'stazione', icona: '🏪', etichetta: t('Occasioni in stazione') },
            { id: 'trasporto', icona: '🚚', etichetta: t('Tra due hub') },
            { id: 'preferiti', icona: '⭐', etichetta: t('Preferiti') },
            { id: 'calcolatore', icona: '🧮', etichetta: t('Calcolatore prezzi') },
            { id: 'radar', icona: '📡', etichetta: t('Radar') },
            { id: 'strategie', icona: '🎯', etichetta: t('Strategie') },
          ]}
          attiva={imp.schedaCommercio}
          scegli={(id) => cambiaImpostazioni({ schedaCommercio: id as Impostazioni['schedaCommercio'] })}
        />
      )}
      {gruppo === 'ordini' && (
        <Sottoschede
          etichetta={t('I miei ordini')}
          voci={[
            { id: 'ordini', icona: '📋', etichetta: t('Ordini') },
            {
              id: 'acquisti',
              icona: '📥',
              etichetta: nuoviAcquisti ? `${t('Acquisti')} (${nuoviAcquisti})` : t('Acquisti'),
            },
            { id: 'contratti', icona: '📜', etichetta: t('Contratti') },
          ]}
          attiva={imp.schedaOrdini}
          scegli={(id) => cambiaImpostazioni({ schedaOrdini: id as Impostazioni['schedaOrdini'] })}
        />
      )}
      {gruppo === 'industria' && (
        <Sottoschede
          etichetta={t('Industria')}
          voci={[
            { id: 'classifica', icona: '🏆', etichetta: t('Cosa costruire') },
            { id: 'calcolatore', icona: '🧮', etichetta: t('Calcolatore produzione') },
            { id: 'lavori', icona: '⏳', etichetta: t('Lavori in corso') },
            { id: 'mappa', icona: '🗺️', etichetta: t('Mappa economica') },
          ]}
          attiva={imp.schedaIndustria}
          scegli={(id) => cambiaImpostazioni({ schedaIndustria: id as Impostazioni['schedaIndustria'] })}
        />
      )}
      {gruppo === 'mining' && (
        <Sottoschede
          etichetta={t('Mining')}
          voci={[
            { id: 'minerale', icona: '💎', etichetta: t('Cosa minare') },
            { id: 'mining', icona: '⛏️', etichetta: t('Il mio mining') },
            { id: 'cosafarne', icona: '⚗️', etichetta: t('Cosa farne') },
          ]}
          attiva={imp.schedaMining}
          scegli={(id) => cambiaImpostazioni({ schedaMining: id as Impostazioni['schedaMining'] })}
        />
      )}
      {gruppo === 'risultati' && (
        <Sottoschede
          etichetta={t('Risultati')}
          voci={[
            { id: 'profitti', icona: '💰', etichetta: t('Profitti') },
            { id: 'lotti', icona: '📒', etichetta: t('Lotti') },
            { id: 'statistiche', icona: '📊', etichetta: t('Statistiche') },
            { id: 'traguardi', icona: '🏅', etichetta: t('Traguardi') },
          ]}
          attiva={imp.schedaRisultati}
          scegli={(id) => cambiaImpostazioni({ schedaRisultati: id as Impostazioni['schedaRisultati'] })}
        />
      )}
      {gruppo === 'personaggio' && (
        <Sottoschede
          etichetta={t('Personaggio')}
          voci={[
            { id: 'base', icona: '🪪', etichetta: t('Profilo e skill') },
            { id: 'piano', icona: '🎯', etichetta: t('Piano skill') },
            { id: 'magazzino', icona: '📦', etichetta: t('Magazzino') },
          ]}
          attiva={imp.schedaPersonaggio}
          scegli={(id) => cambiaImpostazioni({ schedaPersonaggio: id as Impostazioni['schedaPersonaggio'] })}
        />
      )}

      {aiutoAperto && <AiutoPannello chiave={chiaveAiuto} />}

      {gruppo === 'inizio' && <Inizio daFare={daFare} characterId={sessione.characterId} saldo={saldo} aggiornato={aggiornato} />}
      {gruppo === 'mercato' && <StatisticheMercato />}

      {/* Le schede restano montate: gli ordini continuano il controllo ogni 5 minuti */}
      <div hidden={!(gruppo === 'commercio' && imp.schedaCommercio === 'stazione')}>
        <Occasioni characterId={sessione.characterId} saldo={saldo} />
      </div>
      <div hidden={!(gruppo === 'commercio' && imp.schedaCommercio === 'trasporto')}>
        <Trasporto characterId={sessione.characterId} saldo={saldo} />
      </div>
      {/* Sempre montata: controlla i preferiti ogni 5 minuti e avvisa anche da un'altra scheda */}
      <Preferiti
        characterId={sessione.characterId}
        attiva={gruppo === 'commercio' && imp.schedaCommercio === 'preferiti'}
      />
      {gruppo === 'commercio' && imp.schedaCommercio === 'calcolatore' && <Calcolatore characterId={sessione.characterId} />}
      {gruppo === 'commercio' && imp.schedaCommercio === 'radar' && <Radar attiva />}
      {gruppo === 'commercio' && imp.schedaCommercio === 'strategie' && <Strategie />}
      <div hidden={!(gruppo === 'ordini' && imp.schedaOrdini === 'ordini')}>
        <Ordini
          characterId={sessione.characterId}
          attiva={gruppo === 'ordini' && imp.schedaOrdini === 'ordini'}
          onDaFare={setDaFare}
        />
      </div>
      {gruppo === 'ordini' && imp.schedaOrdini === 'acquisti' && (
        <Acquisti characterId={sessione.characterId} attiva={gruppo === 'ordini' && imp.schedaOrdini === 'acquisti'} />
      )}
      {gruppo === 'ordini' && imp.schedaOrdini === 'contratti' && <Contratti characterId={sessione.characterId} />}
      <div hidden={gruppo !== 'industria'}>
        <Industria characterId={sessione.characterId} saldo={saldo} />
      </div>
      {/* Sempre montata: avvisa quando un lavoro di industria finisce, anche da un'altra scheda */}
      <Lavori characterId={sessione.characterId} attiva={gruppo === 'industria' && imp.schedaIndustria === 'lavori'} />
      <PromemoriaOrari />
      <GiroGuidato />
      <BarraOrdini />
      <PopupOrdini />
      <Automazioni characterId={sessione.characterId} saldo={saldo} />
      {gruppo === 'mining' && imp.schedaMining === 'minerale' && <MineraleConSkill characterId={sessione.characterId} />}
      {gruppo === 'mining' && imp.schedaMining === 'mining' && <Mining characterId={sessione.characterId} />}
      {gruppo === 'mining' && imp.schedaMining === 'cosafarne' && <CosaFarne characterId={sessione.characterId} />}
      <div hidden={!(gruppo === 'risultati' && imp.schedaRisultati === 'profitti')}>
        <Profitti
          characterId={sessione.characterId}
          attiva={gruppo === 'risultati' && imp.schedaRisultati === 'profitti'}
        />
      </div>
      {gruppo === 'risultati' && imp.schedaRisultati === 'lotti' && (
        <Lotti characterId={sessione.characterId} attiva={gruppo === 'risultati' && imp.schedaRisultati === 'lotti'} />
      )}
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
  voci: { id: string; icona: string; etichetta: string }[]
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
          <span className="icona-menu" aria-hidden="true">
            {v.icona}
          </span>
          {v.etichetta}
        </button>
      ))}
    </div>
  )
}

// Spiegazione del menù e pulsante «?» che apre come si usa la scheda aperta
function Aiuto({
  descrizione,
  chiave,
  aperto,
  cambia,
}: {
  descrizione: string
  chiave: string
  aperto: boolean
  cambia: (aperto: boolean) => void
}) {
  const presente = (AIUTO[chiave]?.() ?? []).length > 0
  return (
    <div className="descrizione-menu">
      <p className="tenue piccolo">{descrizione}</p>
      {presente && (
        <button
          className="pulsante-aiuto"
          data-giro="aiuto"
          aria-expanded={aperto}
          aria-controls="aiuto-scheda"
          aria-label={aperto ? t('Chiudi la spiegazione della scheda') : t('Come si usa questa scheda')}
          title={t('Come si usa questa scheda')}
          onClick={() => cambia(!aperto)}
        >
          {aperto ? '✕' : '?'}
        </button>
      )}
    </div>
  )
}

// Sta sotto le schede, vicino a quello che spiega; cambia da solo quando cambi scheda
function AiutoPannello({ chiave }: { chiave: string }) {
  const righe = AIUTO[chiave]?.() ?? []
  if (righe.length === 0) return null
  return (
    <div id="aiuto-scheda" className="pannello blocco aiuto-scheda" role="region" aria-label={t('Come si usa questa scheda')}>
      <ul>
        {righe.map((r) => (
          <li key={r} className="piccolo">
            {r}
          </li>
        ))}
      </ul>
    </div>
  )
}

// «Cosa minare» usa le skill di raffinazione del personaggio
function MineraleConSkill({ characterId }: { characterId: number }) {
  const [skill, setSkill] = useState<Skill | null>(null)
  useEffect(() => {
    caricaSkill(characterId)
      .then(setSkill)
      .catch(() => setSkill(null))
  }, [characterId])
  return <Minerale skill={skill} />
}

export default App
