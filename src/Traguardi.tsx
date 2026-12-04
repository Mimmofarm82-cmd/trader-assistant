import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { formattaBreve as breve, formattaData as dataIt, formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { t, tx } from './lib/lingua'
import { suonaAvviso } from './lib/avvisi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import {
  caricaQuadro,
  GRUPPI,
  obiettivoProposto,
  TRAGUARDI,
  type Quadro,
  type Statistiche,
  type Traguardo,
} from './lib/traguardi'

const TAPPE = [0.25, 0.5, 0.75]
const GIORNO = 86_400_000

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
      setErroreObiettivo(t('Scrivi un numero di milioni maggiore di zero, es. 100.'))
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
  const proposto = p ? obiettivoProposto(p.totale) : null

  return (
    <section className="traguardi">
      <div className="ordini-testata">
        <h2>{t('Obiettivi e traguardi')}</h2>
        <button onClick={carica} disabled={caricamento}>
          {caricamento ? t('Calcolo…') : t('Aggiorna')}
        </button>
      </div>

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}

      {nuovi.length > 0 && (
        <div className="festa" role="status">
          <strong>🎉 {nuovi.length === 1 ? t('Nuovo traguardo!') : t('{n} nuovi traguardi!', { n: nuovi.length })}</strong>
          <div>{nuovi.map((tr) => `${tr.icona} ${tr.nome}`).join(' · ')}</div>
          <button className="collegamento" onClick={() => setNuovi([])}>
            {t('Chiudi')}
          </button>
        </div>
      )}

      {/* ---------- obiettivo ---------- */}
      <div className="pannello blocco">
        <h3>{t('Il tuo obiettivo')}</h3>
        {p && (
          <div className="riepilogo">
            <div className="riquadro">
              <div className="etichetta">{t('Patrimonio di trading')}</div>
              <div className="valore isk-piccolo">{formattaIsk(p.totale)}</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('Obiettivo')}</div>
              <div className="valore isk-piccolo">{obiettivo ? formattaIsk(obiettivo) : t('non scelto')}</div>
            </div>
            {obiettivo && (
              <div className={`riquadro ${mancano <= 0 ? 'raggiunto' : ''}`}>
                <div className="etichetta">{mancano > 0 ? t('Ti mancano') : t('Stato')}</div>
                <div className="valore isk-piccolo">
                  {mancano > 0 ? formattaIsk(mancano) : t('Obiettivo raggiunto 🎯')}
                </div>
              </div>
            )}
          </div>
        )}

        {obiettivo && p && (
          <>
            <div className="barra-obiettivo">
              <div
                className="barra"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(quota * 100)}
                aria-label={t("Avanzamento verso l'obiettivo")}
              >
                <div className="barra-piena" style={{ width: `${quota * 100}%` }} />
              </div>
              {TAPPE.map((x) => (
                <span key={x} className={`tappa ${quota >= x ? 'raggiunta' : ''}`} style={{ left: `${x * 100}%` }}>
                  {quota >= x ? '✔ ' : ''}
                  {formattaNumero(x * 100)}%
                </span>
              ))}
            </div>
            <p className="barra-testo">
              <b className="percentuale">{formattaNumero(Math.floor(quota * 1000) / 10)}%</b>{' '}
              {mancano > 0
                ? giorniStimati !== null
                  ? tx(
                      "Al ritmo dell'ultima settimana ({media} ISK al giorno) ci arrivi verso il {data}, tra circa {giorni} giorni.",
                      {
                        media: breve(s!.mediaUltimi7),
                        data: <b>{dataIt(new Date(Date.now() + giorniStimati * GIORNO).toISOString())}</b>,
                        giorni: formattaNumero(giorniStimati),
                      },
                    )
                  : t('Servono alcuni giorni di vendite in attivo per stimare quando ci arrivi.')
                : t('Obiettivo raggiunto! Scegline uno nuovo qui sotto.')}
            </p>
          </>
        )}

        {p && (
          <p className="tenue piccolo">
            {t(
              "Portafoglio {portafoglio} + ISK negli ordini d'acquisto {acquisto} + merce in vendita ai tuoi prezzi {vendita}. La merce ferma nell'hangar non è contata.",
              {
                portafoglio: formattaIsk(p.portafoglio),
                acquisto: formattaIsk(p.inAcquisto),
                vendita: formattaIsk(p.inVendita),
              },
            )}
          </p>
        )}

        <div className="filtri">
          <label>
            <span className={`etichetta ${erroreObiettivo ? 'da-correggere' : ''}`}>
              {obiettivo ? t('Cambia obiettivo (milioni di ISK)') : t('Scegli un obiettivo (milioni di ISK)')}{' '}
              {erroreObiettivo && <em>{t('da correggere')}</em>}
            </span>
            <input
              ref={campo}
              id="obiettivo-isk"
              name="obiettivo-isk"
              inputMode="decimal"
              value={testo}
              placeholder={t('es. {n}', { n: proposto ? formattaNumero(proposto / 1_000_000) : 100 })}
              aria-invalid={erroreObiettivo ? true : undefined}
              onChange={(e) => {
                setTesto(e.target.value)
                setErroreObiettivo(null)
              }}
              onKeyDown={(e) => e.key === 'Enter' && salvaObiettivo()}
            />
          </label>
          <button className="primario" onClick={salvaObiettivo}>
            {t('Salva')}
          </button>
          {proposto && proposto !== obiettivo && (
            <button
              onClick={() => {
                setErroreObiettivo(null)
                cambiaImpostazioni({ traguardoIsk: proposto })
              }}
              title={t('Il doppio del tuo patrimonio di oggi, arrotondato.')}
            >
              {t('Usa la proposta: {isk} ISK', { isk: breve(proposto) })}
            </button>
          )}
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
          <h3>{t('Come cresce il tuo portafoglio')}</h3>
          <GraficoSaldo punti={[...s.saldoNelTempo.filter((x) => x.data < oggi()), { data: oggi(), isk: p.portafoglio }]} />
        </div>
      )}

      {/* ---------- record ---------- */}
      {s && (
        <div className="pannello blocco">
          <h3>{t('I tuoi record')}</h3>
          <ul className="record-griglia">
            <Record icona="📅" etichetta={t('Giorno migliore')} nota={s.migliorGiorno ? dataIt(s.migliorGiorno.data) : undefined}>
              {s.migliorGiorno ? formattaIsk(s.migliorGiorno.profitto) : '—'}
            </Record>
            <Record
              icona={
                s.migliorOggetto ? <img src={iconaOggetto(s.migliorOggetto.typeId, 32)} alt="" width={28} height={28} /> : '🏅'
              }
              etichetta={t('Oggetto che ti ha reso di più')}
              nota={s.migliorOggetto?.nome}
            >
              {s.migliorOggetto ? formattaIsk(s.migliorOggetto.profitto) : '—'}
            </Record>
            <Record icona="🏦" etichetta={t('Patrimonio più alto')}>
              {formattaIsk(s.patrimonioMax)}
            </Record>
            <Record
              icona="🔥"
              etichetta={t('Giorni di fila in attivo')}
              nota={t('serie di adesso: {n}', { n: formattaNumero(s.serieAttuale) })}
            >
              {formattaNumero(s.serieMax)}
            </Record>
            <Record icona="⚡" etichetta={t('Vendite in un giorno')}>
              {formattaNumero(s.venditeMaxGiorno)}
            </Record>
            <Record icona="💰" etichetta={t('Profitto netto totale')} classe={s.profittoTotale >= 0 ? 'positivo' : 'negativo'}>
              {formattaIsk(s.profittoTotale)}
            </Record>
          </ul>
          <p className="tenue piccolo">
            {t("I giorni seguono l'ora di EVE. Lo storico parte dagli ultimi ~30 giorni che CCP conserva e cresce a ogni visita.")}
          </p>
        </div>
      )}

      {/* ---------- traguardi ---------- */}
      {s && quadro && (
        <ElencoTraguardi
          s={s}
          sbloccati={quadro.sbloccati}
          obiettivoRaggiunto={!!obiettivo && !!p && p.totale >= obiettivo}
        />
      )}
    </section>
  )
}

