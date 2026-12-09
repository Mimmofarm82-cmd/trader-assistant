// «Mappa economica»: per un oggetto mostra da dove viene e a cosa serve, con i legami presi dai dati
// statici di CCP, e simula cosa succede ai margini di produzione se il suo prezzo cambia.
// Un legame è una dipendenza di produzione: non dice che i due prezzi si muovono insieme.
import { useEffect, useMemo, useRef, useState } from 'react'
import { MAPPA } from './config'
import type { Base } from './Industria'
import { formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { calcola, caricaRicette, indiciDiCosto, prezziDiRiferimento, prezziPerRicette, type Calcolo, type DatiIndustria } from './lib/industria'
import { locale, t } from './lib/lingua'
import { quantitaPossedute } from './lib/magazzino'
import {
  confrontaMargini,
  costruisciGrafo,
  perTipo,
  peso,
  prezziConVariazione,
  ricetteDaSimulare,
  sottografo,
  valoreRaffinato,
  variazioneValida,
  type ConfrontoMargine,
  type Grafo,
  type Legame,
  type TipoLegame,
} from './lib/mappaEconomica'
import { caricaMinerale, prezziMinerale, resa, type DatiMinerale, type Roccia } from './lib/minerale'

const percento = (n: number) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(n)
const percentoSegno = (n: number) =>
  new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format(n)

const NOME_TIPO: Record<TipoLegame, () => string> = {
  produzione: () => t('Produzione'),
  invenzione: () => t('Invenzione (T2)'),
  raffinazione: () => t('Raffinazione'),
  compressione: () => t('Compressione'),
}
// Ogni tipo ha anche un tratto diverso nello schema: il colore non è l'unica differenza
const TRATTO: Record<TipoLegame, string | undefined> = {
  produzione: undefined,
  invenzione: '8 5',
  raffinazione: '2 4',
  compressione: '10 4 2 4',
}

interface Dati {
  grafo: Grafo
  industria: DatiIndustria
  minerale: DatiMinerale
  nomi: Record<number, string>
  rocce: Map<number, Roccia>
}

interface Simulazione {
  id: number
  variazione: number
  margini: ConfrontoMargine[]
  rocce: { roccia: Roccia; resa: number; prima: number; dopo: number }[]
  prezzoMancante: boolean
  ricetteTotali: number
  quando: Date
}

export default function MappaEconomica({ b, characterId }: { b: Base; characterId: number }) {
  const imp = useImpostazioni()
  const [dati, setDati] = useState<Dati | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [testo, setTesto] = useState('')
  const [daCorreggere, setDaCorreggere] = useState(false)
  const [schema, setSchema] = useState(() => window.matchMedia?.('(min-width: 700px)').matches ?? true)
  const [tutti, setTutti] = useState<Set<string>>(new Set())
  const [posseduti, setPosseduti] = useState<Map<number, number> | null | 'senza-permesso'>(null)

  useEffect(() => {
    let vivo = true
    Promise.all([caricaRicette(), caricaMinerale()])
      .then(([industria, minerale]) => {
        if (!vivo) return
        const nomi = { ...minerale.nomi, ...industria.nomi } as Record<number, string>
        minerale.rocce.forEach((r) => (nomi[r.id] = nomi[r.id] ?? r.nome))
        setDati({
          grafo: costruisciGrafo(industria.ricette, minerale.rocce, [industria.versione, minerale.versione]),
          industria,
          minerale,
          nomi,
          rocce: new Map(minerale.rocce.map((r) => [r.id, r])),
        })
      })
      .catch((e: Error) => vivo && setErrore(e.message))
    return () => {
      vivo = false
    }
  }, [])

  // Quanti pezzi hai: una lettura sola, condivisa con tutta la pagina
  useEffect(() => {
    const p = quantitaPossedute(characterId)
    if (!p) return setPosseduti('senza-permesso')
    let vivo = true
    p.then((m) => vivo && setPosseduti(m)).catch(() => vivo && setPosseduti(null))
    return () => {
      vivo = false
    }
  }, [characterId])

  const perNome = useMemo(() => {
    const m = new Map<string, number>()
    if (dati) for (const id of new Set([...dati.grafo.usi.keys(), ...dati.grafo.origini.keys()])) {
      const n = dati.nomi[id]
      if (n) m.set(n.toLowerCase(), id)
    }
    return m
  }, [dati])

  const centro = imp.oggettoMappa
  useEffect(() => {
    if (dati && centro) setTesto(dati.nomi[centro] ?? '')
  }, [dati, centro])

  const nome = (id: number) => dati?.nomi[id] ?? t('Oggetto {id}', { id })
  const vai = (id: number) => {
    setTutti(new Set())
    setDaCorreggere(false)
    cambiaImpostazioni({ oggettoMappa: id })
  }
  const cerca = () => {
    const id = perNome.get(testo.trim().toLowerCase())
    if (!id) {
      setDaCorreggere(true)
      document.getElementById('mappa-oggetto')?.focus()
      return
    }
    vai(id)
  }

  const sg = dati && centro ? sottografo(dati.grafo, centro) : null

  return (
    <div className="mappa-economica">
      <h2>{t('Mappa economica')}</h2>
      <p className="tenue">
        {t('Scegli un materiale o un prodotto: vedi da dove viene, a cosa serve e cosa succede ai margini di produzione se il suo prezzo cambia. I legami vengono dai dati statici di CCP.')}
      </p>
      <div className="filtri">
        <label>
          <span className={`etichetta ${daCorreggere ? 'da-correggere' : ''}`}>
            {t('Oggetto')} {daCorreggere && <em>{t('da correggere')}</em>}
          </span>
          <input
            id="mappa-oggetto"
            list="mappa-oggetti"
            placeholder={t('es. Tritanium')}
            value={testo}
            aria-invalid={daCorreggere || undefined}
            onChange={(e) => {
              setTesto(e.target.value)
              setDaCorreggere(false)
            }}
            onKeyDown={(e) => e.key === 'Enter' && cerca()}
          />
          <datalist id="mappa-oggetti">
            {[...perNome.entries()].slice(0, 5000).map(([, id]) => (
              <option key={id} value={dati?.nomi[id]} />
            ))}
          </datalist>
        </label>
        <button className="primario" onClick={cerca} disabled={!dati}>
          {dati ? t('Mostra') : t('Carico i dati…')}
        </button>
      </div>
      {daCorreggere && (
        <div className="errore" role="alert">
          {t('Non trovo «{nome}» nella mappa. Scegli un nome dall’elenco.', { nome: testo })}
        </div>
      )}
      {(errore || b.errore) && (
        <div className="errore" role="alert">
          {errore ?? b.errore}
        </div>
      )}
      {dati && (
        <p className="tenue piccolo">
          {t('Dati statici di CCP del {data}. La mappa copre produzione T1 e T2, invenzione, raffinazione e compressione delle rocce; non copre ancora reazioni, pianeti e riciclo dei moduli.', {
            data: dataVersione(dati.industria.versione),
          })}
        </p>
      )}

      {dati && sg && (
        <>
          <div className="mappa-centro">
            <img src={iconaOggetto(sg.centro)} alt="" width={48} height={48} />
            <div>
              <strong className="nome">{nome(sg.centro)}</strong>
              <div className="tenue piccolo">
                {posseduti === 'senza-permesso'
                  ? t('Quanti ne hai: serve il permesso di leggere gli asset (rifai il login).')
                  : posseduti === null
                    ? t('Quanti ne hai: lettura in corso o non riuscita.')
                    : t('Ne hai {n} pz (asset di CCP, montati esclusi).', { n: formattaNumero(posseduti.get(sg.centro) ?? 0) })}
              </div>
            </div>
          </div>
          {sg.usi.length === 0 && sg.origini.length === 0 && (
            <p className="tenue">
              ⚠{' '}
              {t('Nessun legame nei dati che il programma conosce: può essere un oggetto che si trova solo nello spazio o che viene da attività non coperte (reazioni, pianeti, riciclo).')}
            </p>
          )}

          <div className="segmenti" role="radiogroup" aria-label={t('Vista')}>
            <button role="radio" aria-checked={schema} className={schema ? 'attiva' : ''} onClick={() => setSchema(true)}>
              {t('Schema ed elenco')}
            </button>
            <button role="radio" aria-checked={!schema} className={!schema ? 'attiva' : ''} onClick={() => setSchema(false)}>
              {t('Solo elenco')}
            </button>
          </div>
          {schema && <Schema centro={sg.centro} usi={sg.usi} origini={sg.origini} nome={nome} vai={vai} />}

          <div className="mappa-colonne">
            <Gruppi
              titolo={t('Da dove viene')}
              legami={sg.origini}
              verso="origine"
              dati={dati}
              b={b}
              nome={nome}
              vai={vai}
              tutti={tutti}
              setTutti={setTutti}
            />
            <Gruppi
              titolo={t('A cosa serve')}
              legami={sg.usi}
              verso="uso"
              dati={dati}
              b={b}
              nome={nome}
              vai={vai}
              tutti={tutti}
              setTutti={setTutti}
            />
          </div>

          <Simula key={sg.centro} id={sg.centro} dati={dati} b={b} nome={nome} />
        </>
      )}
    </div>
  )
}

function dataVersione(v: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(v)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(locale) : v
}

function Gruppi(props: {
  titolo: string
  legami: Legame[]
  verso: 'uso' | 'origine'
  dati: Dati
  b: Base
  nome: (id: number) => string
  vai: (id: number) => void
  tutti: Set<string>
  setTutti: (s: Set<string>) => void
}) {
  const { titolo, legami, verso, dati, b, nome, vai, tutti, setTutti } = props
  const gruppi = perTipo(legami)
  return (
    <section className="mappa-gruppi">
      <h3>{titolo}</h3>
      {gruppi.size === 0 && <p className="tenue piccolo">{t('Niente nei dati conosciuti.')}</p>}
      {[...gruppi.entries()].map(([tipo, elenco]) => {
        const chiave = `${verso}:${tipo}`
        const visibili = tutti.has(chiave) ? elenco : elenco.slice(0, MAPPA.legamiVisibili)
        return (
          <div key={tipo}>
            <h4>
              {NOME_TIPO[tipo]()} <span className="tenue piccolo">({formattaNumero(elenco.length)})</span>
            </h4>
            <ul className="mappa-elenco">
              {visibili.map((l, i) => {
                const altro = verso === 'uso' ? l.a : l.da
                return (
                  <li key={`${altro}:${l.blueprint ?? ''}:${i}`}>
                    <button className="collegamento" onClick={() => vai(altro)}>
                      {nome(altro)}
                    </button>{' '}
                    <span className="tenue piccolo">{descrivi(l, verso, dati, b, nome)}</span>
                  </li>
                )
              })}
            </ul>
            {elenco.length > visibili.length && (
              <button onClick={() => setTutti(new Set([...tutti, chiave]))}>
                {t('Mostra tutti ({n})', { n: formattaNumero(elenco.length) })}
              </button>
            )}
          </div>
        )
      })}
    </section>
  )
}

function descrivi(l: Legame, verso: 'uso' | 'origine', dati: Dati, b: Base, nome: (id: number) => string): string {
  switch (l.tipo) {
    case 'produzione':
      return t('{q} {m} per run, che fa {n} pz di {p}', {
        q: formattaNumero(l.quantita),
        m: nome(l.da),
        n: formattaNumero(l.resa),
        p: nome(l.a),
      })
    case 'invenzione':
      return t('{q} {m} per tentativo di invenzione', { q: formattaNumero(l.quantita), m: nome(l.da) })
    case 'compressione':
      return verso === 'uso' ? t('si comprime 1 a 1') : t('si ottiene comprimendo la roccia grezza')
    case 'raffinazione': {
      const roccia = dati.rocce.get(l.da)
      const mia = roccia ? resa(b.skill, roccia, b.imp.resaBaseRaffinazione) : null
      const base = t('{q} {m} ogni {p} pz di roccia al 100% teorico', {
        q: formattaNumero(l.resa),
        m: nome(l.a),
        p: formattaNumero(l.quantita),
      })
      return mia === null
        ? base
        : `${base}; ${t('con la tua resa stimata ({r}): {n}', { r: percento(mia), n: formattaNumero(Math.floor(l.resa * mia)) })}`
    }
  }
}

/** Schema disegnato: a sinistra da dove viene, a destra a cosa serve. L'elenco sotto dice tutto per esteso. */
function Schema(props: { centro: number; usi: Legame[]; origini: Legame[]; nome: (id: number) => string; vai: (id: number) => void }) {
  const { centro, nome, vai } = props
  const unici = (l: Legame[], lato: 'da' | 'a') => {
    const visti = new Map<number, Legame>()
    for (const x of [...l].sort((a, b) => peso(b) - peso(a))) if (!visti.has(x[lato])) visti.set(x[lato], x)
    return [...visti.values()]
  }
  const sinistra = unici(props.origini, 'da')
  const destra = unici(props.usi, 'a')
  const s = sinistra.slice(0, MAPPA.nodiSchema)
  const d = destra.slice(0, MAPPA.nodiSchema)
  const righe = Math.max(1, s.length, d.length)
  const H = 52
  const alto = righe * H + 20
  const cy = alto / 2
  const corto = (n: string) => (n.length > 24 ? n.slice(0, 23) + '…' : n)
  const nodo = (id: number, x: number, y: number, l: Legame | null, w = 200) => (
    <g
      key={`${x}:${id}`}
      role={l ? 'button' : undefined}
      tabIndex={l ? 0 : undefined}
      aria-label={l ? `${nome(id)} (${NOME_TIPO[l.tipo]()})` : undefined}
      className={l ? 'mappa-nodo' : 'mappa-nodo centro'}
      onClick={l ? () => vai(id) : undefined}
      onKeyDown={l ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), vai(id)) : undefined}
    >
      <rect x={x} y={y - 22} width={w} height={44} rx={6} />
      <text x={x + 10} y={y - 3}>
        {corto(nome(id))}
      </text>
      {l && (
        <text x={x + 10} y={y + 14} className="tenue">
          {NOME_TIPO[l.tipo]()}
        </text>
      )}
    </g>
  )
  const yDi = (i: number, n: number) => cy + (i - (n - 1) / 2) * H
  return (
    <figure className="mappa-schema">
      <svg viewBox={`0 0 720 ${alto}`} role="group" aria-label={t('Schema dei legami di {nome}', { nome: nome(centro) })}>
        {s.map((l, i) => (
          <line key={'ls' + i} x1={220} y1={yDi(i, s.length)} x2={260} y2={cy} strokeDasharray={TRATTO[l.tipo]} />
        ))}
        {d.map((l, i) => (
          <line key={'ld' + i} x1={460} y1={cy} x2={500} y2={yDi(i, d.length)} strokeDasharray={TRATTO[l.tipo]} />
        ))}
        {s.map((l, i) => nodo(l.da, 20, yDi(i, s.length), l))}
        {nodo(centro, 260, cy, null)}
        {d.map((l, i) => nodo(l.a, 500, yDi(i, d.length), l))}
      </svg>
      <figcaption className="tenue piccolo">
        {t('A sinistra da dove viene, a destra a cosa serve (al massimo {n} per lato, per quantità). Tratti: continuo produzione, a trattini invenzione, a puntini raffinazione, misto compressione. Tocca un riquadro per spostare il centro.', {
          n: MAPPA.nodiSchema,
        })}
        {(sinistra.length > s.length || destra.length > d.length) && ' ' + t('Gli altri sono nell’elenco qui sotto.')}
      </figcaption>
    </figure>
  )
}

