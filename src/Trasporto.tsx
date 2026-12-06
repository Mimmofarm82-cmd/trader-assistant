import { useEffect, useState } from 'react'
import { useRiempiUnaVolta } from './lib/riempiUnaVolta'
import { HUB, TRASPORTO } from './config'
import { formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { locale, t, tx } from './lib/lingua'
import { apriNelGioco, testoFinestraInviata } from './lib/mercato'
import Rotta from './Rotta'
import { testoPerIlGioco } from './lib/prezzi'
import { tasseDelPersonaggio, type Tasse } from './lib/tasse'
import { registraUso } from './lib/traguardi'
import { cercaTrasporti, type Limite, type ModoVendita, type RisultatoTrasporto, type Viaggio } from './lib/trasporto'
import { contoViaggio, type IpotesiViaggio } from './lib/viaggio'

const percentuale = (n: number) =>
  new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(n)

const milioni = (n: number) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n / 1_000_000) + ' M'

const metriCubi = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n) + ' m³'

const MODI: Record<ModoVendita, { etichetta: () => string; descrizione: () => string }> = {
  subito: {
    etichetta: () => t('Vendi subito'),
    descrizione: () =>
      t('A destinazione vendi agli ordini di acquisto che ci sono già: incassi appena arrivi, paghi solo la tassa di vendita.'),
  },
  ordine: {
    etichetta: () => t('Con un ordine di vendita'),
    descrizione: () =>
      t('A destinazione metti un tuo ordine di vendita: guadagni di più ma aspetti che qualcuno compri, e paghi anche il broker.'),
  },
}

const numero = (s: string) => Number(s.trim().replace(',', '.'))
const valido = (s: string) => s.trim() !== '' && Number.isFinite(numero(s)) && numero(s) >= 0

function Campo({ etichetta, valore, cambia }: { etichetta: string; valore: string; cambia: (v: string) => void }) {
  const ok = valido(valore)
  return (
    <label>
      <span className={`etichetta ${ok ? '' : 'da-correggere'}`}>
        {etichetta} {!ok && <em>{t('da correggere')}</em>}
      </span>
      <input inputMode="decimal" value={valore} aria-invalid={!ok || undefined} onChange={(e) => cambia(e.target.value)} />
    </label>
  )
}

/** Il conto completo del viaggio: tempo, spese, corriere e cosa succede se perdi il carico. */
function ContoDelViaggio({ salti, profitto, costo }: { salti: number; profitto: number; costo: number }) {
  const [perSalto, setPerSalto] = useState(String(TRASPORTO.minutiPerSalto))
  const [caricoScarico, setCaricoScarico] = useState(String(TRASPORTO.minutiCaricoScarico))
  const [spese, setSpese] = useState('0')
  const [ritorno, setRitorno] = useState(true)
  const [corriere, setCorriere] = useState(false)
  const [ricompensa, setRicompensa] = useState('0')
  const [collaterale, setCollaterale] = useState(String(Math.ceil(costo / 1_000_000)))
  const campi = [perSalto, caricoScarico, spese, ...(corriere ? [ricompensa, collaterale] : [])]
  const ok = campi.every(valido)
  const ip: IpotesiViaggio = {
    salti,
    minutiPerSalto: numero(perSalto),
    minutiCaricoScarico: numero(caricoScarico),
    ritornoAVuoto: ritorno,
    speseExtra: numero(spese) * 1_000_000,
    contratto: corriere ? { ricompensa: numero(ricompensa) * 1_000_000, collaterale: numero(collaterale) * 1_000_000 } : null,
  }
  const r = ok ? contoViaggio(profitto, costo, ip) : null
  return (
    <details className="conto-viaggio">
      <summary>{t('Conto completo del viaggio: tempo, spese e rischio')}</summary>
      <div className="filtri">
        <Campo etichetta={t('Minuti per salto')} valore={perSalto} cambia={setPerSalto} />
        <Campo etichetta={t('Minuti per comprare, caricare e scaricare')} valore={caricoScarico} cambia={setCaricoScarico} />
        <Campo etichetta={t('Altre spese (milioni ISK)')} valore={spese} cambia={setSpese} />
        <label className="scelta">
          <input type="checkbox" checked={ritorno} onChange={(e) => setRitorno(e.target.checked)} /> {t('Torno indietro a vuoto')}
        </label>
        <label className="scelta">
          <input type="checkbox" checked={corriere} onChange={(e) => setCorriere(e.target.checked)} /> {t('Lo faccio portare da un corriere (contratto)')}
        </label>
        {corriere && (
          <>
            <Campo etichetta={t('Ricompensa del corriere (milioni ISK)')} valore={ricompensa} cambia={setRicompensa} />
            <Campo etichetta={t('Collaterale (milioni ISK)')} valore={collaterale} cambia={setCollaterale} />
          </>
        )}
      </div>
      {r && (
        <>
          <div className="riepilogo">
            <div className="riquadro">
              <div className="etichetta">{t('Profitto del viaggio')}</div>
              <div className="valore">{milioni(r.profittoViaggio)}</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('Il tuo tempo')}</div>
              <div className="valore">{t('{n} min', { n: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(r.minuti) })}</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('All’ora')}</div>
              <div className="valore">{r.profittoOra === null ? '—' : milioni(r.profittoOra)}</div>
            </div>
          </div>
          <p className="piccolo">
            {r.perdita.perdi === 0
              ? t('Se il carico va perso, il collaterale del corriere ti ripaga la merce.')
              : r.perdita.viaggiPerRecuperare === null
                ? t('Se il carico va perso perdi {isk}, e questo viaggio non rende: non c’è modo di recuperarla.', { isk: milioni(r.perdita.perdi) })
                : t('Se il carico va perso perdi {isk}: per recuperarla servono {n} viaggi riusciti come questo.', {
                    isk: milioni(r.perdita.perdi),
                    n: r.perdita.viaggiPerRecuperare,
                  })}
          </p>
          <p className="tenue piccolo">
            {t('Non stimo la probabilità di essere attaccato: dipende da rotta, nave, ora e da chi c’è. È una prova «se succede». Tempi e spese sono tuoi valori, provvisori.')}
          </p>
        </>
      )}
    </details>
  )
}

