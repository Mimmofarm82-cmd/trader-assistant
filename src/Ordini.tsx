import { segnaLettura } from './lib/revisione'
import { useCallback, useEffect, useRef, useState } from 'react'
import { notifica, suonaAcquisto, suonaAvviso, suonaVendita } from './lib/avvisi'
import { cambiaImpostazioni, leggiImpostazioni, useImpostazioni, type Impostazioni } from './lib/impostazioni'
import { pubblicaOrdini, riassunto, segnaControllo } from './lib/mieiOrdini'
import { formattaIsk, formattaNumero, iconaOggetto, orariEsi } from './lib/esi'
import { locale, t, tx } from './lib/lingua'
import { apriNelGioco, testoFinestraInviata, caricaOrdini, type OrdineAnalizzato, type StatoOrdine } from './lib/mercato'
import { attesaRimasta, leggiModifiche, registraModifica } from './lib/modifiche'
import { pubblica } from './lib/daFare'
import { controllaAcquisti, segnaRivenduto, useAcquisti } from './lib/rivendere'
import { aggiungiPopup, controllaVendite, popupVerifica, testoPopup, titoloPopup, type PopupOrdine } from './lib/popupOrdini'
import { mmss, useAdesso } from './lib/orologio'
import { testoPerIlGioco } from './lib/prezzi'
import { aggiornaMovimenti, consiglioFermo, eFermo, testoFermo } from './lib/ordiniFermi'
import { testoTempo } from './lib/velocita'
import ModificaOAspetta from './ModificaOAspetta'
import { aggiornaOsservazioni } from './lib/osservazioni'
import { tasseDelPersonaggio } from './lib/tasse'
import { HUB } from './config'

// CCP aggiorna i tuoi ordini circa ogni 20 minuti e il mercato ogni 5:
// controllare più spesso non darebbe dati più freschi.
const OGNI_MINUTI = 5

