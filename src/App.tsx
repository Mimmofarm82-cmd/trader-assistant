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
import Inizio from './Inizio'
import CapitaleDisponibile from './Capitale'
import Liquidazione from './Liquidazione'
import Impostazioni from './Impostazioni'
import OrariMigliori, { PromemoriaOrari } from './OrariMigliori'
import PrevisioniRealta from './PrevisioniRealta'
import Apprendimento from './Apprendimento'
import { BarraInBasso, MenuLaterale, SottoMenu, useIndirizzo, type Contatori } from './Navigazione'
import { MENU, nomePagina } from './lib/menu'
import { percorso, posizioneDa, type Gruppo } from './lib/navigazione'
import { HUB } from './config'
import { caricaSkill, type Skill } from './lib/skill'
import { useImpostazioni } from './lib/impostazioni'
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
          {sessione && <TestataPersonaggio />}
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

/** In alto a destra: l'hub in uso, il profilo del personaggio e le impostazioni. */
function TestataPersonaggio() {
  const imp = useImpostazioni()
  const { gruppo } = posizioneDa(imp as unknown as Record<string, unknown>)
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  return (
    <>
      <a
        className="pulsante-testata"
        href={percorso({ gruppo: 'personaggio', pagina: 'profilo' })}
        aria-current={gruppo === 'personaggio' ? 'page' : undefined}
        data-giro="personaggio"
        title={t('Profilo, skill e hub del personaggio')}
      >
        <span aria-hidden="true">👤</span> <span className="voce-testo">{t('Hub: {hub}', { hub: hub.nome })}</span>
      </a>
      <a
        className="pulsante-testata"
        href={percorso({ gruppo: 'impostazioni', pagina: null })}
        aria-current={gruppo === 'impostazioni' ? 'page' : undefined}
        data-giro="impostazioni"
        aria-label={t('Impostazioni')}
        title={t('Impostazioni')}
      >
        <span aria-hidden="true">⚙️</span>
      </a>
    </>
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
  const { gruppo, pagina } = posizioneDa(imp as unknown as Record<string, unknown>)
  const urgenti = useCoseDaFare().filter((c) => c.priorita === 1).length
  const nuoviAcquisti = useAcquisti().nuovi // ordini di acquisto riempiti che non hai ancora visto
  const [aiutoAperto, setAiutoAperto] = useState(false)
  const chiaveAiuto = pagina ? `${gruppo}/${pagina}` : gruppo
  const [daFare, setDaFare] = useState(0)
  const [avvisoIndirizzo, chiudiAvvisoIndirizzo] = useIndirizzo()
  const contatori: Contatori = { inizio: urgenti, ordini: daFare, 'ordini/ordini': daFare, 'ordini/rivendere': nuoviAcquisti }
  const id = sessione.characterId
  const qui = (g: Gruppo, p?: string) => gruppo === g && (p === undefined || pagina === p)
  // Il titolo della finestra dice dove sei (utile anche con più schede del browser)
  useEffect(() => {
    document.title = `${nomePagina(gruppo, pagina)} · Trader Assistant`
  }, [gruppo, pagina])
  // Cambiando pagina si riparte dall'alto
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [gruppo, pagina])

  return (
    <div className="corpo">
      <MenuLaterale contatori={contatori} />
      <main className="contenuto" id="contenuto">
        {gruppo === 'inizio' && (
          <div className="pannello">
            <div className="personaggio">
              <img src={ritratto(id)} alt={t('Ritratto di {nome}', { nome: sessione.characterName })} />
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
        )}
        {gruppo !== 'inizio' && (
          <div className="saldo-breve tenue piccolo" aria-live="polite">
            {t('Portafoglio')}: <b className="isk-piccolo">{saldo === null ? '…' : formattaIsk(saldo)}</b>
            {errore && <span className="negativo"> · {errore}</span>}
          </div>
        )}

        {avvisoIndirizzo && (
          <div className="avviso-indirizzo pannello" role="alert">
            <p>{avvisoIndirizzo}</p>
            <button onClick={chiudiAvvisoIndirizzo}>{t('Chiudi')}</button>
          </div>
        )}

        {gruppo === 'inizio' && <Bentornato characterId={id} daFare={daFare} />}

        <div className="titolo-pagina">
          <span aria-hidden="true">{MENU[gruppo].icona}</span> {MENU[gruppo].etichetta()}
        </div>
        <Aiuto descrizione={MENU[gruppo].descrizione()} chiave={chiaveAiuto} aperto={aiutoAperto} cambia={setAiutoAperto} />
        <SottoMenu contatori={contatori} />

        {aiutoAperto && <AiutoPannello chiave={chiaveAiuto} />}

        {gruppo === 'inizio' && <Inizio daFare={daFare} characterId={id} saldo={saldo} aggiornato={aggiornato} />}

        {/* Trading. Alcune pagine restano montate: continuano i loro controlli anche da un'altra pagina */}
        <div hidden={!qui('trading', 'stazione')}>
          <Occasioni characterId={id} saldo={saldo} />
        </div>
        {qui('trading', 'mercato') && <StatisticheMercato />}
        <div hidden={!qui('trading', 'trasporto')}>
          <Trasporto characterId={id} saldo={saldo} />
        </div>
        {/* Sempre montata: controlla i preferiti ogni 5 minuti e avvisa anche da un'altra pagina */}
        <Preferiti characterId={id} attiva={qui('trading', 'preferiti')} />
        {qui('trading', 'radar') && <Radar attiva />}
        {qui('trading', 'calcolatore') && <Calcolatore characterId={id} />}
        {qui('trading', 'strategie') && <Strategie />}

        {/* I miei ordini: «Ordini» resta montata, controlla gli ordini ogni 5 minuti */}
        <div hidden={!qui('ordini', 'ordini')}>
          <Ordini characterId={id} attiva={qui('ordini', 'ordini')} onDaFare={setDaFare} />
        </div>
        {qui('ordini', 'rivendere') && <Acquisti characterId={id} attiva />}
        {qui('ordini', 'contratti') && <Contratti characterId={id} />}

        {/* Patrimonio */}
        {qui('patrimonio', 'capitale') && <CapitaleDisponibile characterId={id} saldo={saldo} />}
        {qui('patrimonio', 'magazzino') && <Magazzino characterId={id} />}
        {qui('patrimonio', 'liquidazione') && <Liquidazione characterId={id} />}

        {/* Mining */}
        {qui('mining', 'minerale') && <MineraleConSkill characterId={id} />}
        {qui('mining', 'mining') && <Mining characterId={id} />}
        {qui('mining', 'cosafarne') && <CosaFarne characterId={id} />}

        {/* Industria */}
        <div hidden={gruppo !== 'industria'}>
          <Industria characterId={id} saldo={saldo} />
        </div>
        {/* Sempre montata: avvisa quando un lavoro di industria finisce, anche da un'altra pagina */}
        <Lavori characterId={id} attiva={qui('industria', 'lavori')} />

        {/* Risultati */}
        <div hidden={!qui('risultati', 'profitti')}>
          <Profitti characterId={id} attiva={qui('risultati', 'profitti')} />
        </div>
        {qui('risultati', 'lotti') && <Lotti characterId={id} attiva />}
        <div hidden={!qui('risultati', 'statistiche')}>
          <Statistiche characterId={id} attiva={qui('risultati', 'statistiche')} />
        </div>
        {qui('risultati', 'previsioni') && (
          <section className="previsioni-pagina">
            <PrevisioniRealta characterId={id} attiva />
            <Apprendimento attiva />
          </section>
        )}
        {qui('risultati', 'orari') && <OrariMigliori versione={null} />}
        <div hidden={!qui('risultati', 'traguardi')}>
          <Traguardi characterId={id} attiva={qui('risultati', 'traguardi')} />
        </div>

        {/* Personaggio */}
        {qui('personaggio', 'profilo') && <Profilo characterId={id} />}
        {qui('personaggio', 'piano') && <PianoSkill characterId={id} />}

        {gruppo === 'impostazioni' && <Impostazioni />}
      </main>

      <BarraInBasso contatori={contatori} />
      <PromemoriaOrari />
      <GiroGuidato />
      <BarraOrdini />
      <PopupOrdini />
      <Automazioni characterId={id} saldo={saldo} />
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
