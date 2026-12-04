import { useCallback, useEffect, useRef, useState } from 'react'
import { notifica, suonaAvviso } from './lib/avvisi'
import { leggiImpostazioni } from './lib/impostazioni'
import { formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { apriNelGioco, caricaOrdini, type OrdineAnalizzato, type StatoOrdine } from './lib/mercato'
import { attesaRimasta, leggiModifiche, registraModifica } from './lib/modifiche'
import { mmss, useAdesso } from './lib/orologio'
import { testoPerIlGioco } from './lib/prezzi'

// CCP aggiorna i tuoi ordini circa ogni 20 minuti e il mercato ogni 5:
// controllare più spesso non darebbe dati più freschi.
const OGNI_MINUTI = 5

const etichette: Record<StatoOrdine, string> = {
  superato: 'Superato',
  migliore: 'Sei il migliore',
  solo: 'Nessun concorrente',
  sconosciuto: 'Non verificabile',
}

async function copiaPrezzo(prezzo: number): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(testoPerIlGioco(prezzo))
    return true
  } catch {
    return false
  }
}

export default function Ordini({
  characterId,
  attiva,
  onDaFare,
}: {
  characterId: number
  attiva: boolean // la scheda è visibile: solo allora valgono le scorciatoie da tastiera
  onDaFare?: (quanti: number) => void
}) {
  const [ordini, setOrdini] = useState<OrdineAnalizzato[] | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [aggiornato, setAggiornato] = useState<Date | null>(null)
  const [caricamento, setCaricamento] = useState(false)
  const [saltati, setSaltati] = useState<Set<number>>(new Set())
  const adesso = useAdesso()

  const giaSegnalati = useRef<Set<number> | null>(null)

  const aggiorna = useCallback(async () => {
    setCaricamento(true)
    try {
      const nuovi = await caricaOrdini(characterId, leggiModifiche())
      // Avviso solo per i sorpassi nuovi (non al primo caricamento).
      const superatiOra = new Set(nuovi.filter((o) => o.stato === 'superato').map((o) => o.id))
      if (giaSegnalati.current) {
        const appena = nuovi.filter((o) => superatiOra.has(o.id) && !giaSegnalati.current!.has(o.id))
        if (appena.length) {
          const imp = leggiImpostazioni()
          if (imp.avvisoSonoro) suonaAvviso()
          if (imp.notifiche)
            notifica(
              `Superato su ${appena.length} ordin${appena.length === 1 ? 'e' : 'i'}`,
              appena.map((o) => o.nome).join(', '),
            )
        }
      }
      giaSegnalati.current = superatiOra
      setOrdini(nuovi)
      setAggiornato(new Date())
      setSaltati(new Set())
      setErrore(null)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCaricamento(false)
    }
  }, [characterId])

  useEffect(() => {
    aggiorna()
    const t = setInterval(aggiorna, OGNI_MINUTI * 60_000)
    return () => clearInterval(t)
  }, [aggiorna])

  // Coda: ordini superati e già modificabili, prima quelli che valgono di più.
  const superati = ordini?.filter((o) => o.stato === 'superato') ?? []
  const coda = superati
    .filter((o) => attesaRimasta(o.ultimaModifica, adesso) === 0 && !saltati.has(o.id))
    .sort((a, b) => b.prezzo * b.rimanenti - a.prezzo * a.rimanenti)
  const inAttesa = (ordini ?? [])
    .filter((o) => attesaRimasta(o.ultimaModifica, adesso) > 0)
    .sort((a, b) => a.ultimaModifica - b.ultimaModifica)
  const prossimo = coda[0] ?? null

  useEffect(() => {
    onDaFare?.(coda.length)
  }, [coda.length, onDaFare])

  // L'hai sistemato nel gioco: ricorda il nuovo prezzo e fa partire i 5 minuti.
  const segnaFatto = (o: OrdineAnalizzato) => {
    if (o.prezzoConsigliato === null) return
    registraModifica(o.id, o.prezzoConsigliato)
    const nuovoPrezzo = o.prezzoConsigliato
    setOrdini(
      (prec) =>
        prec?.map((x) =>
          x.id === o.id
            ? {
                ...x,
                prezzo: nuovoPrezzo,
                stato: 'migliore',
                prezzoConsigliato: null,
                ultimaModifica: Date.now(),
              }
            : x,
        ) ?? null,
    )
  }

  const salta = (o: OrdineAnalizzato) => setSaltati((s) => new Set(s).add(o.id))

  const inVendita = ordini?.filter((o) => !o.acquisto).reduce((s, o) => s + o.prezzo * o.rimanenti, 0) ?? 0
  const inAcquisto = ordini?.filter((o) => o.acquisto).reduce((s, o) => s + o.prezzo * o.rimanenti, 0) ?? 0

  return (
    <section className="ordini">
      <div className="ordini-testata">
        <h2>I tuoi ordini</h2>
        <button onClick={aggiorna} disabled={caricamento}>
          {caricamento ? 'Aggiorno…' : 'Aggiorna'}
        </button>
      </div>
      <p className="tenue">
        {aggiornato ? (
          <>
            Aggiornato alle{' '}
            {aggiornato.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })} ·{' '}
            {caricamento ? (
              'controllo in corso…'
            ) : (
              <>
                prossimo controllo tra{' '}
                <span className="conto">
                  {mmss(aggiornato.getTime() + OGNI_MINUTI * 60_000 - adesso)}
                </span>
              </>
            )}
          </>
        ) : (
          'Carico gli ordini…'
        )}
      </p>

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}

      {ordini && ordini.length > 0 && (
        <ProssimaAzione
          o={prossimo}
          restanti={coda.length}
          tastiera={attiva}
          onFatto={segnaFatto}
          onSalta={salta}
        />
      )}

      {inAttesa.length > 0 && (
        <div className="attesa">
          <h3>In attesa dei 5 minuti</h3>
          <ul>
            {inAttesa.map((o) => (
              <li key={o.id}>
                <span className="nome">{o.nome}</span>
                <span className="conto">
                  modificabile tra {mmss(attesaRimasta(o.ultimaModifica, adesso))}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {ordini && (
        <div className="riepilogo">
          <div className={`riquadro ${superati.length ? 'allarme' : ''}`}>
            <div className="etichetta">Superati</div>
            <div className="valore">{superati.length}</div>
          </div>
          <div className="riquadro">
            <div className="etichetta">In vendita</div>
            <div className="valore isk-piccolo">{formattaIsk(inVendita)}</div>
          </div>
          <div className="riquadro">
            <div className="etichetta">In acquisto</div>
            <div className="valore isk-piccolo">{formattaIsk(inAcquisto)}</div>
          </div>
        </div>
      )}

      {ordini?.length === 0 && <p className="tenue">Non hai ordini attivi.</p>}

      <ul className="elenco">
        {ordini?.map((o) => (
          <Ordine key={o.id} o={o} attesa={attesaRimasta(o.ultimaModifica, adesso)} onFatto={segnaFatto} />
        ))}
      </ul>
    </section>
  )
}

function ProssimaAzione({
  o,
  restanti,
  tastiera,
  onFatto,
  onSalta,
}: {
  o: OrdineAnalizzato | null
  restanti: number
  tastiera: boolean
  onFatto: (o: OrdineAnalizzato) => void
  onSalta: (o: OrdineAnalizzato) => void
}) {
  const [messaggio, setMessaggio] = useState<string | null>(null)

  useEffect(() => setMessaggio(null), [o?.id])

  const apriECopia = useCallback(async () => {
    if (!o || o.prezzoConsigliato === null) return
    const copiato = await copiaPrezzo(o.prezzoConsigliato)
    let aperto = true
    try {
      await apriNelGioco(o.typeId)
    } catch {
      aperto = false
    }
    setMessaggio(
      [
        copiato ? 'Prezzo copiato' : 'Non riesco a copiare il prezzo',
        aperto ? 'finestra aperta nel gioco' : 'non riesco ad aprire la finestra (gioco acceso?)',
      ].join(' · ') + '. Nel gioco: Modifica ordine → Ctrl+V → Invio, poi «Fatto».',
    )
  }, [o])

  // Scorciatoie da tastiera: A = apri e copia, F = fatto, S = salta.
  useEffect(() => {
    if (!o || !tastiera) return
    const tasto = (e: KeyboardEvent) => {
      const dove = (e.target as HTMLElement).tagName
      if (dove === 'INPUT' || dove === 'SELECT' || dove === 'TEXTAREA') return
      if (e.ctrlKey || e.altKey || e.metaKey) return
      const k = e.key.toLowerCase()
      if (k === 'a') apriECopia()
      else if (k === 'f') onFatto(o)
      else if (k === 's') onSalta(o)
    }
    window.addEventListener('keydown', tasto)
    return () => window.removeEventListener('keydown', tasto)
  }, [o, tastiera, apriECopia, onFatto, onSalta])

  if (!o || o.prezzoConsigliato === null) {
    return (
      <div className="prossima tutto-ok" role="status">
        <div className="prossima-titolo">✓ Niente da fare</div>
        <p className="tenue">Nessun ordine superato da sistemare in questo momento.</p>
      </div>
    )
  }

  return (
    <div className="prossima" aria-live="polite">
      <div className="prossima-titolo">
        Prossima azione <span className="tenue piccolo">· {restanti} in coda</span>
      </div>
      <div className="prossima-corpo">
        <img src={iconaOggetto(o.typeId)} alt="" width={56} height={56} />
        <div>
          <span className={`tipo ${o.acquisto ? 'acquisto' : 'vendita'}`}>
            {o.acquisto ? 'Acquisto' : 'Vendita'} superato
          </span>
          <div className="nome grande">{o.nome}</div>
          <div className="tenue piccolo">{o.luogo}</div>
          <div className="cambio-prezzo">
            <span className="vecchio">{formattaIsk(o.prezzo)}</span>
            <span aria-hidden="true">→</span>
            <span className="nuovo">{formattaIsk(o.prezzoConsigliato)}</span>
          </div>
          {o.prezzoConcorrente !== null && (
            <div className="tenue piccolo">concorrente a {formattaIsk(o.prezzoConcorrente)}</div>
          )}
        </div>
      </div>
      <div className="azioni">
        <button className="primario grande" onClick={apriECopia}>
          Apri nel gioco e copia prezzo <kbd>A</kbd>
        </button>
        <button className="ok" onClick={() => onFatto(o)}>
          Fatto, prossimo <kbd>F</kbd>
        </button>
        <button onClick={() => onSalta(o)}>
          Salta <kbd>S</kbd>
        </button>
      </div>
      {messaggio && (
        <div className="messaggio" role="status">
          {messaggio}
        </div>
      )}
    </div>
  )
}

function Ordine({
  o,
  attesa,
  onFatto,
}: {
  o: OrdineAnalizzato
  attesa: number
  onFatto: (o: OrdineAnalizzato) => void
}) {
  const [messaggio, setMessaggio] = useState<string | null>(null)

  const avvisa = (testo: string) => {
    setMessaggio(testo)
    setTimeout(() => setMessaggio(null), 3000)
  }

  const copia = async () => {
    if (o.prezzoConsigliato === null) return
    avvisa(
      (await copiaPrezzo(o.prezzoConsigliato))
        ? 'Prezzo copiato: incollalo nel gioco con Ctrl+V'
        : 'Non riesco a copiare: scrivi il prezzo a mano',
    )
  }

  const apri = async () => {
    try {
      await apriNelGioco(o.typeId)
      avvisa('Finestra aperta nel gioco')
    } catch {
      avvisa('Non riesco ad aprirla: il gioco è acceso con questo personaggio?')
    }
  }

  const giorniRimasti = Math.ceil((o.scadenza.getTime() - Date.now()) / 86_400_000)

  return (
    <li className={`ordine stato-${o.stato}`}>
      <img src={iconaOggetto(o.typeId)} alt="" width={48} height={48} />
      <div className="ordine-corpo">
        <div className="ordine-riga">
          <span className={`tipo ${o.acquisto ? 'acquisto' : 'vendita'}`}>
            {o.acquisto ? 'Acquisto' : 'Vendita'}
          </span>
          <strong className="nome">{o.nome}</strong>
        </div>
        <div className="tenue piccolo">{o.luogo}</div>
        <div className="ordine-riga dati">
          <span>
            Il tuo prezzo: <b>{formattaIsk(o.prezzo)}</b>
          </span>
          <span>
            {formattaNumero(o.rimanenti)} / {formattaNumero(o.totali)} pz
          </span>
          <span className={giorniRimasti <= 3 ? 'scade' : ''}>
            {giorniRimasti > 0 ? `scade tra ${giorniRimasti} gg` : 'scaduto'}
          </span>
        </div>

        <div className="ordine-riga">
          <span className={`stato stato-${o.stato}`}>{etichette[o.stato]}</span>
          {o.stato === 'superato' && o.prezzoConcorrente !== null && (
            <span className="piccolo">
              concorrente a <b>{formattaIsk(o.prezzoConcorrente)}</b>
            </span>
          )}
          {attesa > 0 && <span className="conto piccolo">modificabile tra {mmss(attesa)}</span>}
        </div>

        <div className="azioni">
          {o.prezzoConsigliato !== null && (
            <>
              <button className="primario" onClick={copia}>
                Copia {formattaIsk(o.prezzoConsigliato)}
              </button>
              <button className="ok" onClick={() => onFatto(o)} disabled={attesa > 0}>
                Fatto
              </button>
            </>
          )}
          <button onClick={apri}>Apri nel gioco</button>
        </div>
        {messaggio && (
          <div className="messaggio" role="status">
            {messaggio}
          </div>
        )}
      </div>
    </li>
  )
}
