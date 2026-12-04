import { useEffect, useState } from 'react'
import { HUB, RICERCA } from './config'
import { formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { apriNelGioco } from './lib/mercato'
import { cercaOccasioni, type Occasione } from './lib/occasioni'
import { testoPerIlGioco } from './lib/prezzi'
import { tasseDelPersonaggio, type Tasse } from './lib/tasse'

const percentuale = (n: number) =>
  new Intl.NumberFormat('it-IT', { style: 'percent', maximumFractionDigits: 1 }).format(n)

const milioni = (n: number) =>
  new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 }).format(n / 1_000_000) + ' M'

export default function Occasioni({
  characterId,
  saldo,
}: {
  characterId: number
  saldo: number | null
}) {
  const [hubIndice, setHubIndice] = useState(0)
  const [budgetMilioni, setBudgetMilioni] = useState<string>('')
  const [tasse, setTasse] = useState<Tasse | null>(null)
  const [occasioni, setOccasioni] = useState<Occasione[] | null>(null)
  const [avanzamento, setAvanzamento] = useState<string | null>(null)
  const [errore, setErrore] = useState<string | null>(null)

  useEffect(() => {
    tasseDelPersonaggio(characterId)
      .then(setTasse)
      .catch((e: Error) => setErrore(e.message))
  }, [characterId])

  // Budget iniziale: un quarto del portafoglio, per non mettere tutto su un oggetto.
  useEffect(() => {
    if (saldo !== null && budgetMilioni === '')
      setBudgetMilioni(String(Math.max(1, Math.floor(saldo / 4 / 1_000_000))))
  }, [saldo, budgetMilioni])

  const budget = Number(budgetMilioni.replace(',', '.')) * 1_000_000

  const cerca = async () => {
    if (!tasse) return
    if (!(budget > 0)) {
      setErrore('Inserisci un budget per oggetto maggiore di zero.')
      document.getElementById('budget')?.focus()
      return
    }
    setErrore(null)
    setOccasioni(null)
    try {
      const r = await cercaOccasioni(HUB[hubIndice], budget, tasse, setAvanzamento)
      setOccasioni(r)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setAvanzamento(null)
    }
  }

  return (
    <section className="occasioni">
      <h2>Cerca occasioni</h2>
      <p className="tenue">
        Station trading: compri con un ordine di acquisto e rivendi con un ordine di vendita nella
        stessa stazione. Ti mostro i {RICERCA.quanti} oggetti con il profitto giornaliero stimato più
        alto.
      </p>

      <div className="filtri">
        <label>
          <span className="etichetta">Stazione</span>
          <select value={hubIndice} onChange={(e) => setHubIndice(Number(e.target.value))}>
            {HUB.map((h, i) => (
              <option key={h.stazione} value={i}>
                {h.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="etichetta">Budget per oggetto (milioni ISK)</span>
          <input
            id="budget"
            name="budget"
            inputMode="decimal"
            value={budgetMilioni}
            onChange={(e) => setBudgetMilioni(e.target.value)}
            aria-invalid={errore?.includes('budget') || undefined}
          />
        </label>
        <button className="primario" onClick={cerca} disabled={!tasse || avanzamento !== null}>
          {avanzamento ? 'Cerco…' : 'Trova le migliori 10'}
        </button>
      </div>

      {tasse && (
        <p className="tenue piccolo">
          Le tue tasse: vendita {percentuale(tasse.vendita)} (Accounting {tasse.accounting}),
          broker {percentuale(tasse.broker)} (Broker Relations {tasse.brokerRelations}). Le
          standing, che abbassano il broker, non sono ancora considerate: la stima è prudente.
        </p>
      )}

      {avanzamento && (
        <div className="avanzamento" role="status">
          <span className="rotella" aria-hidden="true" /> {avanzamento}
        </div>
      )}

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}

      {occasioni?.length === 0 && (
        <p className="tenue">Nessuna occasione con questi filtri. Prova ad alzare il budget.</p>
      )}

      <ol className="elenco">
        {occasioni?.map((o, i) => <Scheda key={o.typeId} o={o} posizione={i + 1} />)}
      </ol>

      {occasioni && occasioni.length > 0 && (
        <p className="tenue piccolo">
          Stime basate sui prezzi attuali e sulle vendite medie degli ultimi 30 giorni; il «pezzi al
          giorno» presume che tu riesca a prenderti il {percentuale(RICERCA.quotaMercato)} del
          volume. Non è una garanzia di guadagno: controlla sempre il mercato nel gioco prima di
          comprare.
        </p>
      )}
    </section>
  )
}

function Scheda({ o, posizione }: { o: Occasione; posizione: number }) {
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const avvisa = (t: string) => {
    setMessaggio(t)
    setTimeout(() => setMessaggio(null), 3000)
  }
  const copia = async (prezzo: number, cosa: string) => {
    try {
      await navigator.clipboard.writeText(testoPerIlGioco(prezzo))
      avvisa(`Prezzo di ${cosa} copiato: incollalo nel gioco con Ctrl+V`)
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
  const migliore = posizione === 1

  return (
    <li className={`occasione ${migliore ? 'la-migliore' : ''}`}>
      <div className="posizione" aria-hidden="true">
        {posizione}
      </div>
      <img src={iconaOggetto(o.typeId)} alt="" width={48} height={48} />
      <div className="ordine-corpo">
        {migliore && <div className="bollino">★ Migliore occasione</div>}
        <strong className="nome">{o.nome}</strong>
        <div className="profitto">
          {formattaIsk(o.profittoGiornaliero)} <span className="tenue piccolo">al giorno (stima)</span>
        </div>
        <div className="ordine-riga dati">
          <span>
            Compra a <b>{formattaIsk(o.prezzoAcquisto)}</b>
          </span>
          <span>
            Vendi a <b>{formattaIsk(o.prezzoVendita)}</b>
          </span>
        </div>
        <div className="ordine-riga dati tenue">
          <span>Margine netto {percentuale(o.margine)}</span>
          <span>Venduti {formattaNumero(Math.round(o.volumeGiornaliero))}/giorno</span>
          <span>Tu: {formattaNumero(o.pezziAlGiorno)} pz/giorno</span>
          <span>Investi {milioni(o.investimento)}</span>
          <span>
            Concorrenti {o.concorrentiAcquisto} in acquisto, {o.concorrentiVendita} in vendita
          </span>
        </div>
        <div className="azioni">
          <button onClick={apri}>Apri nel gioco</button>
          <button className="primario" onClick={() => copia(o.prezzoAcquisto, 'acquisto')}>
            Copia prezzo acquisto
          </button>
          <button onClick={() => copia(o.prezzoVendita, 'vendita')}>Copia prezzo vendita</button>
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
