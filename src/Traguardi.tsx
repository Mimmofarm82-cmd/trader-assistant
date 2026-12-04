import { useCallback, useEffect, useRef, useState } from 'react'
import { formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { suonaAvviso } from './lib/avvisi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { caricaQuadro, obiettivoProposto, TRAGUARDI, type Quadro, type Traguardo } from './lib/traguardi'

const breve = (n: number) =>
  new Intl.NumberFormat('it-IT', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
const dataIt = (iso: string) => new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso).toLocaleDateString('it-IT')

export default function Traguardi({ characterId, attiva }: { characterId: number; attiva: boolean }) {
  const imp = useImpostazioni()
  const [quadro, setQuadro] = useState<Quadro | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [caricamento, setCaricamento] = useState(false)
  const [nuovi, setNuovi] = useState<Traguardo[]>([])
  const [testo, setTesto] = useState('')
  const [erroreObiettivo, setErroreObiettivo] = useState<string | null>(null)
  const campo = useRef<HTMLInputElement>(null)

  const carica = useCallback(async () => {
    setCaricamento(true)
    try {
      const q = await caricaQuadro(characterId, imp.traguardoIsk)
      setQuadro(q)
      setErrore(null)
      if (q.nuovi.length) {
        setNuovi(q.nuovi)
        if (imp.avvisoSonoro) suonaAvviso()
      }
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCaricamento(false)
    }
  }, [characterId, imp.traguardoIsk, imp.avvisoSonoro])

  useEffect(() => {
    if (attiva) carica()
  }, [attiva, carica])

  function salvaObiettivo() {
    const milioni = Number(testo.replace(/\./g, '').replace(',', '.'))
    if (!testo.trim() || !Number.isFinite(milioni) || milioni <= 0) {
      setErroreObiettivo('Scrivi un numero di milioni maggiore di zero, es. 100.')
      campo.current?.focus()
      return
    }
    setErroreObiettivo(null)
    setTesto('')
    cambiaImpostazioni({ traguardoIsk: milioni * 1_000_000 })
  }

  const p = quadro?.patrimonio
  const s = quadro?.statistiche
  const obiettivo = imp.traguardoIsk
  const quota = p && obiettivo ? Math.min(1, p.totale / obiettivo) : 0
  const mancano = p && obiettivo ? obiettivo - p.totale : 0
  const giorniStimati = s && mancano > 0 && s.mediaUltimi7 > 0 ? Math.ceil(mancano / s.mediaUltimi7) : null

  return (
    <section className="traguardi">
      <div className="ordini-testata">
        <h2>Obiettivi e traguardi</h2>
        <button onClick={carica} disabled={caricamento}>
          {caricamento ? 'Calcolo…' : 'Aggiorna'}
        </button>
      </div>

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}

      {nuovi.length > 0 && (
        <div className="festa" role="status">
          <strong>🎉 {nuovi.length === 1 ? 'Nuovo traguardo!' : `${nuovi.length} nuovi traguardi!`}</strong>
          <div>{nuovi.map((t) => `${t.icona} ${t.nome}`).join(' · ')}</div>
          <button className="collegamento" onClick={() => setNuovi([])}>
            Chiudi
          </button>
        </div>
      )}

      {/* ---------- obiettivo ---------- */}
      <div className="pannello blocco">
        <h3>Il tuo obiettivo</h3>
        {p && (
          <>
            <div className="riepilogo">
              <div className="riquadro">
                <div className="etichetta">Patrimonio di trading</div>
                <div className="valore isk-piccolo">{formattaIsk(p.totale)}</div>
              </div>
              <div className="riquadro">
                <div className="etichetta">Obiettivo</div>
                <div className="valore isk-piccolo">{obiettivo ? formattaIsk(obiettivo) : 'non scelto'}</div>
              </div>
            </div>
            <p className="tenue piccolo">
              Portafoglio {formattaIsk(p.portafoglio)} + ISK negli ordini d'acquisto{' '}
              {formattaIsk(p.inAcquisto)} + merce in vendita ai tuoi prezzi {formattaIsk(p.inVendita)}. La
              merce ferma nell'hangar non è contata.
            </p>
          </>
        )}

        {obiettivo && p && (
          <>
            <div
              className="barra"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(quota * 100)}
              aria-label="Avanzamento verso l'obiettivo"
            >
              <div className="barra-piena" style={{ width: `${quota * 100}%` }} />
            </div>
            <p className="barra-testo">
              <b>{formattaNumero(Math.floor(quota * 1000) / 10)}%</b>
              {mancano > 0 ? (
                <>
                  {' '}
                  · mancano {formattaIsk(mancano)}
                  {giorniStimati !== null
                    ? ` · al ritmo dell'ultima settimana (${breve(s!.mediaUltimi7)} ISK al giorno) ci arrivi in circa ${formattaNumero(giorniStimati)} giorni`
                    : ' · servono alcuni giorni di vendite in attivo per stimare quando ci arrivi'}
                </>
              ) : (
                ' · obiettivo raggiunto! 🎯 Scegline uno nuovo.'
              )}
            </p>
          </>
        )}

        <div className="filtri">
          <label>
            <span className={`etichetta ${erroreObiettivo ? 'da-correggere' : ''}`}>
              {obiettivo ? 'Cambia obiettivo' : 'Scegli un obiettivo'} (milioni di ISK){' '}
              {erroreObiettivo && <em>da correggere</em>}
            </span>
            <input
              ref={campo}
              id="obiettivo-isk"
              name="obiettivo-isk"
              inputMode="decimal"
              value={testo}
              placeholder={p ? `es. ${formattaNumero(obiettivoProposto(p.totale) / 1_000_000)}` : 'es. 100'}
              aria-invalid={erroreObiettivo ? true : undefined}
              onChange={(e) => {
                setTesto(e.target.value)
                setErroreObiettivo(null)
              }}
              onKeyDown={(e) => e.key === 'Enter' && salvaObiettivo()}
            />
          </label>
          <button className="primario" onClick={salvaObiettivo}>
            Salva
          </button>
        </div>
        {erroreObiettivo && (
          <div className="errore" role="alert">
            {erroreObiettivo}
          </div>
        )}
      </div>

      {/* ---------- grafico ---------- */}
      {s && p && (
        <div className="pannello blocco">
          <h3>Come cresce il tuo portafoglio</h3>
          <GraficoSaldo punti={[...s.saldoNelTempo.filter((x) => x.data < oggi()), { data: oggi(), isk: p.portafoglio }]} />
        </div>
      )}

      {/* ---------- record ---------- */}
      {s && (
        <div className="pannello blocco">
          <h3>I tuoi record</h3>
          <ul className="record">
            <li>
              <span>Giorno migliore</span>
              <b>
                {s.migliorGiorno ? `${formattaIsk(s.migliorGiorno.profitto)} (${dataIt(s.migliorGiorno.data)})` : '—'}
              </b>
            </li>
            <li>
              <span>Oggetto che ti ha reso di più</span>
              <b className="con-icona">
                {s.migliorOggetto ? (
                  <>
                    <img src={iconaOggetto(s.migliorOggetto.typeId, 32)} alt="" width={24} height={24} />
                    {s.migliorOggetto.nome}: {formattaIsk(s.migliorOggetto.profitto)}
                  </>
                ) : (
                  '—'
                )}
              </b>
            </li>
            <li>
              <span>Patrimonio più alto</span>
              <b>{formattaIsk(s.patrimonioMax)}</b>
            </li>
            <li>
              <span>Giorni di fila in attivo</span>
              <b>
                ora {s.serieAttuale} · record {s.serieMax}
              </b>
            </li>
            <li>
              <span>Vendite in un giorno</span>
              <b>{formattaNumero(s.venditeMaxGiorno)}</b>
            </li>
            <li>
              <span>Profitto netto totale</span>
              <b className={s.profittoTotale >= 0 ? 'positivo' : 'negativo'}>{formattaIsk(s.profittoTotale)}</b>
            </li>
          </ul>
          <p className="tenue piccolo">
            I giorni seguono l'ora di EVE. Lo storico parte dagli ultimi ~30 giorni che CCP conserva e cresce a ogni
            visita.
          </p>
        </div>
      )}

      {/* ---------- traguardi ---------- */}
      {s && quadro && (
        <div className="pannello blocco">
          <h3>
            Traguardi ({Object.keys(quadro.sbloccati).length} di {TRAGUARDI.length})
          </h3>
          <ul className="medaglie">
            {TRAGUARDI.map((t) => {
              const quando = quadro.sbloccati[t.id]
              const [attuale, meta] = t.misura(s, { obiettivoRaggiunto: !!obiettivo && !!p && p.totale >= obiettivo })
              const avanz = Math.max(0, Math.min(1, attuale / meta))
              return (
                <li key={t.id} className={quando ? 'sbloccato' : 'bloccato'}>
                  <span className="medaglia" aria-hidden="true">
                    {quando ? t.icona : '🔒'}
                  </span>
                  <div>
                    <strong>{t.nome}</strong>
                    <div className="piccolo">{t.descrizione}</div>
                    {quando ? (
                      <div className="piccolo stato-ok">✔ Sbloccato il {dataIt(quando)}</div>
                    ) : (
                      <>
                        <div className="barra sottile" aria-hidden="true">
                          <div className="barra-piena" style={{ width: `${avanz * 100}%` }} />
                        </div>
                        <div className="piccolo tenue">
                          Da sbloccare · {meta >= 1_000_000 ? `${breve(Math.max(0, attuale))} di ${breve(meta)} ISK` : `${formattaNumero(Math.max(0, attuale))} di ${formattaNumero(meta)}`}
                        </div>
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}

const oggi = () => new Date().toISOString().slice(0, 10)

const L = 300
const A = 110
const MX = 4
const MY = 10

function GraficoSaldo({ punti }: { punti: { data: string; isk: number }[] }) {
  if (punti.length < 2)
    return <p className="tenue">Il grafico comparirà dopo qualche giorno di movimenti nel portafoglio.</p>

  const valori = punti.map((x) => x.isk)
  const min = Math.min(...valori)
  const max = Math.max(...valori)
  const t0 = Date.parse(punti[0].data)
  const t1 = Date.parse(punti[punti.length - 1].data) || t0 + 1
  const x = (d: string) => MX + ((L - 2 * MX) * (Date.parse(d) - t0)) / (t1 - t0 || 1)
  const y = (v: number) => MY + (A - 2 * MY) * (1 - (v - min) / (max - min || 1))
  const linea = punti.map((p, i) => `${i ? 'L' : 'M'}${x(p.data).toFixed(1)},${y(p.isk).toFixed(1)}`).join(' ')
  const area = `${linea} L${x(punti[punti.length - 1].data).toFixed(1)},${A} L${x(punti[0].data).toFixed(1)},${A} Z`
  const differenza = punti[punti.length - 1].isk - punti[0].isk
  const descrizione = `Portafoglio dal ${dataIt(punti[0].data)} a oggi: da ${breve(punti[0].isk)} a ${breve(punti[punti.length - 1].isk)} ISK.`

  return (
    <figure className="grafico grande">
      <svg viewBox={`0 0 ${L} ${A}`} role="img" aria-label={descrizione} preserveAspectRatio="none">
        <path d={area} className="g-area" />
        <path d={linea} className="g-linea" />
      </svg>
      <figcaption className="piccolo">
        <span>
          {dataIt(punti[0].data)}: {breve(punti[0].isk)}
        </span>
        <span className={differenza >= 0 ? 'positivo' : 'negativo'}>
          {differenza >= 0 ? '↗ +' : '↘ '}
          {breve(differenza)} ISK
        </span>
        <span>
          oggi: {breve(punti[punti.length - 1].isk)} · max {breve(max)}
        </span>
      </figcaption>
    </figure>
  )
}
