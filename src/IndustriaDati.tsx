// Pezzi della pagina Industria che mostrano da dove vengono i dati e che cosa manca:
// avvisi del calcolo, tassa della struttura dichiarata e blueprint uno per uno.
import { useEffect, useState, type ReactNode } from 'react'
import { caricaBlueprintUnoPerUno, type BlueprintIndividuale } from './lib/blueprint'
import { formattaBreve, formattaData, formattaIsk, formattaNumero } from './lib/esi'
import { nomiOggetti } from './lib/esporta'
import { cambiaImpostazioni, leggiImpostazioni } from './lib/impostazioni'
import type { Calcolo } from './lib/industria'
import { locale, t } from './lib/lingua'
import { nomeLuogo } from './lib/magazzino'
import { INDUSTRIA } from './config'
import type { AttivitaIndice } from './lib/qualitaDati'

const percentuale = (n: number, cifre = 2) =>
  new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: cifre }).format(n)
const milioni = (n: number) => formattaBreve(n) + ' ISK'
const ora = (ms: number) => new Date(ms).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

const ATTIVITA: Record<AttivitaIndice, () => string> = {
  produzione: () => t('produzione'),
  invenzione: () => t('invenzione'),
  copia: () => t('copia'),
}

function Attenzione({ children }: { children: ReactNode }) {
  return (
    <div className="segnale attenzione" role="status">
      <span aria-hidden="true">⚠️</span> <span className="visivamente-nascosto">{t('Attenzione:')} </span>
      {children}
    </div>
  )
}

/** Che cosa manca nel calcolo, che cosa blocca il lotto e da dove viene il prezzo di vendita. */
export function AvvisiCalcolo({ c, nomi }: { c: Calcolo; nomi: Record<number, string> }) {
  const nome = (id: number) => nomi[id] ?? String(id)
  const elenco = (tipo: 'prezzo' | 'prezzo-riferimento' | 'tempo') =>
    c.qualita.mancanze.flatMap((m) => (m.tipo === tipo ? [nome(m.id)] : [])).join(', ')
  const prezzi = elenco('prezzo')
  const riferimento = elenco('prezzo-riferimento')
  const tempi = elenco('tempo')
  const indici = c.qualita.mancanze.flatMap((m) => (m.tipo === 'indice' ? [ATTIVITA[m.attivita]()] : [])).join(', ')
  const runMancanti = c.pezzi / c.ricetta.quantita - c.runCoperti
  return (
    <>
      {c.blocchi.map((b) =>
        b.tipo === 'run-blueprint' ? (
          <Attenzione key={b.tipo}>
            {t('Le tue copie bastano per {hai} run su {servono}: per gli altri serve un’altra copia o l’originale. Così il lotto non si può fare tutto.', {
              hai: formattaNumero(b.hai),
              servono: formattaNumero(b.servono),
            })}
          </Attenzione>
        ) : (
          <Attenzione key={b.tipo}>
            {t('Vendita subito: adesso ci sono compratori per {vendibili} pezzi su {pezzi}. Gli altri {residuo} non sono contati nell’incasso: vendili con un ordine o fai meno run.', {
              vendibili: formattaNumero(b.vendibili),
              pezzi: formattaNumero(b.pezzi),
              residuo: formattaNumero(b.pezzi - b.vendibili),
            })}
          </Attenzione>
        ),
      )}
      {c.mio && c.invenzione && c.runCoperti > 0 && (
        <p className="piccolo">
          {t('Le tue copie T2 coprono {coperti} run: gli altri {mancanti} li inventi, e il costo dell’invenzione conta solo per quelli.', {
            coperti: formattaNumero(c.runCoperti),
            mancanti: formattaNumero(runMancanti),
          })}
        </p>
      )}
      {!c.datiCompleti && (
        <Attenzione>
          <b>{t('Calcolo incompleto: da verificare.')}</b>
          <ul>
            {prezzi && <li>{t('Nessun prezzo in questo hub per: {nomi}.', { nomi: prezzi })}</li>}
            {riferimento && (
              <li>
                {t('CCP non pubblica il prezzo di riferimento di: {nomi}. La tassa del lavoro conta solo la parte nota, quindi è più bassa del vero.', {
                  nomi: riferimento,
                })}
              </li>
            )}
            {tempi && <li>{t('CCP non pubblica il tempo di copia di: {nomi}. Il calendario non sa quando arrivano le copie.', { nomi: tempi })}</li>}
            {indici && (
              <li>
                {t('CCP non pubblica l’indice di costo di {attivita} per questo sistema: quella parte della tassa non è contata.', {
                  attivita: indici,
                })}
              </li>
            )}
          </ul>
        </Attenzione>
      )}
      {c.vendita?.fonte === 'book' && c.vendita.vendibili > 0 && c.vendita.ora !== null && (
        <p className="tenue piccolo">
          {t('Compratori letti da CCP ({ora}): vendi {vendibili} pezzi a un prezzo medio di {prezzo}; tolta la tassa di vendita incassi {netto}.', {
            ora: ora(c.vendita.ora),
            vendibili: formattaNumero(c.vendita.vendibili),
            prezzo: formattaIsk(c.vendita.prezzoMedio ?? 0),
            netto: milioni(c.vendita.netto),
          })}
        </p>
      )}
      {c.vendita?.fonte === 'aggregato' && (
        <p className="tenue piccolo">
          {t('Stima: per la vendita subito uso solo il miglior compratore dell’hub (prezzi aggregati), al massimo per i pezzi che chiedono. Il prezzo medio vero è più basso se i compratori migliori comprano pochi pezzi.')}
        </p>
      )}
    </>
  )
}