function Simula({ id, dati, b, nome }: { id: number; dati: Dati; b: Base; nome: (id: number) => string }) {
  const { imp } = b
  const [testo, setTesto] = useState('10')
  const [esito, setEsito] = useState<Simulazione | null>(null)
  const [inCorso, setInCorso] = useState(false)
  const [errore, setErrore] = useState<string | null>(null)
  const richiesta = useRef(0) // solo l'ultima richiesta può scrivere il risultato
  const v = Number(testo.trim().replace(',', '.')) / 100
  const ok = testo.trim() !== '' && variazioneValida(v) && v !== 0

  const ricette = useMemo(() => ricetteDaSimulare(dati.grafo, dati.industria.perProdotto, id, MAPPA.ricetteSimulate), [dati, id])
  const ricetteTotali = useMemo(
    () => new Set(sottografo(dati.grafo, id).usi.filter((l) => l.tipo === 'produzione' || l.tipo === 'invenzione').map((l) => l.a)).size,
    [dati, id],
  )
  const rocce = useMemo(
    () =>
      sottografo(dati.grafo, id)
        .origini.filter((l) => l.tipo === 'raffinazione')
        .map((l) => dati.rocce.get(l.da)!)
        .filter((r) => r && !r.compressa),
    [dati, id],
  )
  if (ricette.length === 0 && rocce.length === 0) return null

  const simula = async () => {
    if (!ok || !b.tasse) return
    const mia = ++richiesta.current
    setInCorso(true)
    setErrore(null)
    try {
      const margini: ConfrontoMargine[] = []
      let prezzoMancante = false
      if (ricette.length) {
        const [prezzi, adjusted, indici] = await Promise.all([prezziPerRicette(b.hub, ricette), prezziDiRiferimento(), indiciDiCosto(b.sistema)])
        prezzoMancante = !prezzi[String(id)]
        const nuovi = prezziConVariazione(prezzi, id, v)
        const par = {
          run: 1,
          me: imp.me,
          te: imp.te,
          decryptor: imp.decryptor,
          alpha: b.alpha,
          indici,
          modoVendita: imp.venditaIndustria,
          tasse: b.tasse,
          skill: b.skill,
          miei: b.miei,
        }
        const m = (c: Calcolo) => ({ profitto: c.profitto, margine: c.margine, costo: c.costo, incompleto: c.prezziMancanti || !c.datiCompleti })
        margini.push(
          ...confrontaMargini(
            ricette.map((r) => {
              const prima = calcola(r, par, prezzi, adjusted)
              const dopo = calcola(r, par, nuovi, adjusted)
              // quota del materiale nel costo: quanto si muove il costo diviso la variazione del prezzo
              return { prodotto: r.prodotto, prima: m(prima), dopo: m(dopo), costoMateriale: Math.abs((dopo.costo - prima.costo) / v) }
            }),
          ),
        )
      }
      const righeRocce: Simulazione['rocce'] = []
      if (rocce.length) {
        const ids = [...new Set(rocce.flatMap((r) => r.materiali.map((x) => x.id)))]
        const p = await prezziMinerale(b.hub, ids, 'subito')
        if (!p.has(id)) prezzoMancante = true
        for (const r of rocce) {
          const q = resa(b.skill, r, imp.resaBaseRaffinazione)
          const prima = valoreRaffinato(r, q, (x) => p.get(x))
          const dopo = valoreRaffinato(r, q, (x) => (x === id ? (p.get(x) ?? 0) * (1 + v) || undefined : p.get(x)))
          if (prima !== null && dopo !== null) righeRocce.push({ roccia: r, resa: q, prima, dopo })
        }
        righeRocce.sort((a, b2) => Math.abs(b2.dopo / b2.prima - 1) - Math.abs(a.dopo / a.prima - 1))
      }
      if (mia !== richiesta.current) return // nel frattempo è partita un'altra simulazione
      setEsito({ id, variazione: v, margini, rocce: righeRocce, prezzoMancante, ricetteTotali, quando: new Date() })
    } catch (e) {
      if (mia === richiesta.current) setErrore((e as Error).message)
    } finally {
      if (mia === richiesta.current) setInCorso(false)
    }
  }

  return (
    <section className="pannello blocco mappa-simula">
      <h3>{t('E se il prezzo di {nome} cambia? (simulazione)', { nome: nome(id) })}</h3>
      <div className="campi-libera">
        <label>
          <span className={`etichetta ${ok ? '' : 'da-correggere'}`}>
            {t('Variazione del prezzo (%, da −90 a +500)')} {!ok && <em>{t('da correggere')}</em>}
          </span>
          <input inputMode="decimal" value={testo} aria-invalid={!ok || undefined} onChange={(e) => setTesto(e.target.value)} />
        </label>
        <button className="primario" onClick={simula} disabled={!ok || !b.tasse || inCorso}>
          {inCorso ? t('Calcolo…') : t('Ricalcola i margini')}
        </button>
      </div>
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {esito && (
        <>
          <ul className="piccolo voci-conto tenue">
            <li>
              {t('Ipotesi: cambia solo il prezzo di {nome} ({v}); prodotti e altri materiali restano ai prezzi letti adesso a {hub}. Calcolato alle {ora}.', {
                nome: nome(esito.id),
                v: percentoSegno(esito.variazione),
                hub: b.hub.nome,
                ora: esito.quando.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
              })}
            </li>
            <li>
              {t('Produzione: 1 run, ME {me} e TE {te} come nel calcolatore, tasse e skill del personaggio, vendita come scelta nell’industria.', {
                me: imp.me,
                te: imp.te,
              })}
            </li>
            <li>
              {t('Un legame di produzione non vuol dire che i due prezzi si muovano insieme: il prezzo del prodotto qui non cambia.')}
            </li>
          </ul>
          {esito.prezzoMancante && (
            <p className="negativo piccolo">⚠ {t('Manca il prezzo di questo oggetto a {hub}: la variazione non si può applicare.', { hub: b.hub.nome })}</p>
          )}
          {esito.margini.length > 0 && (
            <div className="tabella-scorre">
              <table className="tabella-minerale">
                <caption className="tenue piccolo">
                  {esito.ricetteTotali > esito.margini.length
                    ? t('Le {n} produzioni dove entra di più, su {tot}: dalla più colpita.', {
                        n: esito.margini.length,
                        tot: formattaNumero(esito.ricetteTotali),
                      })
                    : t('Dalla produzione più colpita.')}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{t('Prodotto')}</th>
                    <th scope="col">{t('Peso nel costo')}</th>
                    <th scope="col">{t('Profitto per run, adesso')}</th>
                    <th scope="col">{t('Nella simulazione')}</th>
                    <th scope="col">{t('Differenza')}</th>
                    <th scope="col">{t('Margine')}</th>
                  </tr>
                </thead>
                <tbody>
                  {esito.margini.map((m) => (
                    <tr key={m.prodotto}>
                      <th scope="row">
                        {nome(m.prodotto)}
                        {(m.prima.incompleto || m.dopo.incompleto) && <div className="tenue piccolo">⚠ {t('prezzi mancanti: calcolo incompleto')}</div>}
                      </th>
                      <td>{percento(m.peso)}</td>
                      <td className={m.prima.profitto >= 0 ? 'positivo' : 'negativo'}>{formattaIsk(m.prima.profitto)}</td>
                      <td className={m.dopo.profitto >= 0 ? 'positivo' : 'negativo'}>{formattaIsk(m.dopo.profitto)}</td>
                      <td className={m.differenza >= 0 ? 'positivo' : 'negativo'}>{formattaIsk(m.differenza)}</td>
                      <td>
                        {percento(m.prima.margine)} → {percento(m.dopo.margine)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {esito.rocce.length > 0 && (
            <div className="tabella-scorre">
              <table className="tabella-minerale">
                <caption className="tenue piccolo">
                  {t('Rocce che danno questo materiale: valore dei materiali raffinati per pezzo, con la tua resa stimata (skill del personaggio, senza impianti) e vendendo subito.')}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{t('Roccia')}</th>
                    <th scope="col">{t('Resa')}</th>
                    <th scope="col">{t('Adesso')}</th>
                    <th scope="col">{t('Nella simulazione')}</th>
                    <th scope="col">{t('Differenza')}</th>
                  </tr>
                </thead>
                <tbody>
                  {esito.rocce.map((r) => (
                    <tr key={r.roccia.id}>
                      <th scope="row">{r.roccia.nome}</th>
                      <td>{percento(r.resa)}</td>
                      <td>{formattaIsk(r.prima)}</td>
                      <td>{formattaIsk(r.dopo)}</td>
                      <td>{percentoSegno(r.dopo / r.prima - 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}