const LIMITI: Record<Limite, () => string> = {
  budget: () => t('ti fermano i soldi'),
  stiva: () => t('ti ferma la stiva'),
  ordini: () => t('finiscono gli ordini convenienti'),
  mercato: () => t('a destinazione non se ne vendono di più'),
}

type Campo = 'a' | 'budget' | 'stiva'

export default function Trasporto({ characterId, saldo }: { characterId: number; saldo: number | null }) {
  const imp = useImpostazioni()
  const [budgetMilioni, setBudgetMilioni] = useState('')
  const [stivaTesto, setStivaTesto] = useState(String(imp.stiva))
  const [tasse, setTasse] = useState<Tasse | null>(null)
  const [risultato, setRisultato] = useState<RisultatoTrasporto | null>(null)
  const [avanzamento, setAvanzamento] = useState<string | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [daCorreggere, setDaCorreggere] = useState<Campo | null>(null)

  useEffect(() => {
    tasseDelPersonaggio(characterId)
      .then(setTasse)
      .catch((e: Error) => setErrore(e.message))
  }, [characterId])

  // Budget iniziale: metà del portafoglio, per non rischiare tutto in un viaggio.
  useRiempiUnaVolta(saldo !== null, () =>
    setBudgetMilioni((v) => (v === '' ? String(Math.max(1, Math.floor(saldo! / 2 / 1_000_000))) : v)),
  )

  const da = HUB[imp.trasportoDa] ?? HUB[0]
  const a = HUB[imp.trasportoA] ?? HUB[1]
  const numero = (s: string) => Number(s.replace(/\./g, '').replace(',', '.'))

  const sbaglia = (campo: Campo, testo: string) => {
    setErrore(testo)
    setDaCorreggere(campo)
    document.getElementById(`trasporto-${campo}`)?.focus()
  }

  const cerca = async () => {
    if (!tasse) return
    const budget = Number(budgetMilioni.replace(',', '.')) * 1_000_000
    const stiva = numero(stivaTesto)
    if (da.stazione === a.stazione) return sbaglia('a', t('Partenza e arrivo devono essere due hub diversi.'))
    if (!(budget > 0)) return sbaglia('budget', t('Inserisci un budget maggiore di zero.'))
    if (!(stiva > 0)) return sbaglia('stiva', t('Inserisci lo spazio della stiva in m³, maggiore di zero.'))
    setErrore(null)
    setDaCorreggere(null)
    cambiaImpostazioni({ stiva })
    setRisultato(null)
    setAvanzamento(t('Avvio la ricerca…'))
    try {
      setRisultato(await cercaTrasporti(da, a, budget, stiva, imp.modoVendita, tasse, setAvanzamento))
      registraUso('trasporto')
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setAvanzamento(null)
    }
  }

  const classeEtichetta = (c: Campo) => `etichetta ${daCorreggere === c ? 'da-correggere' : ''}`
  const segnoErrore = (c: Campo) => daCorreggere === c && <em>{t('da correggere')}</em>

  return (
    <section className="occasioni trasporto">
      <h2>{t('Trasporto tra hub')}</h2>
      <p className="tenue">
        {t(
          "Compri subito in un hub dove costa meno, porti la merce con la tua nave e la rivendi in un altro hub dove vale di più. Ti mostro cosa conviene caricare, quanto guadagni e quanto è sicura la rotta.",
        )}
      </p>

      <div className="filtri">
        <label>
          <span className="etichetta">{t('Partenza (compri)')}</span>
          <select
            value={imp.trasportoDa}
            onChange={(e) => {
              cambiaImpostazioni({ trasportoDa: Number(e.target.value) })
              setDaCorreggere(null)
            }}
          >
            {HUB.map((h, i) => (
              <option key={h.stazione} value={i}>
                {h.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={classeEtichetta('a')}>
            {t('Arrivo (vendi)')} {segnoErrore('a')}
          </span>
          <select
            id="trasporto-a"
            value={imp.trasportoA}
            aria-invalid={daCorreggere === 'a' || undefined}
            onChange={(e) => {
              cambiaImpostazioni({ trasportoA: Number(e.target.value) })
              setDaCorreggere(null)
            }}
          >
            {HUB.map((h, i) => (
              <option key={h.stazione} value={i}>
                {h.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={classeEtichetta('budget')}>
            {t('Budget per il viaggio (milioni ISK)')} {segnoErrore('budget')}
          </span>
          <input
            id="trasporto-budget"
            inputMode="decimal"
            value={budgetMilioni}
            aria-invalid={daCorreggere === 'budget' || undefined}
            onChange={(e) => {
              setBudgetMilioni(e.target.value)
              setDaCorreggere(null)
            }}
          />
        </label>
        <label>
          <span className={classeEtichetta('stiva')}>
            {t('Stiva della nave (m³)')} {segnoErrore('stiva')}
          </span>
          <input
            id="trasporto-stiva"
            inputMode="decimal"
            value={stivaTesto}
            aria-invalid={daCorreggere === 'stiva' || undefined}
            onChange={(e) => {
              setStivaTesto(e.target.value)
              setDaCorreggere(null)
            }}
          />
        </label>
      </div>

      <div className="scelta">
        <div>
          <span className="etichetta">{t('Come vendi a destinazione')}</span>
          <div className="segmenti" role="radiogroup" aria-label={t('Come vendi a destinazione')}>
            {(Object.keys(MODI) as ModoVendita[]).map((k) => (
              <button
                key={k}
                role="radio"
                aria-checked={imp.modoVendita === k}
                className={imp.modoVendita === k ? 'attiva' : ''}
                onClick={() => cambiaImpostazioni({ modoVendita: k })}
              >
                {MODI[k].etichetta()}
              </button>
            ))}
          </div>
          <p className="tenue piccolo">{MODI[imp.modoVendita].descrizione()}</p>
        </div>
      </div>

      <div className="filtri">
        <button className="primario" onClick={cerca} disabled={!tasse || avanzamento !== null}>
          {avanzamento ? t('Cerco…') : risultato ? t('Cerca di nuovo') : t('Cerca cosa trasportare')}
        </button>
      </div>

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

      {risultato && <Risultato r={risultato} da={da.nome} a={a.nome} daStazione={da.stazione} aStazione={a.stazione} />}
    </section>
  )
}

function Risultato({
  r,
  da,
  a,
  daStazione,
  aStazione,
}: {
  r: RisultatoTrasporto
  da: string
  a: string
  daStazione: number
  aStazione: number
}) {
  const salti = r.rotta?.salti ?? 0
  const c = r.carico
  return (
    <>
      {r.rotta && (
        <div className={`pannello rotta ${r.rotta.sistemiNonSicuri > 0 ? 'allarme' : ''}`}>
          <h3>{t('La rotta')}</h3>
          <p>
            {r.rotta.sistemiNonSicuri === 0
              ? tx('Da {da} a {a}: {salti}, tutti in alta sicurezza.', {
                  da: <b>{da}</b>,
                  a: <b>{a}</b>,
                  salti: <b>{t('{n} salti', { n: r.rotta.salti })}</b>,
                })
              : tx('Da {da} a {a}: {salti}, ma anche la rotta più sicura passa sotto 0,5 (sistemi pericolosi: {n}).', {
                  da: <b>{da}</b>,
                  a: <b>{a}</b>,
                  salti: <b>{t('{n} salti', { n: r.rotta.salti })}</b>,
                  n: <b>{r.rotta.sistemiNonSicuri}</b>,
                })}
          </p>
          {r.rotta.saltiPiuBreve < r.rotta.salti && r.rotta.nonSicuriPiuBreve > 0 && (
            <p className="tenue piccolo">
              {t(
                'La rotta più breve è di {n} salti ma passa in bassa sicurezza (sistemi pericolosi: {m}): nelle impostazioni del pilota automatico scegli «Prefer Safer».',
                { n: r.rotta.saltiPiuBreve, m: r.rotta.nonSicuriPiuBreve },
              )}
            </p>
          )}
          <div className="azioni">
            <Rotta destinazione={daStazione} nome={da} />
            <Rotta destinazione={aStazione} nome={a} />
          </div>
        </div>
      )}

      {r.viaggi.length === 0 ? (
        <p className="tenue">
          {t('Nessun trasporto conveniente tra questi due hub adesso. Prova un altro arrivo o l’altro modo di vendere.')}
        </p>
      ) : (
        <>
          <div className="pannello carico">
            <h3>{t('Carico consigliato per un viaggio')}</h3>
            <ul className="voci-carico">
              {c.voci.map((v) => (
                <li key={v.viaggio.typeId}>
                  <img src={iconaOggetto(v.viaggio.typeId, 32)} alt="" width={32} height={32} />
                  <span className="nome">{v.viaggio.nome}</span>
                  <span className="dati">
                    {formattaNumero(v.pezzi)} {t('pz')} · {metriCubi(v.m3)} · {milioni(v.costo)}
                  </span>
                  <span className="dati positivo">+{milioni(v.profitto)}</span>
                </li>
              ))}
            </ul>
            <div className="riepilogo">
              <div className="riquadro">
                <div className="etichetta">{t('Profitto stimato')}</div>
                <div className="valore">{milioni(c.profitto)}</div>
              </div>
              <div className="riquadro">
                <div className="etichetta">{t('Spendi')}</div>
                <div className="valore">{milioni(c.costo)}</div>
              </div>
              <div className="riquadro">
                <div className="etichetta">{t('Spazio usato')}</div>
                <div className="valore">{metriCubi(c.m3)}</div>
              </div>
              {salti > 0 && (
                <div className="riquadro">
                  <div className="etichetta">{t('Per ogni salto')}</div>
                  <div className="valore">{milioni(c.profitto / salti)}</div>
                </div>
              )}
            </div>
            {c.costo + c.profitto > TRASPORTO.valoreAttenzione && (
              <p className="segnale attenzione">
                <span aria-hidden="true">⚠️</span>{' '}
                <span className="visivamente-nascosto">{t('Attenzione:')} </span>
                {t(
                  'Il carico vale più di {valore}: anche in alta sicurezza qualcuno potrebbe attaccarti per prenderlo. Meglio dividerlo in più viaggi o usare una nave più robusta.',
                  { valore: milioni(TRASPORTO.valoreAttenzione) },
                )}
              </p>
            )}
            <ContoDelViaggio salti={salti} profitto={c.profitto} costo={c.costo} />
          </div>

          <h3>{t('I migliori oggetti, uno per uno')}</h3>
          <p className="tenue piccolo">
            {t('Ogni scheda considera tutto il budget e tutta la stiva per quell’oggetto da solo.')}
          </p>
          <ol className="elenco">
            {r.viaggi.map((v, i) => (
              <SchedaViaggio key={v.typeId} v={v} posizione={i + 1} salti={salti} />
            ))}
          </ol>
        </>
      )}

      <p className="tenue piccolo">
        {t(
          'Prezzi letti adesso: mentre viaggi possono cambiare, e gli ordini di acquisto possono sparire. Le tasse sono calcolate dalle tue skill; le standing non sono ancora considerate. Controlla sempre il mercato nel gioco prima di comprare.',
        )}
      </p>
    </>
  )
}

function SchedaViaggio({ v, posizione, salti }: { v: Viaggio; posizione: number; salti: number }) {
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const avvisa = (testo: string) => {
    setMessaggio(testo)
    setTimeout(() => setMessaggio(null), 6000)
  }
  const copia = async (testo: string, fatto: string) => {
    try {
      await navigator.clipboard.writeText(testo)
      avvisa(fatto)
    } catch {
      avvisa(t('Non riesco a copiare: scrivilo a mano'))
    }
  }
  const apri = async () => {
    try {
      await apriNelGioco(v.typeId)
      avvisa(testoFinestraInviata())
    } catch (e) {
      avvisa((e as Error).message)
    }
  }

  return (
    <li className={`occasione ${posizione === 1 ? 'la-migliore' : ''}`}>
      <div className="posizione" aria-hidden="true">
        {posizione}
      </div>
      <img src={iconaOggetto(v.typeId)} alt="" width={48} height={48} />
      <div className="ordine-corpo">
        <strong className="nome">{v.nome}</strong>
        <div className="profitto">
          {formattaIsk(v.profitto)} <span className="tenue piccolo">{t('di profitto in un viaggio')}</span>
        </div>
        <div className="ordine-riga dati">
          <span>{tx('Compra {n}', { n: <b>{formattaNumero(v.pezzi)} {t('pz')}</b> })}</span>
          <span>{tx('pagando al massimo {prezzo}', { prezzo: <b>{formattaIsk(v.prezzoMassimoAcquisto)}</b> })}</span>
          <span>
            {v.giorniPerVendere === null
              ? tx('vendi ad almeno {prezzo}', { prezzo: <b>{formattaIsk(v.prezzoVendita)}</b> })
              : tx('vendi a {prezzo}', { prezzo: <b>{formattaIsk(v.prezzoVendita)}</b> })}
          </span>
        </div>
        <div className="ordine-riga dati tenue">
          <span>{t('Margine netto {pct}', { pct: percentuale(v.margine) })}</span>
          <span>{t('Investi {isk}', { isk: milioni(v.costo) })}</span>
          <span>{metriCubi(v.pezzi * v.m3)}</span>
          {salti > 0 && <span>{t('{isk} per salto', { isk: milioni(v.profitto / salti) })}</span>}
          <span>{t('Quantità: {motivo}', { motivo: LIMITI[v.limite]() })}</span>
          <span>{t('Vendite a destinazione: {n} al giorno', { n: formattaNumero(Math.round(v.vendutiAlGiorno)) })}</span>
          {v.giorniPerVendere !== null && (
            <span>{t('Per vendere tutto: circa {n} giorni', { n: v.giorniPerVendere })}</span>
          )}
        </div>
        {v.avvisi.length > 0 && (
          <ul className="segnali">
            {v.avvisi.map((a) => (
              <li key={a} className="segnale attenzione">
                <span aria-hidden="true">⚠️</span> <span className="visivamente-nascosto">{t('Attenzione:')} </span>
                {a}
              </li>
            ))}
          </ul>
        )}
        <div className="azioni">
          <button onClick={apri}>{t('Apri nel gioco')}</button>
          <button
            className="primario"
            onClick={() =>
              copia(String(v.pezzi), t('Quantità copiata: incollala nel campo Quantity con Ctrl+V'))
            }
          >
            {t('Copia quantità')}
          </button>
          <button
            onClick={() =>
              copia(testoPerIlGioco(v.prezzoMassimoAcquisto), t('Prezzo massimo copiato: incollalo nel gioco con Ctrl+V'))
            }
          >
            {t('Copia prezzo massimo')}
          </button>
          <button
            onClick={() =>
              copia(testoPerIlGioco(v.prezzoVendita), t('Prezzo di vendita copiato: incollalo nel gioco con Ctrl+V'))
            }
          >
            {t('Copia prezzo vendita')}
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
