import { useEffect, useMemo, useState } from 'react'
import { HUB, OBIETTIVI, PROFILI, RICERCA, type NomeProfilo, type Obiettivo } from './config'
import { salvaPrevisione } from './lib/previsioni'
import { calcolaPunteggio, valorePerObiettivo, type Punteggio } from './lib/punteggio'
import Grafico from './Grafico'
import { formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { apriNelGioco } from './lib/mercato'
import { cercaOccasioni, type Occasione } from './lib/occasioni'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { leggiNascosti, salvaNascosti } from './lib/nascosti'
import { mmss, useAdesso } from './lib/orologio'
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
  const imp = useImpostazioni()
  const hubIndice = imp.hubIndice
  const setHubIndice = (i: number) => cambiaImpostazioni({ hubIndice: i })
  const [budgetMilioni, setBudgetMilioni] = useState<string>('')
  const [tasse, setTasse] = useState<Tasse | null>(null)
  const [occasioni, setOccasioni] = useState<Occasione[] | null>(null)
  const [avanzamento, setAvanzamento] = useState<string | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [nascosti, setNascosti] = useState<number[]>(() => leggiNascosti())

  const nascondi = (typeId: number) => {
    const nuovi = [...nascosti, typeId]
    setNascosti(nuovi)
    salvaNascosti(nuovi)
  }
  const mostraTutti = () => {
    setNascosti([])
    salvaNascosti([])
  }
  const [escludiRischiose, setEscludiRischiose] = useState(true)
  const nonNascoste = useMemo(
    () => occasioni?.filter((o) => !nascosti.includes(o.typeId)),
    [occasioni, nascosti],
  )
  const rischioseEscluse = escludiRischiose
    ? (nonNascoste?.filter((o) => o.rischio === 'alto').length ?? 0)
    : 0
  // Algoritmo di scelta: punteggio secondo lo stile, ordine secondo l'obiettivo.
  const valutate = useMemo(() => {
    const elenco = (nonNascoste ?? [])
      .filter((o) => !escludiRischiose || o.rischio !== 'alto')
      .map((o) => ({ o, p: calcolaPunteggio(o.misure, imp.profilo) }))
    // Per il rendimento ignoro gli oggetti che renderebbero troppo poco in assoluto.
    const massimo = Math.max(0, ...elenco.map((x) => x.p.atteso))
    return elenco
      .filter((x) => imp.obiettivo !== 'rendimento' || x.p.atteso >= massimo * RICERCA.minimoPerRendimento)
      .sort((a, b) => valorePerObiettivo(b.p, imp.obiettivo) - valorePerObiettivo(a.p, imp.obiettivo))
      .slice(0, RICERCA.quanti)
  }, [nonNascoste, escludiRischiose, imp.profilo, imp.obiettivo])
  const visibili = occasioni ? valutate : undefined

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

  const [ultimaRicerca, setUltimaRicerca] = useState<number | null>(null)
  const [automatico, setAutomatico] = useState(true)
  const adesso = useAdesso()
  const intervallo = RICERCA.aggiornaOgniMinuti * 60_000
  const mancano = ultimaRicerca === null ? null : ultimaRicerca + intervallo - adesso

  const cerca = async (daSolo = false) => {
    if (!tasse) return
    if (!(budget > 0)) {
      setErrore('Inserisci un budget per oggetto maggiore di zero.')
      document.getElementById('budget')?.focus()
      return
    }
    setErrore(null)
    // Nell'aggiornamento automatico la lista vecchia resta visibile finché arriva la nuova.
    if (!daSolo) setOccasioni(null)
    setAvanzamento('Avvio la ricerca…')
    try {
      // Sempre dati freschi: sia il clic sia l'aggiornamento automatico rifanno la ricerca.
      const r = await cercaOccasioni(HUB[hubIndice], budget, tasse, setAvanzamento, true)
      setOccasioni(r)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setAvanzamento(null)
      setUltimaRicerca(Date.now())
    }
  }

  // Allo zero del conto alla rovescia la ricerca riparte da sola.
  useEffect(() => {
    if (automatico && mancano !== null && mancano <= 0 && avanzamento === null) cerca(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [automatico, mancano, avanzamento])

  return (
    <section className="occasioni">
      <h2>Cerca occasioni</h2>
      <p className="tenue">
        Station trading: compri con un ordine di acquisto e rivendi con un ordine di vendita nella
        stessa stazione. Ti mostro i {RICERCA.quanti} oggetti con il <b>profitto atteso</b> più alto,
        cioè il guadagno stimato già corretto per tutti i rischi. Solo prodotti normali del mercato
        scambiati ogni giorno: niente SKIN, oggetti da evento o legacy.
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
        <button className="primario" onClick={() => cerca()} disabled={!tasse || avanzamento !== null}>
          {avanzamento ? 'Cerco…' : ultimaRicerca ? 'Cerca di nuovo' : 'Trova le migliori 10'}
        </button>
      </div>

      {ultimaRicerca !== null && (
        <div className="countdown">
          <div>
            <span className="etichetta">
              {automatico ? 'Prossimo aggiornamento tra' : 'Aggiornamento automatico spento'}
            </span>
            {automatico && (
              <span className={`conto grande ${mancano !== null && mancano < 60_000 ? 'quasi' : ''}`}>
                {avanzamento ? 'in corso…' : mmss(mancano ?? 0)}
              </span>
            )}
          </div>
          <label className="interruttore">
            <input
              type="checkbox"
              checked={automatico}
              onChange={(e) => setAutomatico(e.target.checked)}
            />
            Aggiorna da solo ogni {RICERCA.aggiornaOgniMinuti} minuti
          </label>
          {automatico && avanzamento === null && mancano !== null && (
            <div
              className="barra"
              role="progressbar"
              aria-label="Tempo al prossimo aggiornamento"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round((1 - Math.max(0, mancano) / intervallo) * 100)}
            >
              <div style={{ width: `${(1 - Math.max(0, mancano) / intervallo) * 100}%` }} />
            </div>
          )}
        </div>
      )}

      <div className="scelta">
        <div>
          <span className="etichetta">Stile</span>
          <div className="segmenti" role="radiogroup" aria-label="Stile di trading">
            {(Object.keys(PROFILI) as NomeProfilo[]).map((k) => (
              <button
                key={k}
                role="radio"
                aria-checked={imp.profilo === k}
                className={imp.profilo === k ? 'attiva' : ''}
                onClick={() => cambiaImpostazioni({ profilo: k })}
              >
                {PROFILI[k].etichetta}
              </button>
            ))}
          </div>
          <p className="tenue piccolo">{PROFILI[imp.profilo].descrizione}</p>
        </div>
        <div>
          <span className="etichetta">Obiettivo</span>
          <div className="segmenti" role="radiogroup" aria-label="Obiettivo">
            {(Object.keys(OBIETTIVI) as Obiettivo[]).map((k) => (
              <button
                key={k}
                role="radio"
                aria-checked={imp.obiettivo === k}
                className={imp.obiettivo === k ? 'attiva' : ''}
                onClick={() => cambiaImpostazioni({ obiettivo: k })}
              >
                {OBIETTIVI[k].etichetta}
              </button>
            ))}
          </div>
          <p className="tenue piccolo">{OBIETTIVI[imp.obiettivo].descrizione}</p>
        </div>
      </div>

      <p className="stazione-gioco">
        Nella finestra «Select Station» del gioco scegli:{' '}
        <b>{(HUB[hubIndice] ?? HUB[0]).nomeStazione}</b>
      </p>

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

      <label className="interruttore">
        <input
          type="checkbox"
          checked={escludiRischiose}
          onChange={(e) => setEscludiRischiose(e.target.checked)}
        />
        Escludi le occasioni ad alto rischio
        {rischioseEscluse > 0 && <span className="tenue piccolo">({rischioseEscluse} escluse)</span>}
      </label>

      {visibili?.length === 0 && (
        <p className="tenue">Nessuna occasione con questi filtri. Prova ad alzare il budget.</p>
      )}

      <ol className="elenco">
        {visibili?.map(({ o, p }, i) => (
          <Scheda
            key={o.typeId}
            o={o}
            p={p}
            obiettivo={imp.obiettivo}
            posizione={i + 1}
            onNascondi={() => nascondi(o.typeId)}
            onScelta={() =>
              salvaPrevisione(o, p, (HUB[hubIndice] ?? HUB[0]).stazione, imp.profilo, imp.obiettivo)
            }
          />
        ))}
      </ol>

      {nascosti.length > 0 && (
        <p className="tenue piccolo">
          Oggetti che hai nascosto: {nascosti.length}.{' '}
          <button className="collegamento" onClick={mostraTutti}>
            Mostrali di nuovo
          </button>
        </p>
      )}

      {visibili && visibili.length > 0 && (
        <p className="tenue piccolo">
          Classifica per profitto atteso: il profitto stimato (margine netto × pezzi al giorno, con
          il {percentuale(RICERCA.quotaMercato)} del volume) ridotto per concorrenza, merce già in
          vendita, andamento, instabilità, prezzi fuori norma e affidabilità della stima. Non è una
          garanzia di guadagno: controlla sempre il mercato nel gioco prima di comprare.
        </p>
      )}
    </section>
  )
}

function Scheda({
  o,
  p,
  obiettivo,
  posizione,
  onNascondi,
  onScelta,
}: {
  o: Occasione
  p: Punteggio
  obiettivo: Obiettivo
  posizione: number
  onNascondi: () => void
  onScelta: () => void // hai copiato il prezzo d'acquisto: salvo la previsione
}) {
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const avvisa = (t: string) => {
    setMessaggio(t)
    setTimeout(() => setMessaggio(null), 3000)
  }
  const copiaQuantita = async () => {
    try {
      await navigator.clipboard.writeText(String(o.pezziAlGiorno))
      avvisa('Quantità copiata: incollala nel campo Quantity con Ctrl+V')
    } catch {
      avvisa('Non riesco a copiare: scrivi la quantità a mano')
    }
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
        <div className="ordine-riga">
          {migliore && <div className="bollino">★ Migliore occasione</div>}
          <span className={`rischio rischio-${o.rischio}`}>Rischio {o.rischio}</span>
        </div>
        <strong className="nome">{o.nome}</strong>
        {obiettivo === 'rendimento' && (
          <div className="metrica">
            {percentuale(p.rendimento)} <span className="tenue piccolo">al giorno sul capitale investito</span>
          </div>
        )}
        {obiettivo === 'pocoLavoro' && (
          <div className="metrica">
            {formattaIsk(p.perIntervento)}{' '}
            <span className="tenue piccolo">
              per intervento (circa {p.interventi} cambi di prezzo al giorno)
            </span>
          </div>
        )}
        <div className="profitto">
          {formattaIsk(p.atteso)} <span className="tenue piccolo">al giorno · profitto atteso</span>
        </div>
        <details className="perche">
          <summary>
            Perché questo numero? Stimato {formattaIsk(o.profittoGiornaliero)}, ne resta il{' '}
            {percentuale(o.profittoGiornaliero > 0 ? p.atteso / o.profittoGiornaliero : 0)} dopo i
            rischi
          </summary>
          {p.fattori.length === 0 ? (
            <p className="piccolo">Nessun rischio rilevato: il profitto atteso coincide con la stima.</p>
          ) : (
            <ul>
              {p.fattori.map((f) => (
                <li key={f.nome}>
                  <b>{f.nome}</b> −{percentuale(1 - f.valore)}{' '}
                  <span className="tenue">({f.spiegazione})</span>
                </li>
              ))}
            </ul>
          )}
        </details>
        <div className="ordine-riga dati">
          <span>
            Compra a <b>{formattaIsk(o.prezzoAcquisto)}</b>
          </span>
          <span>
            Vendi a <b>{formattaIsk(o.prezzoVendita)}</b>
          </span>
          <span>
            Quantità consigliata <b>{formattaNumero(o.pezziAlGiorno)} pz</b>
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
        <Grafico
          storia={o.storia}
          acquisto={o.prezzoAcquisto}
          vendita={o.prezzoVendita}
          variazione7={o.variazione7}
        />
        {o.segnali.length > 0 && (
          <ul className="segnali">
            {o.segnali.map((s) => (
              <li key={s.testo} className={`segnale ${s.gravita}`}>
                <span aria-hidden="true">{s.gravita === 'pericolo' ? '⛔' : '⚠️'}</span>{' '}
                <span className="visivamente-nascosto">
                  {s.gravita === 'pericolo' ? 'Pericolo: ' : 'Attenzione: '}
                </span>
                {s.testo}
              </li>
            ))}
          </ul>
        )}
        <div className="azioni">
          <button onClick={apri}>Apri nel gioco</button>
          <button
            className="primario"
            onClick={() => {
              onScelta()
              copia(o.prezzoAcquisto, 'acquisto')
            }}
          >
            Copia prezzo acquisto
          </button>
          <button onClick={copiaQuantita}>Copia quantità</button>
          <button onClick={() => copia(o.prezzoVendita, 'vendita')}>Copia prezzo vendita</button>
          <button className="nascondi" onClick={onNascondi} title="Non mostrarmi più questo oggetto">
            Nascondi
          </button>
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
