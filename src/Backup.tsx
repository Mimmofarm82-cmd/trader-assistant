// Backup e ripristino dei dati salvati in questo browser. Il login non c'è mai nel file.
import { useEffect, useState } from 'react'
import { cancellaArchivio, leggiArchivio, scriviArchivio } from './lib/archivio'
import { memoriaCompleta } from './lib/memoria'
import {
  applicaRipristino, contieneSegreti, creaBackup, DIMENSIONE_MASSIMA, dividiEccedenze, leggiBackup, personaggioAttivo,
  preparaRipristino, type ContoChiave, type Destinazione, type ErroreBackup, type FileBackup, type Scelte,
} from './lib/backup'
import { archivia, FINESTRA } from './lib/storicoEsteso'
import { formattaData, formattaNumero } from './lib/esi'
import { locale, t } from './lib/lingua'

const ANNULLA = 'annulla-ripristino'

interface Annullamento {
  quando: string
  personaggio: number | null
  precedenti: Record<string, string | null>
}

const nomeChiave = (k: string) =>
  ({
    'ta.transazioni': t('Compravendite'),
    'ta.registro': t('Registro del portafoglio'),
    'ta.copertura': t('Periodi letti per intero'),
    'ta.previsioni': t('Previsioni'),
    'ta.patrimonio': t('Storico del patrimonio'),
    'ta.traguardi': t('Traguardi'),
    'ta.usi': t('Contatori di utilizzo'),
    'ta.modifiche': t('Modifiche recenti agli ordini'),
    'ta.visita': t('Ultima visita'),
    'ta.origini': t('Origine degli oggetti'),
    'ta.impostazioni': t('Impostazioni'),
    'ta.preferiti': t('Preferiti'),
    'ta.nascosti': t('Oggetti nascosti'),
    'ta.osservazioni': t('Riempimenti osservati'),
    'ta.riempimenti': t('Riempimenti degli ordini'),
    'ta.strategie': t('Strategie'),
    'ta.spazio-lavoro': t('Spazio di lavoro'),
    'ta.piano-industria': t('Piani di produzione seguiti'),
  })[k] ?? k

const testoErrore = (e: ErroreBackup) =>
  e.codice === 'troppo-grande'
    ? t('Il file è troppo grande (più di 25 MB): non è un backup di Trader Assistant.')
    : e.codice === 'non-json'
      ? t('Il file non si legge: è rovinato o non è un backup.')
      : e.codice === 'formato'
        ? t('Questo file non è un backup di Trader Assistant.')
        : e.codice === 'versione-nuova'
          ? t('Il backup è stato fatto con una versione più nuova del programma: ricarica la pagina per aggiornarlo e riprova.')
          : t('Il file ha dati non validi in «{parte}»: non ho cambiato niente.', { parte: nomeChiave(e.dove) })

const testoDestinazione = (d: Destinazione) =>
  d === 'attivo'
    ? t('È il personaggio con cui sei entrato: i dati vanno a lui.')
    : d === 'collegato'
      ? t('Altro personaggio collegato in questo browser: i dati restano a lui.')
      : t('Personaggio non collegato qui: i dati lo aspettano finché entri con il suo login EVE.')

const dataOra = (iso: string) => (iso ? new Date(iso).toLocaleString(locale) : '—')