/** Riquadro dell'invenzione: copie intere, tentativi attesi e cassa, separati dal costo attribuito. */
export function TestoInvenzione({ c }: { c: Calcolo }) {
  const inv = c.invenzione!
  const uno = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const valori = {
    run: formattaNumero(inv.runDaInventare),
    successi: formattaNumero(inv.successiNecessari),
    medi: uno.format(inv.tentativiMedi),
    tentativi: formattaNumero(inv.tentativiPianificati),
    pct: percentuale(inv.probabilitaRiuscita, 1),
    rischio: percentuale(1 - inv.probabilitaRiuscita, 1),
    costo: milioni(inv.costo),
    cassa: milioni(inv.cassaTentativi),
    avanzati: formattaNumero(inv.runAvanzati),
  }
  return (
    <p className="tenue piccolo">
      {inv.successiNecessari === 1
        ? t('Per {run} run serve una copia riuscita: in media {medi} tentativi, ma non è garantito. Con {tentativi} tentativi la probabilità di averla è {pct} (rischio di restare senza: {rischio}). Ogni tentativo consuma datacore e tasse anche se fallisce: la cassa che serve è {cassa}. Al lotto attribuisco {costo} (la media); {avanzati} run della copia avanzano e restano a te.', valori)
        : t('Per {run} run servono {successi} copie riuscite: in media {medi} tentativi, ma non è garantito. Con {tentativi} tentativi la probabilità di averle tutte è {pct} (rischio di averne meno: {rischio}; con meno copie il lotto si riduce). Ogni tentativo consuma datacore e tasse anche se fallisce: la cassa che serve è {cassa}. Al lotto attribuisco {costo} (la media); {avanzati} run delle copie avanzano e restano a te.', valori)}
    </p>
  )
}

/**
 * Tassa della struttura dove costruisci: senza un valore tuo uso quella della stazione NPC
 * (PROVVISORIA); se costruisci in una struttura, scrivi quella che vedi nella finestra Industria.
 */
