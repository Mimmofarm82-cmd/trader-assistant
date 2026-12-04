import { useCallback, useEffect, useState } from 'react'
import { formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { apriNelGioco, caricaOrdini, type OrdineAnalizzato, type StatoOrdine } from './lib/mercato'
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

export default function Ordini({ characterId }: { characterId: number }) {
  const [ordini, setOrdini] = useState<OrdineAnalizzato[] | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [aggiornato, setAggiornato] = useState<Date | null>(null)
  const [caricamento, setCaricamento] = useState(false)

  const aggiorna = useCallback(async () => {
    setCaricamento(true)
    try {
      setOrdini(await caricaOrdini(characterId))
      setAggiornato(new Date())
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

  const superati = ordini?.filter((o) => o.stato === 'superato').length ?? 0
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
        {aggiornato
          ? `Aggiornato alle ${aggiornato.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}, nuovo controllo ogni ${OGNI_MINUTI} minuti.`
          : 'Carico gli ordini…'}
      </p>

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}

      {ordini && (
        <div className="riepilogo">
          <div className={`riquadro ${superati ? 'allarme' : ''}`}>
            <div className="etichetta">Superati</div>
            <div className="valore">{superati}</div>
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
        {ordini?.map((o) => <Ordine key={o.id} o={o} />)}
      </ul>
    </section>
  )
}

function Ordine({ o }: { o: OrdineAnalizzato }) {
  const [messaggio, setMessaggio] = useState<string | null>(null)

  const avvisa = (testo: string) => {
    setMessaggio(testo)
    setTimeout(() => setMessaggio(null), 3000)
  }

  const copia = async () => {
    if (o.prezzoConsigliato === null) return
    try {
      await navigator.clipboard.writeText(testoPerIlGioco(o.prezzoConsigliato))
      avvisa('Prezzo copiato: incollalo nel gioco con Ctrl+V')
    } catch {
      avvisa('Non riesco a copiare: scrivi il prezzo a mano')
    }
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
        </div>

        <div className="azioni">
          {o.prezzoConsigliato !== null && (
            <button className="primario" onClick={copia}>
              Copia {formattaIsk(o.prezzoConsigliato)}
            </button>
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