const etichette: Record<StatoOrdine, string> = {
  superato: t('Superato'),
  migliore: t('Sei il migliore'),
  solo: t('Nessun concorrente'),
  sconosciuto: t('Non verificabile'),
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
  const filtro = useImpostazioni().filtroOrdini
  const [errore, setErrore] = useState<string | null>(null)
  const [aggiornato, setAggiornato] = useState<Date | null>(null)
  const [caricamento, setCaricamento] = useState(false)
  const [saltati, setSaltati] = useState<Set<number>>(new Set())
  const [fermiDa, setFermiDa] = useState<Map<number, number>>(new Map())
  const adesso = useAdesso()

  const giaSegnalati = useRef<Set<number> | null>(null)
  const { daRivendere } = useAcquisti() // si aggiorna da solo a ogni controllo

  const ultimoControllo = useRef(0)
  const aggiorna = useCallback(async () => {
    ultimoControllo.current = Date.now()
    setCaricamento(true)
    segnaControllo(true)
    try {
      const nuovi = await caricaOrdini(characterId, leggiModifiche())
      segnaLettura('ordini')
      // Imparare dai riempimenti: un'osservazione per ordine, anche per quelli aperti o annullati
      aggiornaOsservazioni(characterId, nuovi).catch(() => undefined)
      // Avviso solo per i sorpassi nuovi (non al primo caricamento).
      const superatiOra = new Set(nuovi.filter((o) => o.stato === 'superato').map((o) => o.id))
      if (giaSegnalati.current) {
        const appena = nuovi.filter((o) => superatiOra.has(o.id) && !giaSegnalati.current!.has(o.id))
        if (appena.length) {
          const imp = leggiImpostazioni()
          if (imp.avvisoSonoro) suonaAvviso()
          if (imp.notifiche)
            notifica(
              appena.length === 1 ? t('Superato su 1 ordine') : t('Superato su {n} ordini', { n: appena.length }),
              appena.map((o) => o.nome).join(', '),
              undefined,
              '#/ordini/ordini',
            )
        }
      }
      giaSegnalati.current = superatiOra
      // Ordini fermi da ore: avviso una volta sola per ognuno
      const movimenti = aggiornaMovimenti(nuovi)
      setFermiDa(movimenti.fermiDa)
      if (movimenti.appenaFermi.length) {
        const imp = leggiImpostazioni()
        if (imp.avvisoSonoro) suonaAvviso()
        if (imp.notifiche)
          notifica(
            movimenti.appenaFermi.length === 1
              ? t('1 ordine fermo')
              : t('{n} ordini fermi', { n: movimenti.appenaFermi.length }),
            movimenti.appenaFermi.map((o) => o.nome).join(', '),
            undefined,
            '#/ordini/ordini',
          )
      }
      // Acquisti riempiti (li preparo per la vendita) e vendite avvenute: popup che restano finché non premi «OK»
      Promise.all([
        controllaAcquisti(characterId, nuovi).catch(() => null),
        // Le tasse del personaggio servono al profitto della vendita; se non arrivano, il profitto resta «non lo so»
        tasseDelPersonaggio(characterId, (HUB[leggiImpostazioni().hubIndice] ?? HUB[0]).stazione)
          .catch(() => null)
          .then((tasse) => controllaVendite(characterId, nuovi, tasse))
          .catch(() => [] as PopupOrdine[]),
      ])
        .then(([acquisti, vendite]) => {
          const comprati: PopupOrdine[] = (acquisti?.riempiti ?? []).map((r) => ({
            id: `a:${r.ordineId}:${r.rimanenti ?? r.quando}`,
            quando: r.quando,
            tipo: 'acquisto',
            typeId: r.typeId,
            nome: r.nome,
            pezzi: r.pezzi,
            prezzo: r.prezzo,
            luogo: r.luogo,
            completo: r.completo,
          }))
          const daVerificare = (acquisti?.daVerificare ?? []).map((d) => popupVerifica(d.ordineId, d, true, Date.now()))
          const arrivati = aggiungiPopup([...comprati, ...vendite, ...daVerificare])
          if (!arrivati.length) return
          const imp = leggiImpostazioni()
          // Un suono per tipo, anche se arrivano più ordini insieme; la vendita prima, l'acquisto dopo
          const suonaV = arrivati.some((p) => p.tipo === 'vendita') && imp.suonoVendite
          const suonaA = arrivati.some((p) => p.tipo === 'acquisto') && imp.suonoAcquisti
          if (suonaV) suonaVendita()
          if (suonaA) setTimeout(suonaAcquisto, suonaV ? 700 : 0)
          if (imp.notifiche) arrivati.forEach((p) => notifica(titoloPopup(p), testoPopup(p), { tag: p.id }, p.tipo === 'acquisto' ? '#/ordini/rivendere' : '#/ordini/ordini'))
        })
        .catch(() => {}) // è un aiuto in più: se non riesce restano gli ordini
      setOrdini(nuovi)
      setAggiornato(new Date())
      setSaltati(new Set())
      setErrore(null)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCaricamento(false)
      segnaControllo(false)
    }
  }, [characterId])

  // Gli ordini vanno anche alla barra in basso e alla pagina Inizio (pure dopo un «Fatto»)
  useEffect(() => {
    if (ordini && aggiornato) pubblicaOrdini(ordini, aggiornato)
  }, [ordini, aggiornato])

  // Controllo ogni 5 minuti; se il browser ha rallentato la pagina in secondo piano,
  // appena torni a guardarla ricontrolla subito.
  useEffect(() => {
    const seScaduto = () => {
      if (Date.now() - ultimoControllo.current >= OGNI_MINUTI * 60_000) aggiorna()
    }
    aggiorna()
    const timer = setInterval(seScaduto, 15_000)
    const visibile = () => document.visibilityState === 'visible' && seScaduto()
    document.addEventListener('visibilitychange', visibile)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visibile)
    }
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

  // «Cosa fare adesso»: ordini superati da sistemare e acquisti da rimettere in vendita
  useEffect(() => {
    pubblica(
      'ordini',
      coda.map((o) => ({
        id: `ordine-${o.id}`,
        fonte: 'ordini',
        priorita: 1,
        icona: o.acquisto ? '📥' : '📤',
        titolo: o.acquisto
          ? t('Acquisto superato: {nome}', { nome: o.nome })
          : t('Vendita superata: {nome}', { nome: o.nome }),
        dettaglio: t('Nuovo prezzo {prezzo} ISK (concorrente a {concorrente}). Nel gioco: Modifica ordine → Ctrl+V → Invio.', {
          prezzo: formattaIsk(o.prezzoConsigliato ?? o.prezzo).replace(' ISK', ''),
          concorrente: formattaIsk(o.prezzoConcorrente ?? 0),
        }),
        valore: o.prezzo * o.rimanenti,
        apri: o.prezzoConsigliato !== null ? { typeId: o.typeId, prezzo: o.prezzoConsigliato } : undefined,
        fatto: () => segnaFatto(o),
      })),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coda.map((o) => `${o.id}:${o.prezzoConsigliato}`).join(',')])

  // «Cosa fare adesso»: ordini fermi da ore (quelli superati ci sono già sopra)
  useEffect(() => {
    pubblica(
      'fermi',
      (ordini ?? [])
        .filter((o) => eFermo(fermiDa.get(o.id)) && o.stato !== 'superato')
        .map((o) => ({
          id: `fermo-${o.id}`,
          fonte: 'fermi' as const,
          priorita: 2 as const,
          icona: '⏸',
          titolo: o.acquisto
            ? t('Acquisto fermo {tempo}: {nome}', { tempo: testoFermo(fermiDa.get(o.id)!), nome: o.nome })
            : t('Vendita ferma {tempo}: {nome}', { tempo: testoFermo(fermiDa.get(o.id)!), nome: o.nome }),
          dettaglio: consiglioFermo(o),
          valore: o.prezzo * o.rimanenti,
          vai: { etichetta: t('Vedi l’ordine'), dove: { gruppo: 'ordini', schedaOrdini: 'ordini' } },
        })),
    )
  }, [ordini, fermiDa])

  useEffect(() => {
    pubblica(
      'rivendere',
      daRivendere.map((x) => ({
        id: `rivendere-${x.id}`,
        fonte: 'rivendere',
        priorita: 1,
        icona: '📦',
        titolo: t('Da rivendere: {n} × {nome}', { n: formattaNumero(x.pezzi), nome: x.nome }),
        dettaglio:
          x.prezzoVendita === null
            ? t('Comprati a {acquisto} ISK a {luogo}. Lì non vende nessuno: scegli tu il prezzo.', {
                acquisto: formattaIsk(x.prezzoAcquisto).replace(' ISK', ''),
                luogo: x.luogo,
              })
            : t('Comprati a {acquisto} ISK a {luogo}. Metti un ordine di vendita a {prezzo} ISK, appena sotto il più economico.', {
                acquisto: formattaIsk(x.prezzoAcquisto).replace(' ISK', ''),
                luogo: x.luogo,
                prezzo: formattaIsk(x.prezzoVendita).replace(' ISK', ''),
              }),
        valore: (x.prezzoVendita ?? x.prezzoAcquisto) * x.pezzi,
        apri: x.prezzoVendita !== null ? { typeId: x.typeId, prezzo: x.prezzoVendita, quantita: x.pezzi } : undefined,
        fatto: () => segnaRivenduto(x.id),
      })),
    )
  }, [daRivendere])

  // aggiornato cambia a ogni controllo: rileggo l'ora dei dati di CCP
  const orariCcp = aggiornato ? orariEsi(`/characters/${characterId}/orders`) : null

  const inVendita = ordini?.filter((o) => !o.acquisto).reduce((s, o) => s + o.prezzo * o.rimanenti, 0) ?? 0
  const inAcquisto = ordini?.filter((o) => o.acquisto).reduce((s, o) => s + o.prezzo * o.rimanenti, 0) ?? 0

  return (
    <section className="ordini">
      <div className="ordini-testata">
        <h2>{t('I tuoi ordini')}</h2>
        <button onClick={aggiorna} disabled={caricamento}>
          {caricamento ? t('Aggiorno…') : t('Aggiorna')}
        </button>
      </div>
      <p className="tenue">
        {aggiornato ? (
          <>
            {t('Aggiornato alle {ora}', {
              ora: aggiornato.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
            })}{' '}
            ·{' '}
            {caricamento ? (
              t('controllo in corso…')
            ) : (
              <>
                {t('prossimo controllo tra')}{' '}
                <span className="conto">
                  {mmss(aggiornato.getTime() + OGNI_MINUTI * 60_000 - adesso)}
                </span>
              </>
            )}
          </>
        ) : (
          t('Carico gli ordini…')
        )}
      </p>

      {orariCcp && (
        <p className="tenue piccolo">
          {t(
            'CCP aggiorna l’elenco dei tuoi ordini ogni 20 minuti: questo è delle {dati}. Un ordine messo o chiuso dopo compare verso le {prossimi}; prezzi e concorrenti invece si aggiornano ogni 5 minuti.',
            {
              dati: orariCcp.dati.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
              prossimi: orariCcp.prossimi.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
            },
          )}
        </p>
      )}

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
          <h3>{t('In attesa dei 5 minuti')}</h3>
          <ul>
            {inAttesa.map((o) => (
              <li key={o.id}>
                <span className="nome">{o.nome}</span>
                <span className="conto">
                  {t('modificabile tra {tempo}', { tempo: mmss(attesaRimasta(o.ultimaModifica, adesso)) })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {ordini && (
        <div className="riepilogo">
          <div className={`riquadro ${superati.length ? 'allarme' : ''}`}>
            <div className="etichetta">{t('Superati')}</div>
            <div className="valore">{superati.length}</div>
          </div>
          <div className="riquadro">
            <div className="etichetta">{t('In vendita')}</div>
            <div className="valore isk-piccolo">{formattaIsk(inVendita)}</div>
          </div>
          <div className="riquadro">
            <div className="etichetta">{t('In acquisto')}</div>
            <div className="valore isk-piccolo">{formattaIsk(inAcquisto)}</div>
          </div>
        </div>
      )}

      {ordini?.length === 0 && <p className="tenue">{t('Non hai ordini attivi.')}</p>}

      {ordini && ordini.length > 0 && (
        <>
          <div className="segmenti filtro-ordini" role="radiogroup" aria-label={t('Quali ordini mostrare')}>
            {FILTRI.map((f) => (
              <button
                key={f.id}
                role="radio"
                aria-checked={filtro === f.id}
                className={filtro === f.id ? 'attiva' : ''}
                onClick={() => cambiaImpostazioni({ filtroOrdini: f.id })}
              >
                {f.etichetta()} ({f.id === 'tutti' ? ordini.length : ordini.filter((o) => o.acquisto === (f.id === 'acquisto')).length})
              </button>
            ))}
          </div>
          {filtro !== 'vendita' && (
            <Lato acquisto characterId={characterId} ordini={ordini} adesso={adesso} fermiDa={fermiDa} onFatto={segnaFatto} />
          )}
          {filtro !== 'acquisto' && (
            <Lato acquisto={false} characterId={characterId} ordini={ordini} adesso={adesso} fermiDa={fermiDa} onFatto={segnaFatto} />
          )}
        </>
      )}
    </section>
  )
}

const FILTRI: { id: Impostazioni['filtroOrdini']; etichetta: () => string }[] = [
  { id: 'tutti', etichetta: () => t('Tutti') },
  { id: 'acquisto', etichetta: () => '📥 ' + t('Acquisto') },
  { id: 'vendita', etichetta: () => '📤 ' + t('Vendita') },
]

/** Una sezione: tutti i tuoi ordini di acquisto, oppure tutti quelli di vendita. */
function Lato({
  acquisto,
  characterId,
  ordini,
  adesso,
  fermiDa,
  onFatto,
}: {
  acquisto: boolean
  characterId: number
  ordini: OrdineAnalizzato[]
  adesso: number
  fermiDa: Map<number, number>
  onFatto: (o: OrdineAnalizzato) => void
}) {
  const lato = ordini.filter((o) => o.acquisto === acquisto)
  const r = riassunto(ordini, acquisto)
  return (
    <section className={`lato-ordini ${acquisto ? 'lato-acquisto' : 'lato-vendita'}`} aria-labelledby={`lato-${acquisto ? 'a' : 'v'}`}>
      <h3 id={`lato-${acquisto ? 'a' : 'v'}`}>
        <span aria-hidden="true">{acquisto ? '📥' : '📤'}</span> {acquisto ? t('Ordini di acquisto') : t('Ordini di vendita')}{' '}
        <span className="badge-lato">{lato.length}</span>
      </h3>
      {lato.length === 0 ? (
        <p className="tenue">{acquisto ? t('Nessun ordine di acquisto aperto.') : t('Nessun ordine di vendita aperto.')}</p>
      ) : (
        <>
          <p className="lato-dati">
            <span>
              {acquisto
                ? tx('ISK impegnati: {isk}', { isk: <b>{formattaIsk(r.isk)}</b> })
                : tx('Valore in vendita: {isk}', { isk: <b>{formattaIsk(r.isk)}</b> })}
            </span>
            <span className={r.superati ? 'negativo' : 'positivo'}>
              {r.superati
                ? r.superati === 1
                  ? '⚠ ' + t('1 superato')
                  : '⚠ ' + t('{n} superati', { n: r.superati })
                : '✔ ' + t('nessuno superato')}
            </span>
          </p>
          <ul className="elenco">
            {lato.map((o) => (
              <Ordine
                key={o.id}
                o={o}
                characterId={characterId}
                attesa={attesaRimasta(o.ultimaModifica, adesso)}
                fermo={fermiDa.get(o.id)}
                onFatto={onFatto}
              />
            ))}
          </ul>
        </>
      )}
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
    let finestra = testoFinestraInviata()
    try {
      await apriNelGioco(o.typeId)
    } catch (e) {
      finestra = (e as Error).message
    }
    setMessaggio(
      [copiato ? t('Prezzo copiato') : t('Non riesco a copiare il prezzo'), finestra].join(' · ') +
        '. ' +
        t('Nel gioco: Modifica ordine → Ctrl+V → Invio, poi «Fatto».'),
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
        <div className="prossima-titolo">✓ {t('Niente da fare')}</div>
        <p className="tenue">{t('Nessun ordine superato da sistemare in questo momento.')}</p>
      </div>
    )
  }

  return (
    <div className="prossima" aria-live="polite">
      <div className="prossima-titolo">
        {t('Prossima azione')} <span className="tenue piccolo">· {t('{n} in coda', { n: restanti })}</span>
      </div>
      <div className="prossima-corpo">
        <img src={iconaOggetto(o.typeId)} alt="" width={56} height={56} />
        <div>
          <span className={`tipo ${o.acquisto ? 'acquisto' : 'vendita'}`}>
            {o.acquisto ? t('Acquisto superato') : t('Vendita superata')}
          </span>
          <div className="nome grande">{o.nome}</div>
          <div className="tenue piccolo">{o.luogo}</div>
          <div className="cambio-prezzo">
            <span className="vecchio">{formattaIsk(o.prezzo)}</span>
            <span aria-hidden="true">→</span>
            <span className="nuovo">{formattaIsk(o.prezzoConsigliato)}</span>
          </div>
          {o.prezzoConcorrente !== null && (
            <div className="tenue piccolo">
              {t('concorrente a {prezzo}', { prezzo: formattaIsk(o.prezzoConcorrente) })}
              {o.davanti > 0 && <> · {t('{pezzi} pezzi davanti a te', { pezzi: formattaNumero(o.davanti) })}</>}
            </div>
          )}
        </div>
      </div>
      <div className="azioni">
        <button className="primario grande" onClick={apriECopia}>
          {t('Apri nel gioco e copia prezzo')} <kbd>A</kbd>
        </button>
        <button className="ok" onClick={() => onFatto(o)}>
          {t('Fatto, prossimo')} <kbd>F</kbd>
        </button>
        <button onClick={() => onSalta(o)}>
          {t('Salta')} <kbd>S</kbd>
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
  characterId,
  attesa,
  fermo,
  onFatto,
}: {
  o: OrdineAnalizzato
  characterId: number
  attesa: number
  fermo: number | undefined
  onFatto: (o: OrdineAnalizzato) => void
}) {
  const [messaggio, setMessaggio] = useState<string | null>(null)

  const avvisa = (testo: string) => {
    setMessaggio(testo)
    setTimeout(() => setMessaggio(null), 6000)
  }

  const copia = async () => {
    if (o.prezzoConsigliato === null) return
    avvisa(
      (await copiaPrezzo(o.prezzoConsigliato))
        ? t('Prezzo copiato: incollalo nel gioco con Ctrl+V')
        : t('Non riesco a copiare: scrivi il prezzo a mano'),
    )
  }

  const apri = async () => {
    try {
      await apriNelGioco(o.typeId)
      avvisa(testoFinestraInviata())
    } catch (e) {
      avvisa((e as Error).message)
    }
  }

  const giorniRimasti = Math.ceil((o.scadenza.getTime() - Date.now()) / 86_400_000)

  return (
    <li className={`ordine stato-${o.stato}`}>
      <img src={iconaOggetto(o.typeId)} alt="" width={48} height={48} />
      <div className="ordine-corpo">
        <div className="ordine-riga">
          <span className={`tipo ${o.acquisto ? 'acquisto' : 'vendita'}`}>
            {o.acquisto ? t('Acquisto') : t('Vendita')}
          </span>
          <strong className="nome">{o.nome}</strong>
        </div>
        <div className="tenue piccolo">{o.luogo}</div>
        <div className="ordine-riga dati">
          <span>{tx('Il tuo prezzo: {prezzo}', { prezzo: <b>{formattaIsk(o.prezzo)}</b> })}</span>
          <span className={giorniRimasti <= 3 ? 'scade' : ''}>
            {giorniRimasti > 0 ? t('scade tra {n} gg', { n: giorniRimasti }) : t('scaduto')}
          </span>
        </div>

        <Riempimento o={o} />

        {o.riempimentoGiorni !== null && o.rimanenti > 0 && (
          <div className="piccolo tempo-riempimento">
            ⏱{' '}
            {o.acquisto
              ? tx('Si riempie in {tempo}', { tempo: <b>{testoTempo(o.riempimentoGiorni)}</b> })
              : tx('Si vende tutto in {tempo}', { tempo: <b>{testoTempo(o.riempimentoGiorni)}</b> })}
            {o.venditeGiorno !== null && (
              <span className="tenue">
                {' '}
                · {t('nella regione se ne vendono {n} al giorno', { n: formattaNumero(Math.round(o.venditeGiorno)) })}
              </span>
            )}
            {o.davantiLontani > 0 && (
              <div className="tenue">
                {t('Conto anche {n} pezzi di compratori di altre stazioni: il loro raggio arriva fino a te e nel gioco comprano prima di te.', {
                  n: formattaNumero(o.davantiLontani),
                })}
              </div>
            )}
          </div>
        )}

        {eFermo(fermo) && (
          <div className="ordine-fermo" role="status">
            <b>
              ⏸ {t('Fermo {tempo}', { tempo: testoFermo(fermo!) })}
            </b>{' '}
            {consiglioFermo(o)}
          </div>
        )}

        {o.davanti > 0 && (
          <div className="piccolo negativo">
            ⚠{' '}
            {o.acquisto
              ? tx('Davanti a te: {pezzi} pezzi che vengono comprati prima dei tuoi', { pezzi: <b>{formattaNumero(o.davanti)}</b> })
              : tx('Davanti a te: {pezzi} pezzi che vengono venduti prima dei tuoi', { pezzi: <b>{formattaNumero(o.davanti)}</b> })}
          </div>
        )}

        <div className="ordine-riga">
          <span className={`stato stato-${o.stato}`}>{etichette[o.stato]}</span>
          {o.stato === 'superato' && o.prezzoConcorrente !== null && (
            <span className="piccolo">
              {tx('concorrente a {prezzo}', { prezzo: <b>{formattaIsk(o.prezzoConcorrente)}</b> })}
            </span>
          )}
          {attesa > 0 && (
            <span className="conto piccolo">{t('modificabile tra {tempo}', { tempo: mmss(attesa) })}</span>
          )}
        </div>

        {o.stato === 'superato' && o.prezzoConsigliato !== null && <ModificaOAspetta o={o} characterId={characterId} />}

        {o.prezzoSubito !== null && o.rimanenti > 0 && (o.acquisto ? o.prezzoSubito > o.prezzo : o.prezzoSubito < o.prezzo) && (
          <Subito o={o} />
        )}

        <div className="azioni">
          {o.prezzoConsigliato !== null && (
            <>
              <button className="primario" onClick={copia}>
                {t('Copia {prezzo}', { prezzo: formattaIsk(o.prezzoConsigliato) })}
              </button>
              <button className="ok" onClick={() => onFatto(o)} disabled={attesa > 0}>
                {t('Fatto')}
              </button>
            </>
          )}
          <button onClick={apri}>{t('Apri nel gioco')}</button>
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

/** Quanto costa (o quanto perdi) a fare subito invece di aspettare che l'ordine si riempia. */
function Subito({ o }: { o: OrdineAnalizzato }) {
  const p = o.prezzoSubito!
  const differenza = Math.abs(p - o.prezzo) * o.rimanenti
  return (
    <details className="subito">
      <summary className="piccolo">
        ⚡ {o.acquisto ? t('Comprare subito invece di aspettare?') : t('Vendere subito invece di aspettare?')}
      </summary>
      <p className="piccolo">
        {o.acquisto
          ? tx('Il venditore più economico in stazione chiede {prezzo}. Comprando subito i {n} pezzi che ti mancano spendi {diff} in più rispetto al tuo ordine, ma non aspetti. Poi annulla il tuo ordine nel gioco: ti tornano gli ISK rimasti.', {
              prezzo: <b>{formattaIsk(p)}</b>,
              n: formattaNumero(o.rimanenti),
              diff: <b className="negativo">{formattaIsk(differenza)}</b>,
            })
          : tx('Il compratore migliore in stazione paga {prezzo}. Vendendo subito i {n} pezzi che ti restano incassi {diff} in meno rispetto al tuo ordine (prima della tassa, che paghi in tutti e due i casi), ma non aspetti. Prima annulla il tuo ordine nel gioco per riavere la merce.', {
              prezzo: <b>{formattaIsk(p)}</b>,
              n: formattaNumero(o.rimanenti),
              diff: <b className="negativo">{formattaIsk(differenza)}</b>,
            })}
      </p>
    </details>
  )
}

/** Quanti pezzi sono già stati comprati o venduti, con una barra e il testo. */
function Riempimento({ o }: { o: OrdineAnalizzato }) {
  const fatti = o.totali - o.rimanenti
  const quota = o.totali > 0 ? fatti / o.totali : 0
  const pct = `${Math.round(quota * 100)}%`
  const testo = o.acquisto
    ? t('Comprati {fatti} su {totali} ({pct})', { fatti: formattaNumero(fatti), totali: formattaNumero(o.totali), pct })
    : t('Venduti {fatti} su {totali} ({pct})', { fatti: formattaNumero(fatti), totali: formattaNumero(o.totali), pct })
  return (
    <div className="riempimento">
      <div
        className={`barra-riempimento ${o.acquisto ? 'acquisto' : 'vendita'}`}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={o.totali}
        aria-valuenow={fatti}
        aria-valuetext={testo}
      >
        <div style={{ width: `${quota * 100}%` }} />
      </div>
      <span className="piccolo">{testo}</span>
    </div>
  )
}
