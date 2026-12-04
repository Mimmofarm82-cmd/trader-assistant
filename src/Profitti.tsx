import { useCallback, useEffect, useState } from 'react'
import { formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { leggiPrevisioni } from './lib/previsioni'
import { calcolaProfitti, type Riepilogo } from './lib/profitti'

const PERIODI: { etichetta: string; giorni: number | null }[] = [
  { etichetta: '24 ore', giorni: 1 },
  { etichetta: '7 giorni', giorni: 7 },
  { etichetta: '30 giorni', giorni: 30 },
  { etichetta: 'Tutto', giorni: null },
]

export default function Profitti({ characterId, attiva }: { characterId: number; attiva: boolean }) {
  const [periodo, setPeriodo] = useState(1)
  const [dati, setDati] = useState<Riepilogo | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [caricamento, setCaricamento] = useState(false)

  const carica = useCallback(async () => {
    setCaricamento(true)
    try {
      setDati(await calcolaProfitti(characterId, PERIODI[periodo].giorni))
      setErrore(null)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCaricamento(false)
    }
  }, [characterId, periodo])

  // Carica solo quando apri la scheda (e quando cambi periodo).
  useEffect(() => {
    if (attiva) carica()
  }, [attiva, carica])

  const segno = (n: number) => (n >= 0 ? 'positivo' : 'negativo')

  return (
    <section className="profitti">
      <div className="ordini-testata">
        <h2>Profitti</h2>
        <button onClick={carica} disabled={caricamento}>
          {caricamento ? 'Calcolo…' : 'Aggiorna'}
        </button>
      </div>

      <div className="schede piccole" role="tablist" aria-label="Periodo">
        {PERIODI.map((p, i) => (
          <button
            key={p.etichetta}
            role="tab"
            aria-selected={periodo === i}
            className={periodo === i ? 'attiva' : ''}
            onClick={() => setPeriodo(i)}
          >
            {p.etichetta}
          </button>
        ))}
      </div>

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}

      {dati && (
        <>
          <div className="riepilogo">
            <div className="riquadro">
              <div className="etichetta">Profitto netto</div>
              <div className={`valore isk-piccolo ${segno(dati.profittoNetto)}`}>
                {formattaIsk(dati.profittoNetto)}
              </div>
            </div>
            <div className="riquadro">
              <div className="etichetta">Venduto</div>
              <div className="valore isk-piccolo">{formattaIsk(dati.incasso)}</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">Comprato</div>
              <div className="valore isk-piccolo">{formattaIsk(dati.spesa)}</div>
            </div>
          </div>
          <p className="tenue piccolo">
            Profitto sulle vendite {formattaIsk(dati.profittoLordo)} − tasse di vendita{' '}
            {formattaIsk(dati.tasse)} − commissioni broker {formattaIsk(dati.commissioni)}. Il costo
            di ogni pezzo venduto è il prezzo medio a cui l'hai comprato.
            {dati.daQuando &&
              ` Storico salvato dal ${new Date(dati.daQuando).toLocaleDateString('it-IT')}.`}
          </p>

          <p className="tenue piccolo">
            Previsioni salvate per la taratura automatica: {leggiPrevisioni().length}. Ogni volta che
            copi il prezzo d'acquisto di un'occasione, il programma ricorda cosa aveva previsto; tra
            qualche settimana le confronteremo con i tuoi guadagni veri.
          </p>

          {dati.righe.length === 0 && (
            <p className="tenue">Nessuna compravendita in questo periodo.</p>
          )}

          <ul className="elenco">
            {dati.righe.map((r) => (
              <li key={r.typeId} className="ordine">
                <img src={iconaOggetto(r.typeId)} alt="" width={40} height={40} />
                <div className="ordine-corpo">
                  <strong className="nome">{r.nome}</strong>
                  <div className="ordine-riga dati">
                    <span>
                      Comprati {formattaNumero(r.compratiPz)} pz · venduti {formattaNumero(r.vendutiPz)} pz
                    </span>
                    {r.profitto !== null ? (
                      <span className={`profitto-riga ${segno(r.profitto)}`}>
                        {r.profitto >= 0 ? 'Guadagno' : 'Perdita'} {formattaIsk(r.profitto)}
                      </span>
                    ) : (
                      <span className="tenue">
                        {r.vendutiPz > 0 ? 'costo d’acquisto sconosciuto' : 'ancora da vendere'}
                      </span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