export function TassaStruttura({ sistema, nomeSistema, dichiarata }: { sistema: number; nomeSistema: string; dichiarata: { tassa: number; data: string } | null }) {
  const [testo, setTesto] = useState('')
  const [modifica, setModifica] = useState(false)
  const [errore, setErrore] = useState(false)
  const salva = (valore: { tassa: number; data: string } | null) => {
    const s = { ...leggiImpostazioni().struttureIndustria }
    if (valore) s[String(sistema)] = valore
    else delete s[String(sistema)]
    cambiaImpostazioni({ struttureIndustria: s })
    setModifica(false)
    setTesto('')
  }
  const conferma = () => {
    const n = Number(testo.replace('%', '').replace(',', '.').trim())
    if (testo.trim() === '' || !Number.isFinite(n) || n < 0 || n > 50) {
      setErrore(true)
      document.getElementById('tassa-struttura')?.focus()
      return
    }
    setErrore(false)
    salva({ tassa: n / 100, data: new Date().toISOString().slice(0, 10) })
  }
  return (
    <div className="piccolo">
      {dichiarata
        ? t('Tassa della struttura a {sistema}: {pct}, scritta da te il {data}.', {
            sistema: nomeSistema,
            pct: percentuale(dichiarata.tassa),
            data: formattaData(dichiarata.data),
          })
        : t('Tassa della struttura a {sistema}: {pct}, valore PROVVISORIO di una stazione NPC. Se costruisci in una struttura, scrivi quella che vedi nella finestra Industria del gioco.', {
            sistema: nomeSistema,
            pct: percentuale(INDUSTRIA.tassaStruttura),
          })}{' '}
      {!modifica ? (
        <span className="azioni">
          <button onClick={() => setModifica(true)}>{dichiarata ? t('Cambia') : t('Scrivi la tassa')}</button>
          {dichiarata && <button onClick={() => salva(null)}>{t('Usa il valore NPC')}</button>}
        </span>
      ) : (
        <div className="filtri">
          <label>
            <span className={`etichetta ${errore ? 'da-correggere' : ''}`}>
              {t('Tassa della struttura (%)')} {errore && <em>{t('da correggere')}</em>}
            </span>
            <input
              id="tassa-struttura"
              inputMode="decimal"
              placeholder={t('es. 1,5')}
              value={testo}
              aria-invalid={errore || undefined}
              aria-describedby={errore ? 'tassa-struttura-errore' : undefined}
              onChange={(e) => {
                setTesto(e.target.value)
                setErrore(false)
              }}
            />
          </label>
          <button className="primario" onClick={conferma}>
            {t('Salva la tassa')}
          </button>
          <button onClick={() => setModifica(false)}>{t('Annulla')}</button>
          {errore && (
            <p id="tassa-struttura-errore" className="errore" role="alert">
              {t('Scrivi un numero tra 0 e 50, per esempio 1,5.')}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/** I tuoi blueprint uno per uno: dove sono, quanti run hanno e se un lavoro li sta usando. */
export function BlueprintUnoPerUno({ characterId }: { characterId: number }) {
  const [aperto, setAperto] = useState(false)
  const [dati, setDati] = useState<{ righe: (BlueprintIndividuale & { nome: string; luogo: string })[]; ora: number } | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  useEffect(() => {
    if (!aperto || dati) return
    const p = caricaBlueprintUnoPerUno(characterId)
    if (!p) return
    let vivo = true
    p.then(async ({ elenco, ora }) => {
      const luoghi = [...new Set(elenco.map((b) => b.luogoId))]
      const [nomi, nomiL] = await Promise.all([
        elenco.length ? nomiOggetti(elenco.map((b) => b.typeId)) : Promise.resolve(new Map<number, string>()),
        Promise.all(luoghi.map(nomeLuogo)).then((n) => new Map(luoghi.map((id, i) => [id, n[i]]))),
      ])
      const righe = elenco
        .map((b) => ({ ...b, nome: nomi.get(b.typeId) ?? String(b.typeId), luogo: nomiL.get(b.luogoId) ?? String(b.luogoId) }))
        .sort((a, b) => a.nome.localeCompare(b.nome, locale) || a.itemId - b.itemId)
      if (vivo) setDati({ righe, ora })
    }).catch((e: Error) => vivo && setErrore(e.message))
    return () => {
      vivo = false
    }
  }, [aperto, dati, characterId])
  return (
    <details className="piccolo dettagli-scheda" onToggle={(e) => setAperto((e.target as HTMLDetailsElement).open)}>
      <summary>{t('Vedi i tuoi blueprint uno per uno')}</summary>
      {errore && (
        <p className="errore" role="alert">
          {errore}
        </p>
      )}
      {!dati && !errore && <p className="tenue">{t('Leggo i tuoi blueprint…')}</p>}
      {dati && (
        <>
          <p className="tenue">
            {t('{n} blueprint letti da CCP alle {ora}. Una copia con pochi run non fa un lotto più grande: per i run in più serve un’altra copia.', {
              n: formattaNumero(dati.righe.length),
              ora: ora(dati.ora),
            })}
          </p>
          <div className="tabella-scorre">
            <table className="tabella">
              <thead>
                <tr>
                  <th scope="col">{t('Blueprint')}</th>
                  <th scope="col">{t('Tipo')}</th>
                  <th scope="col">{t('ME / TE')}</th>
                  <th scope="col">{t('Run')}</th>
                  <th scope="col">{t('Dove')}</th>
                  <th scope="col">{t('Stato')}</th>
                </tr>
              </thead>
              <tbody>
                {dati.righe.map((b) => (
                  <tr key={b.itemId}>
                    <td>{b.nome}</td>
                    <td>{b.originale ? (b.quantita > 1 ? t('{n} originali', { n: b.quantita }) : t('Originale')) : t('Copia del blueprint')}</td>
                    <td>
                      {b.me} / {b.te}
                    </td>
                    <td>{b.run === null ? t('infiniti') : formattaNumero(b.run)}</td>
                    <td>{b.luogo}</td>
                    <td>{b.lavoro ? t('In un lavoro fino al {ora}', { ora: ora(b.lavoro.fine) }) : t('Libero')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </details>
  )
}