function Record({
  icona,
  etichetta,
  nota,
  classe = '',
  children,
}: {
  icona: ReactNode
  etichetta: string
  nota?: string
  classe?: string
  children: ReactNode
}) {
  return (
    <li className="riquadro record-riquadro">
      <span className="record-icona" aria-hidden="true">
        {icona}
      </span>
      <div>
        <div className="etichetta">{etichetta}</div>
        <div className={`valore isk-piccolo ${classe}`}>{children}</div>
        {nota && <div className="piccolo tenue">{nota}</div>}
      </div>
    </li>
  )
}

// ---------- traguardi ----------

interface Stato {
  tr: Traguardo
  quando?: string
  attuale: number
  meta: number
  avanz: number
}

/** Un numero della misura: in ISK abbreviati se la meta è in milioni, altrimenti un conteggio. */
const valore = (n: number, meta: number) => (meta >= 1_000_000 ? `${breve(Math.max(0, n))} ISK` : formattaNumero(Math.max(0, n)))

function ElencoTraguardi({
  s,
  sbloccati,
  obiettivoRaggiunto,
}: {
  s: Statistiche
  sbloccati: Record<string, string>
  obiettivoRaggiunto: boolean
}) {
  const stati: Stato[] = TRAGUARDI.map((tr) => {
    const [attuale, meta] = tr.misura(s, { obiettivoRaggiunto })
    return { tr, quando: sbloccati[tr.id], attuale, meta, avanz: Math.max(0, Math.min(1, attuale / meta)) }
  })
  const fatti = stati.filter((x) => x.quando).length
  // Il prossimo: quello bloccato a cui manca meno, in proporzione
  const prossimo = stati
    .filter((x) => !x.quando)
    .reduce<Stato | null>((m, x) => (!m || x.avanz > m.avanz ? x : m), null)

  return (
    <div className="pannello blocco">
      <h3>{t('Traguardi ({n} di {totale})', { n: fatti, totale: TRAGUARDI.length })}</h3>
      <div className="barra sottile" aria-hidden="true">
        <div className="barra-piena" style={{ width: `${(fatti / TRAGUARDI.length) * 100}%` }} />
      </div>

      {prossimo ? (
        <div className="prossimo-traguardo">
          <span className="medaglia" aria-hidden="true">
            {prossimo.tr.icona}
          </span>
          <div>
            <div className="etichetta">{t('Il prossimo traguardo')}</div>
            <strong>{prossimo.tr.nome}</strong> — {prossimo.tr.descrizione}
            <div className="barra sottile" aria-hidden="true">
              <div className="barra-piena" style={{ width: `${prossimo.avanz * 100}%` }} />
            </div>
            <div className="piccolo">
              {t('{attuale} di {meta}', { attuale: valore(prossimo.attuale, prossimo.meta), meta: valore(prossimo.meta, prossimo.meta) })}{' '}
              · {t('ti manca {n}', { n: valore(prossimo.meta - prossimo.attuale, prossimo.meta) })}
            </div>
          </div>
        </div>
      ) : (
        <p className="stato-ok">✔ {t('Hai sbloccato tutti i traguardi. Complimenti!')}</p>
      )}

      {GRUPPI.map((g) => {
        const delGruppo = stati.filter((x) => x.tr.gruppo === g.id)
        return (
          <section key={g.id} className="gruppo-traguardi">
            <h4>
              {g.nome}{' '}
              <span className="tenue piccolo">
                {t('{n} di {totale}', { n: delGruppo.filter((x) => x.quando).length, totale: delGruppo.length })}
              </span>
            </h4>
            <ul className="medaglie">
              {delGruppo.map((x) => (
                <Medaglia key={x.tr.id} {...x} />
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function Medaglia({ tr, quando, attuale, meta, avanz }: Stato) {
  return (
    <li className={quando ? 'sbloccato' : 'bloccato'}>
      <span className="medaglia" aria-hidden="true">
        {quando ? tr.icona : '🔒'}
      </span>
      <div>
        <strong>{tr.nome}</strong>
        <div className="piccolo">{tr.descrizione}</div>
        {quando ? (
          <div className="piccolo stato-ok">✔ {t('Sbloccato il {data}', { data: dataIt(quando) })}</div>
        ) : (
          <>
            <div className="barra sottile" aria-hidden="true">
              <div className="barra-piena" style={{ width: `${avanz * 100}%` }} />
            </div>
            <div className="piccolo tenue">
              {t('Da sbloccare')} · {t('{attuale} di {meta}', { attuale: valore(attuale, meta), meta: valore(meta, meta) })}
            </div>
          </>
        )}
      </div>
    </li>
  )
}

const oggi = () => new Date().toISOString().slice(0, 10)

const L = 300
const A = 110
const MX = 4
const MY = 10

function GraficoSaldo({ punti }: { punti: { data: string; isk: number }[] }) {
  if (punti.length < 2)
    return <p className="tenue">{t('Il grafico comparirà dopo qualche giorno di movimenti nel portafoglio.')}</p>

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
  const descrizione = t('Portafoglio dal {data} a oggi: da {inizio} a {fine} ISK.', {
    data: dataIt(punti[0].data),
    inizio: breve(punti[0].isk),
    fine: breve(punti[punti.length - 1].isk),
  })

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
          {t('oggi: {oggi} · max {max}', { oggi: breve(punti[punti.length - 1].isk), max: breve(max) })}
        </span>
      </figcaption>
    </figure>
  )
}
