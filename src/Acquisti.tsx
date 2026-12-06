// Scheda «Acquisti» (menu Ordini): quello che hai comprato con i tuoi ordini di acquisto.
// 1. Riempiti oggi: gli ordini che si sono riempiti, i nuovi in evidenza.
// 2. Da rivendere: la merce arrivata e non ancora rimessa in vendita, con prezzo e guadagno previsto.
// 3. Acquisti fatti: lo storico dalle transazioni del portafoglio (CCP ne tiene 30 giorni,
//    il programma le conserva in questo browser).
import { useCallback, useEffect, useState } from 'react'
import Rotta from './Rotta'
import SchedaVendita, { useOrdiniLiberi } from './SchedaVendita'
import { testoPerIlGioco } from './lib/prezzi'
import { esiPost, formattaBreve, formattaIsk, formattaNumero } from './lib/esi'
import { locale, t } from './lib/lingua'
import { aggiornaStorico, type Transazione } from './lib/profitti'
import {
  segnaRivenduto,
  segnaVistiRiempimenti,
  useAcquisti,
  vistiFinoA,
  type DaRivendere,
  type Riempimento,
} from './lib/rivendere'
import { tasseDelPersonaggio, type Tasse } from './lib/tasse'

const senzaIsk = (n: number) => formattaIsk(n).replace(' ISK', '')
const ora = (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
const giornoEOra = (ms: number) =>
  new Date(ms).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const inizioDiOggi = () => {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export default function Acquisti({ characterId, attiva }: { characterId: number; attiva: boolean }) {
  const { daRivendere, riempimenti } = useAcquisti()
  // Quelli arrivati dopo l'ultima visita restano «nuovi» finché la scheda è aperta
  const [visti] = useState(vistiFinoA)
  useEffect(() => {
    if (attiva) segnaVistiRiempimenti()
  }, [attiva, riempimenti.length])

  const oggi = riempimenti.filter((r) => r.quando >= inizioDiOggi())

  return (
    <section className="acquisti">
      <h2>{t('I tuoi acquisti')}</h2>
      <p className="tenue piccolo">
        {t(
          'Il programma controlla i tuoi ordini di acquisto ogni 5 minuti: quando si riempiono li trovi qui, pronti da rivendere. Comprare e vendere lo fai sempre tu, nel gioco.',
        )}
      </p>

      <div className="pannello blocco">
        <h3>📥 {t('Riempiti oggi')}</h3>
        {oggi.length === 0 ? (
          <p className="tenue piccolo">
            {t('Oggi non si è ancora riempito nessun ordine di acquisto (da quando il programma è aperto).')}
          </p>
        ) : (
          <>
            <p className="piccolo">
              {(() => {
                const v = {
                  n: oggi.length,
                  pezzi: formattaNumero(oggi.reduce((s, r) => s + r.pezzi, 0)),
                  isk: formattaBreve(oggi.reduce((s, r) => s + r.pezzi * r.prezzo, 0)),
                }
                return oggi.length === 1
                  ? t('1 riempimento, {pezzi} pezzi, {isk} ISK spesi.', v)
                  : t('{n} riempimenti, {pezzi} pezzi, {isk} ISK spesi.', v)
              })()}
            </p>
            <ul className="elenco-acquisti">
              {oggi.map((r) => (
                <RigaRiempimento key={`${r.ordineId}-${r.quando}`} r={r} nuovo={r.quando > visti} />
              ))}
            </ul>
          </>
        )}
      </div>

      <DaRivendereElenco characterId={characterId} lista={daRivendere} />

      <AcquistiFatti characterId={characterId} attiva={attiva} />
    </section>
  )
}

function RigaRiempimento({ r, nuovo }: { r: Riempimento; nuovo: boolean }) {
  return (
    <li className={nuovo ? 'nuovo' : ''}>
      <div className="ea-testa">
        <strong>{r.nome}</strong>
        <span className="tenue piccolo">
          {nuovo && <span className="badge">{t('Nuovo')}</span>} {ora(r.quando)}
        </span>
      </div>
      <div className="piccolo">
        {t('{pezzi} pezzi a {prezzo} ISK = {totale} ISK', {
          pezzi: formattaNumero(r.pezzi),
          prezzo: senzaIsk(r.prezzo),
          totale: formattaBreve(r.pezzi * r.prezzo),
        })}
        {' · '}
        <span className={r.completo ? 'stato-ok' : 'tenue'}>
          {r.completo ? '✔ ' + t('ordine completato') : '◐ ' + t('in parte')}
        </span>
      </div>
      <div className="tenue piccolo">{r.luogo}</div>
    </li>
  )
}

function DaRivendereElenco({ characterId, lista }: { characterId: number; lista: DaRivendere[] }) {
  const [tasse, setTasse] = useState<Map<number, Tasse>>(new Map())
  const ordiniLiberi = useOrdiniLiberi(characterId)
  useEffect(() => {
    const luoghi = [...new Set(lista.map((x) => x.luogoId))].filter((l) => !tasse.has(l))
    if (!luoghi.length) return
    Promise.all(luoghi.map(async (l) => [l, await tasseDelPersonaggio(characterId, l)] as const))
      .then((r) => setTasse((prec) => new Map([...prec, ...r])))
      .catch(() => {}) // senza tasse mostro il guadagno lordo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [characterId, lista])

  return (
    <div className="pannello blocco">
      <h3>📦 {t('Da rivendere')}</h3>
      {lista.length === 0 ? (
        <p className="tenue piccolo">{t('Niente da rivendere: tutto quello che hai comprato è già in vendita.')}</p>
      ) : (
        <ul className="elenco-acquisti">
          {lista.map((x) => (
            <RigaDaRivendere key={x.id} x={x} tasse={tasse.get(x.luogoId)} ordiniLiberi={ordiniLiberi} />
          ))}
        </ul>
      )}
    </div>
  )
}

function RigaDaRivendere({
  x,
  tasse,
  ordiniLiberi,
}: {
  x: DaRivendere
  tasse?: Tasse
  ordiniLiberi: { liberi: number; massimi: number } | null
}) {
  return (
    <li>
      <div className="ea-testa">
        <strong>
          {formattaNumero(x.pezzi)} × {x.nome}
        </strong>
        <span className="tenue piccolo">{giornoEOra(x.quando)}</span>
      </div>
      <div className="piccolo">
        {t('Comprati a {prezzo} ISK a {luogo}.', { prezzo: senzaIsk(x.prezzoAcquisto), luogo: x.luogo })}{' '}
        {x.prezzoVendita === null
          ? t('Lì non vende nessuno: scegli tu il prezzo.')
          : t('Prezzo consigliato: {prezzo} ISK (appena sotto il più economico).', { prezzo: senzaIsk(x.prezzoVendita) })}
      </div>
      <PreparaVendita x={x} />
      <SchedaVendita
        d={{
          typeId: x.typeId,
          nome: x.nome,
          luogo: x.luogo,
          regioneId: x.regioneId,
          pezzi: x.pezzi,
          prezzoConsigliato: x.prezzoVendita,
          prezzoAcquisto: x.prezzoAcquisto,
        }}
        tasse={tasse}
        ordiniLiberi={ordiniLiberi}
      />
      <div className="azioni">
        <button className="ok" onClick={() => segnaRivenduto(x.id)}>
          ✔ {t('L’ho messo in vendita')}
        </button>
      </div>
    </li>
  )
}

/**
 * «Prepara la vendita»: CCP non permette di aprire l'inventario da fuori, quindi il programma fa
 * quello che può (rotta fino alla stazione d'acquisto, prezzo copiato) e ti dice i passi nel gioco.
 */
function PreparaVendita({ x }: { x: DaRivendere }) {
  const [aperta, setAperta] = useState(false)
  const [copiato, setCopiato] = useState<boolean | null>(null)
  const prepara = async () => {
    setAperta(true)
    if (x.prezzoVendita === null) return setCopiato(null)
    try {
      await navigator.clipboard.writeText(testoPerIlGioco(x.prezzoVendita))
      setCopiato(true)
    } catch {
      setCopiato(false)
    }
  }
  return (
    <div className="prepara-vendita">
      <button className="primario" onClick={prepara} aria-expanded={aperta}>
        {t('Prepara la vendita')}
      </button>
      {aperta && (
        <div className="piccolo">
          {copiato === true && <p role="status">{t('Prezzo copiato: {prezzo} ISK.', { prezzo: senzaIsk(x.prezzoVendita ?? 0) })}</p>}
          {copiato === false && <p role="status">{t('Non riesco a copiare: scrivi il prezzo a mano.')}</p>}
          <ol>
            <li>
              {t('Se non sei a {luogo}, imposta la rotta e vola lì:', { luogo: x.luogo })}{' '}
              <Rotta destinazione={x.luogoId} nome={x.luogo} />
            </li>
            <li>{t('Apri l’inventario della stazione (Item hangar) e cerca {nome}.', { nome: x.nome })}</li>
            <li>{t('Tasto destro sull’oggetto → «Sell This Item», poi «Advanced» in basso.')}</li>
            <li>
              {x.prezzoVendita === null || copiato !== true
                ? t('Scrivi il prezzo e la quantità ({pezzi}), poi conferma.', { pezzi: formattaNumero(x.pezzi) })
                : t('Nel campo del prezzo premi Ctrl+V, controlla la quantità ({pezzi}) e conferma.', { pezzi: formattaNumero(x.pezzi) })}
            </li>
          </ol>
          <p className="tenue">
            {t('CCP non permette ai programmi di aprire l’inventario: questi passi li fai tu nel gioco.')}
          </p>
        </div>
      )}
    </div>
  )
}

const PERIODI = [
  { giorni: 1, etichetta: () => t('Oggi') },
  { giorni: 7, etichetta: () => t('7 giorni') },
  { giorni: 30, etichetta: () => t('30 giorni') },
  { giorni: null, etichetta: () => t('Tutti') },
] as const

const nomiOggetti = new Map<number, string>()

function AcquistiFatti({ characterId, attiva }: { characterId: number; attiva: boolean }) {
  const [transazioni, setTransazioni] = useState<Transazione[] | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [caricamento, setCaricamento] = useState(false)
  const [giorni, setGiorni] = useState<number | null>(7)
  const [tutti, setTutti] = useState(false)

  const carica = useCallback(async () => {
    setCaricamento(true)
    try {
      const acquisti = (await aggiornaStorico(characterId)).transazioni.filter((x) => x.is_buy)
      const mancano = [...new Set(acquisti.map((x) => x.type_id))].filter((id) => !nomiOggetti.has(id))
      for (let i = 0; i < mancano.length; i += 900) {
        const r = await esiPost<{ id: number; name: string }[]>('/universe/names', mancano.slice(i, i + 900))
        r.forEach((n) => nomiOggetti.set(n.id, n.name))
      }
      setTransazioni(acquisti)
      setErrore(null)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCaricamento(false)
    }
  }, [characterId])

  // Si carica quando apri la scheda (le transazioni non servono altrove)
  useEffect(() => {
    if (attiva) carica()
  }, [attiva, carica])

  const limite = giorni === null ? 0 : giorni === 1 ? inizioDiOggi() : Date.now() - giorni * 86_400_000
  const nelPeriodo = (transazioni ?? []).filter((x) => Date.parse(x.date) >= limite)
  const mostrati = tutti ? nelPeriodo : nelPeriodo.slice(0, 50)

  return (
    <div className="pannello blocco">
      <div className="ordini-testata">
        <h3>🧾 {t('Acquisti fatti')}</h3>
        <button onClick={carica} disabled={caricamento}>
          {caricamento ? t('Aggiorno…') : t('Aggiorna')}
        </button>
      </div>
      <p className="tenue piccolo">
        {t('Dalle transazioni del portafoglio: ordini di acquisto riempiti e acquisti fatti subito dal mercato.')}
      </p>
      <div className="segmenti" role="radiogroup" aria-label={t('Periodo')}>
        {PERIODI.map((p) => (
          <button
            key={p.giorni ?? 'tutti'}
            role="radio"
            aria-checked={giorni === p.giorni}
            className={giorni === p.giorni ? 'attiva' : ''}
            onClick={() => {
              setGiorni(p.giorni)
              setTutti(false)
            }}
          >
            {p.etichetta()}
          </button>
        ))}
      </div>
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {transazioni === null ? (
        !errore && <p className="tenue piccolo">{t('Carico le transazioni…')}</p>
      ) : nelPeriodo.length === 0 ? (
        <p className="tenue piccolo">{t('Nessun acquisto in questo periodo.')}</p>
      ) : (
        <>
          <div className="riepilogo">
            <div className="riquadro">
              <div className="etichetta">{t('Acquisti')}</div>
              <div className="valore">{formattaNumero(nelPeriodo.length)}</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('Pezzi')}</div>
              <div className="valore">{formattaNumero(nelPeriodo.reduce((s, x) => s + x.quantity, 0))}</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('Spesi')}</div>
              <div className="valore isk-piccolo">
                {formattaIsk(nelPeriodo.reduce((s, x) => s + x.quantity * x.unit_price, 0))}
              </div>
            </div>
          </div>
          <ul className="elenco-acquisti">
            {mostrati.map((x) => (
              <li key={x.transaction_id}>
                <div className="ea-testa">
                  <strong>{nomiOggetti.get(x.type_id) ?? `#${x.type_id}`}</strong>
                  <span className="tenue piccolo">{giornoEOra(Date.parse(x.date))}</span>
                </div>
                <div className="piccolo">
                  {t('{pezzi} pezzi a {prezzo} ISK = {totale} ISK', {
                    pezzi: formattaNumero(x.quantity),
                    prezzo: senzaIsk(x.unit_price),
                    totale: formattaBreve(x.quantity * x.unit_price),
                  })}
                </div>
              </li>
            ))}
          </ul>
          {!tutti && nelPeriodo.length > mostrati.length && (
            <button onClick={() => setTutti(true)}>
              {t('Mostra tutti ({n})', { n: formattaNumero(nelPeriodo.length) })}
            </button>
          )}
        </>
      )}
    </div>
  )
}
