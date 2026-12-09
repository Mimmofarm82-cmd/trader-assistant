import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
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
import { useAcquisti } from './lib/rivendere'
import StatoRete from './StatoRete'
import Preferiti from './Preferiti'
import Profitti from './Profitti'
import Statistiche from './Statistiche'
import Traguardi from './Traguardi'
import Trasporto from './Trasporto'
import CapitaleDisponibile from './Capitale'
import Strategie from './Strategie'
import Lavori from './Lavori'
import GiroGuidato from './GiroGuidato'
import Automazioni from './Automazioni'
import BarraOrdini from './BarraOrdini'
import PopupOrdini from './PopupOrdini'
import RiassuntoPortafoglio from './RiassuntoPortafoglio'
import CampanellaNotifiche from './CampanellaNotifiche'
import { useCoseDaFare } from './lib/daFare'
import { AIUTO } from './lib/aiuto'
import Inizio from './Inizio'
import OrariMigliori, { PromemoriaOrari } from './OrariMigliori'
import { BarraInBasso, MenuLaterale, SottoMenu, useIndirizzo, type Contatori } from './Navigazione'
import { nomePagina, titoloDi } from './lib/menu'
import { modalitaDa, percorso, posizioneDa, type Gruppo } from './lib/navigazione'
import { HUB } from './config'
import { caricaSkill, type Skill } from './lib/skill'
import { useImpostazioni } from './lib/impostazioni'
import { altriPersonaggi, cambiaPersonaggio, parcheggia, riprendi } from './lib/personaggi'

// Pagine aperte solo quando le visiti: si scaricano la prima volta che servono, così l'apertura
// del programma (soprattutto sul telefono) è più leggera
const StatisticheMercato = lazy(() => import('./StatisticheMercato'))
const Radar = lazy(() => import('./Radar'))
const Calcolatore = lazy(() => import('./Calcolatore'))
const Acquisti = lazy(() => import('./Acquisti'))
const Contratti = lazy(() => import('./Contratti'))
const Magazzino = lazy(() => import('./Magazzino'))
const Liquidazione = lazy(() => import('./Liquidazione'))
const Mining = lazy(() => import('./Mining'))
const CosaFarne = lazy(() => import('./CosaFarne'))
const Minerale = lazy(() => import('./Minerale'))
const Lotti = lazy(() => import('./Lotti'))
const PrevisioniRealta = lazy(() => import('./PrevisioniRealta'))
const Apprendimento = lazy(() => import('./Apprendimento'))
const Profilo = lazy(() => import('./Profilo'))
const PianoSkill = lazy(() => import('./PianoSkill'))
const Impostazioni = lazy(() => import('./Impostazioni'))
const Industria = lazy(() => import('./Industria'))
const PianoDiCrescita = lazy(() => import('./PianoDiCrescita'))
const Oggi = lazy(() => import('./Oggi'))