function Conti({ chiavi }: { chiavi: ContoChiave[] }) {
  if (!chiavi.length) return null
  return (
    <div className="tabella-scorre">
      <table className="tabella-minerale">
        <thead>
          <tr>
            <th scope="col">{t('Dati')}</th>
            <th scope="col">{t('Nel file')}</th>
            <th scope="col">{t('Nuovi')}</th>
            <th scope="col">{t('Già presenti')}</th>
            <th scope="col">{t('Diversi da qui')}</th>
          </tr>
        </thead>
        <tbody>
          {chiavi.map((c) => (
            <tr key={c.chiave}>
              <th scope="row">{nomeChiave(c.chiave)}</th>
              <td>{formattaNumero(c.nelFile)}</td>
              <td>{formattaNumero(c.nuovi)}</td>
              <td>{formattaNumero(c.uguali)}</td>
              <td>{formattaNumero(c.conflitti)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function Backup() {
  const [errore, setErrore] = useState<string | null>(null)
  const [erroreFile, setErroreFile] = useState(false)
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const [file, setFile] = useState<{ f: FileBackup; ignorate: string[]; nome: string } | null>(null)
  const [scelte, setScelte] = useState<Scelte>({ modo: 'unisci', personaggi: [], comuni: false })
  const [capito, setCapito] = useState(false)
  const [annulla, setAnnulla] = useState<Annullamento | null>(null)
  const [lavoro, setLavoro] = useState(false)

  useEffect(() => {
    leggiArchivio<Annullamento>(ANNULLA)
      .then((a) => setAnnulla(a ?? null))
      .catch(() => setAnnulla(null))
  }, [])

  const scarica = async () => {
    setErrore(null)
    setErroreFile(false)
    // Anche i personaggi spostati in IndexedDB finiscono nel backup
    const f = creaBackup(await memoriaCompleta(), __VERSIONE_APP__)
    const testo = JSON.stringify(f)
    if (contieneSegreti(testo)) return setErrore(t('Ho fermato il backup: sembrava contenere dati di accesso. Non ho scaricato niente.'))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([testo], { type: 'application/json' }))
    a.download = `trader-assistant-backup-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
    setMessaggio(
      t('Backup scaricato. Personaggi nel file: {n}. Conservalo in un posto sicuro; per usarlo su un altro dispositivo apri «Ripristina da un file».', {
        n: f.personaggi.length,
      }),
    )
  }

  const scegliFile = async (input: HTMLInputElement) => {
    setErrore(null)
    setMessaggio(null)
    setFile(null)
    setCapito(false)
    setErroreFile(false)
    const scelto = input.files?.[0]
    input.value = ''
    if (!scelto) return
    const sbagliato = (testo: string) => {
      setErroreFile(true)
      setErrore(testo)
    }
    if (scelto.size > DIMENSIONE_MASSIMA) return sbagliato(testoErrore({ codice: 'troppo-grande' }))
    const r = leggiBackup(await scelto.text())
    if (!r.ok) return sbagliato(testoErrore(r.errore))
    if (!r.file.personaggi.length && !Object.keys(r.file.comuni).length)
      return sbagliato(t('Il backup è vuoto: non c\'è niente da ripristinare.'))
    setFile({ f: r.file, ignorate: r.ignorate, nome: scelto.name })
    setScelte({ modo: 'unisci', personaggi: r.file.personaggi.map((p) => p.id), comuni: false })
  }

  const anteprima = file ? preparaRipristino(localStorage, file.f, scelte) : null
  const daScrivere = anteprima ? Object.keys(anteprima.scritture).length : 0
  const pronto = !!anteprima && daScrivere > 0 && (scelte.modo === 'unisci' || capito)

  const ripristina = async () => {
    if (!anteprima || !pronto) return
    setLavoro(true)
    setErrore(null)
    try {
      // Prima salvo com'era, per poter annullare: se non riesco, mi fermo
      const precedenti: Record<string, string | null> = {}
      for (const k of Object.keys(anteprima.scritture)) precedenti[k] = localStorage.getItem(k)
      const copia: Annullamento = { quando: new Date().toISOString(), personaggio: personaggioAttivo(localStorage), precedenti }
      try {
        await scriviArchivio(ANNULLA, copia)
      } catch {
        setLavoro(false)
        return setErrore(t('Non riesco a salvare la copia per annullare (memoria del browser piena o bloccata): non ho cambiato niente.'))
      }
      // Elenchi più lunghi della finestra di localStorage: la parte vecchia va nell'archivio del personaggio
      const { scritture, eccedenze } = dividiEccedenze(anteprima.scritture, personaggioAttivo(localStorage), FINESTRA)
      for (const e of eccedenze) {
        if ((await archivia(e.tipo, e.id, e.voci).catch(() => null)) === null) {
          setLavoro(false)
          return setErrore(t('Il backup contiene più storico di quanto il browser tenga a portata di mano e non riesco a salvarlo nell’archivio (IndexedDB): non ho cambiato niente.'))
        }
      }
      applicaRipristino(localStorage, scritture)
      window.location.reload()
    } catch {
      setLavoro(false)
      setErrore(t('Il ripristino non è riuscito (memoria del browser piena?): ho rimesso i dati com\'erano.'))
    }
  }

  const annullaRipristino = async () => {
    if (!annulla) return
    if (annulla.personaggio !== personaggioAttivo(localStorage))
      return setErrore(t('Per annullare entra con il personaggio che era attivo durante il ripristino.'))
    try {
      applicaRipristino(localStorage, annulla.precedenti)
      await cancellaArchivio(ANNULLA)
      window.location.reload()
    } catch {
      setErrore(t('Non sono riuscito ad annullare: i dati sono rimasti come dopo il ripristino.'))
    }
  }

  const tieni = async () => {
    await cancellaArchivio(ANNULLA).catch(() => undefined)
    setAnnulla(null)
  }

  return (
    <div className="pannello blocco backup">
      <h3>{t('Backup e ripristino')}</h3>
      <p className="piccolo">
        {t('Il backup salva in un file le compravendite, il registro, le previsioni, i traguardi, l\'origine degli oggetti e le impostazioni di tutti i personaggi di questo browser. Non contiene il login né la password: dopo il ripristino entri di nuovo con EVE.')}
      </p>

      {annulla && (
        <div className="avviso" role="status">
          <p>{t('Ultimo ripristino: {quando}.', { quando: dataOra(annulla.quando) })}</p>
          <div className="azioni">
            <button onClick={annullaRipristino}>{t('Annulla il ripristino')}</button>
            <button onClick={tieni}>{t('Va bene così')}</button>
          </div>
        </div>
      )}

      <div className="azioni">
        <button className="primario" onClick={scarica}>
          {t('Scarica il backup')}
        </button>
        <label className={`bottone-file ${erroreFile ? 'da-correggere' : ''}`}>
          <span>
            {t('Ripristina da un file')} {erroreFile && <em>{t('da correggere')}</em>}
          </span>
          <input
            type="file"
            accept=".json,application/json"
            aria-invalid={erroreFile ? true : undefined}
            onChange={(e) => scegliFile(e.currentTarget)}
          />
        </label>
      </div>

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {messaggio && (
        <p className="messaggio piccolo" role="status">
          {messaggio}
        </p>
      )}

      {file && anteprima && (
        <div className="anteprima-backup">
          <h4>{t('Cosa c\'è nel file')}</h4>
          <p className="piccolo tenue">
            {t('File {nome}, creato il {quando}.', { nome: file.nome, quando: dataOra(file.f.creato) })}
          </p>
          {file.ignorate.length > 0 && (
            <p className="piccolo tenue">
              {t('Parti ignorate perché non ammesse: {elenco}.', { elenco: file.ignorate.join(', ') })}
            </p>
          )}

          {anteprima.personaggi.map((p) => (
            <fieldset key={p.id} className="personaggio-backup">
              <legend>
                <label className="interruttore">
                  <input
                    type="checkbox"
                    checked={scelte.personaggi.includes(p.id)}
                    onChange={(e) =>
                      setScelte({
                        ...scelte,
                        personaggi: e.target.checked ? [...scelte.personaggi, p.id] : scelte.personaggi.filter((x) => x !== p.id),
                      })
                    }
                  />
                  <strong>{p.nome || t('Personaggio {id}', { id: p.id })}</strong>
                </label>
              </legend>
              <p className="piccolo">{testoDestinazione(p.destinazione)}</p>
              {p.dal && p.al && (
                <p className="piccolo tenue">
                  {t('Compravendite dal {dal} al {al}.', { dal: formattaData(p.dal), al: formattaData(p.al) })}
                </p>
              )}
              <Conti chiavi={p.chiavi} />
            </fieldset>
          ))}

          {anteprima.comuni.length > 0 && (
            <fieldset className="personaggio-backup">
              <legend>
                <label className="interruttore">
                  <input type="checkbox" checked={scelte.comuni} onChange={(e) => setScelte({ ...scelte, comuni: e.target.checked })} />
                  <strong>{t('Anche impostazioni, preferiti, oggetti nascosti, strategie, spazio di lavoro e piani di produzione')}</strong>
                </label>
              </legend>
              <Conti chiavi={anteprima.comuni} />
            </fieldset>
          )}

          <div className="schede piccole" role="radiogroup" aria-label={t('Come ripristinare')}>
            <button
              role="radio"
              aria-checked={scelte.modo === 'unisci'}
              className={scelte.modo === 'unisci' ? 'attiva' : ''}
              onClick={() => setScelte({ ...scelte, modo: 'unisci' })}
            >
              {t('Unisci (consigliato)')}
            </button>
            <button
              role="radio"
              aria-checked={scelte.modo === 'sostituisci'}
              className={scelte.modo === 'sostituisci' ? 'attiva' : ''}
              onClick={() => setScelte({ ...scelte, modo: 'sostituisci' })}
            >
              {t('Sostituisci')}
            </button>
          </div>
          <p className="piccolo tenue">
            {scelte.modo === 'unisci'
              ? t('Unisci: aggiungo solo quello che manca. Se un dato c\'è già ma è diverso, resta quello di questo browser.')
              : t('Sostituisci: per le parti scelte i dati di questo browser vengono rimpiazzati da quelli del file.')}
          </p>
          {scelte.modo === 'sostituisci' && (
            <label className="interruttore">
              <input type="checkbox" checked={capito} onChange={(e) => setCapito(e.target.checked)} />
              {t('Ho capito: i dati scelti in questo browser saranno sostituiti (potrò annullare dopo).')}
            </label>
          )}

          <div className="azioni">
            <button className="primario" onClick={ripristina} disabled={!pronto || lavoro}>
              {lavoro ? t('Ripristino…') : t('Ripristina')}
            </button>
            <button onClick={() => setFile(null)}>{t('Chiudi')}</button>
          </div>
          {daScrivere === 0 && <p className="piccolo tenue">{t('Niente da cambiare: questo browser ha già tutti questi dati.')}</p>}
        </div>
      )}
    </div>
  )
}