function Pagina({ children }: { children: ReactNode }) {
  return <Suspense fallback={<p className="tenue" role="status">{t('Carico la pagina…')}</p>}>{children}</Suspense>
}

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
  const modalita = modalitaDa(imp as unknown as Record<string, unknown>)
  const titolo = titoloDi(modalita, { gruppo, pagina })
  const urgenti = useCoseDaFare().filter((c) => c.priorita === 1).length
  const nuoviAcquisti = useAcquisti().nuovi // ordini di acquisto riempiti che non hai ancora visto
  const [aiutoAperto, setAiutoAperto] = useState(false)
  const chiaveAiuto = pagina ? `${gruppo}/${pagina}` : gruppo
  const [daFare, setDaFare] = useState(0)
  const [avvisoIndirizzo, chiudiAvvisoIndirizzo] = useIndirizzo()
  const contatori: Contatori = { inizio: urgenti, oggi: urgenti, ordini: daFare, 'ordini/ordini': daFare, 'ordini/rivendere': nuoviAcquisti }
  const id = sessione.characterId
  // Industria: montata dalla prima visita in poi (stato derivato, niente effetto)
  const [industriaVista, setIndustriaVista] = useState(gruppo === 'industria')
  if (gruppo === 'industria' && !industriaVista) setIndustriaVista(true)
  const qui = (g: Gruppo, p?: string) => gruppo === g && (p === undefined || pagina === p)
  // Il titolo della finestra dice dove sei (utile anche con più schede del browser)
  const nomeQui = nomePagina(modalita, { gruppo, pagina })
  useEffect(() => {
    document.title = `${nomeQui} · Trader Assistant`
  }, [nomeQui])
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
            <RiassuntoPortafoglio characterId={id} />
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
          <span aria-hidden="true">{titolo.icona}</span> {titolo.etichetta()}
        </div>
        <Aiuto descrizione={titolo.descrizione()} chiave={chiaveAiuto} aperto={aiutoAperto} cambia={setAiutoAperto} />
        <SottoMenu contatori={contatori} />
        <NaturaPagina gruppo={gruppo} />

        {aiutoAperto && <AiutoPannello chiave={chiaveAiuto} />}

        {gruppo === 'inizio' && <Inizio daFare={daFare} characterId={id} saldo={saldo} aggiornato={aggiornato} />}
        {gruppo === 'oggi' && <Pagina><Oggi characterId={id} saldo={saldo} /></Pagina>}

        {/* Trading. Alcune pagine restano montate: continuano i loro controlli anche da un'altra pagina */}
        <div hidden={!qui('trading', 'stazione')}>
          <Occasioni characterId={id} saldo={saldo} />
        </div>
        {qui('trading', 'mercato') && <Pagina><StatisticheMercato /></Pagina>}
        <div hidden={!qui('trading', 'trasporto')}>
          <Trasporto characterId={id} saldo={saldo} />
        </div>
        {/* Sempre montata: controlla i preferiti ogni 5 minuti e avvisa anche da un'altra pagina */}
        <Preferiti characterId={id} attiva={qui('trading', 'preferiti')} />
        {qui('trading', 'radar') && <Pagina><Radar attiva /></Pagina>}
        {qui('trading', 'calcolatore') && <Pagina><Calcolatore characterId={id} /></Pagina>}
        {qui('trading', 'strategie') && <Strategie />}

        {/* I miei ordini: «Ordini» resta montata, controlla gli ordini ogni 5 minuti */}
        <div hidden={!qui('ordini', 'ordini')}>
          <Ordini characterId={id} attiva={qui('ordini', 'ordini')} onDaFare={setDaFare} />
        </div>
        {qui('ordini', 'rivendere') && <Pagina><Acquisti characterId={id} attiva /></Pagina>}
        {qui('ordini', 'contratti') && <Pagina><Contratti characterId={id} /></Pagina>}

        {/* Patrimonio */}
        {qui('patrimonio', 'capitale') && <Pagina><CapitaleDisponibile characterId={id} saldo={saldo} /></Pagina>}
        {qui('patrimonio', 'magazzino') && <Pagina><Magazzino characterId={id} /></Pagina>}
        {qui('patrimonio', 'liquidazione') && <Pagina><Liquidazione characterId={id} /></Pagina>}

        {/* Mining */}
        {qui('mining', 'minerale') && <Pagina><MineraleConSkill characterId={id} /></Pagina>}
        {qui('mining', 'mining') && <Pagina><Mining characterId={id} /></Pagina>}
        {qui('mining', 'cosafarne') && <Pagina><CosaFarne characterId={id} /></Pagina>}

        {/* Industria */}
        {/* Si scarica alla prima visita, poi resta montata (nascosta) per non perdere i calcoli */}
        {industriaVista && (
          <div hidden={gruppo !== 'industria'}>
            <Pagina>
              <Industria characterId={id} saldo={saldo} />
            </Pagina>
          </div>
        )}
        {/* Sempre montata: avvisa quando un lavoro di industria finisce, anche da un'altra pagina */}
        <Lavori characterId={id} attiva={qui('industria', 'lavori')} />

        {/* Risultati */}
        <div hidden={!qui('risultati', 'profitti')}>
          <Profitti characterId={id} attiva={qui('risultati', 'profitti')} />
        </div>
        {qui('risultati', 'lotti') && <Pagina><Lotti characterId={id} attiva /></Pagina>}
        <div hidden={!qui('risultati', 'statistiche')}>
          <Statistiche characterId={id} attiva={qui('risultati', 'statistiche')} />
        </div>
        {qui('risultati', 'previsioni') && (
          <Pagina>
            <section className="previsioni-pagina">
              <PrevisioniRealta characterId={id} attiva />
              <Apprendimento attiva />
            </section>
          </Pagina>
        )}
        {qui('risultati', 'orari') && <OrariMigliori versione={null} />}
        <div hidden={!qui('risultati', 'traguardi')}>
          <Traguardi characterId={id} attiva={qui('risultati', 'traguardi')} />
        </div>
        {qui('risultati', 'crescita') && <Pagina><PianoDiCrescita characterId={id} /></Pagina>}

        {/* Personaggio */}
        {qui('personaggio', 'profilo') && <Pagina><Profilo characterId={id} /></Pagina>}
        {qui('personaggio', 'piano') && <Pagina><PianoSkill characterId={id} /></Pagina>}

        {gruppo === 'impostazioni' && <Pagina><Impostazioni /></Pagina>}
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

/**
 * Che cosa mostra la pagina: una simulazione, i tuoi ordini veri o risultati già realizzati.
 * Con i collegamenti alle altre due, così si passa dall'una all'altra senza confonderle.
 */
function NaturaPagina({ gruppo }: { gruppo: Gruppo }) {
  const tipi: { g: Gruppo; testo: () => string; vai: () => string }[] = [
    { g: 'trading', testo: () => t('Simulazioni: niente è ancora comprato né venduto.'), vai: () => t('Occasioni da simulare') },
    { g: 'ordini', testo: () => t('I tuoi ordini veri nel gioco: qui decidi cosa sistemare.'), vai: () => t('Azioni sui tuoi ordini') },
    { g: 'risultati', testo: () => t('Risultati già realizzati, dalle tue compravendite vere.'), vai: () => t('Risultati realizzati') },
  ]
  const qui = tipi.find((x) => x.g === gruppo)
  if (!qui) return null
  return (
    <p className="natura-pagina piccolo">
      <strong>{qui.testo()}</strong>{' '}
      {tipi
        .filter((x) => x.g !== gruppo)
        .map((x, i) => (
          <span key={x.g}>
            {i > 0 && ' · '}
            <a href={percorso({ gruppo: x.g, pagina: null })}>{x.vai()}</a>
          </span>
        ))}
    </p>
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
