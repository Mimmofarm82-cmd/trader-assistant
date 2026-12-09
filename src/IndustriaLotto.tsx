// Pezzi della pagina Industria per il lotto: obiettivo, giorni e linee; il lotto consigliato con i
// limiti, i tempi, lo stress e le alternative dei materiali; il preventivo del lavoro da confrontare
// con il gioco. I conti stanno in lib/lotto.ts.
import { useMemo, useState, type ReactNode } from 'react'
import { INDUSTRIA, MOTORE_INDUSTRIA } from './config'
import { formattaBreve, formattaNumero } from './lib/esi'
import { cambiaImpostazioni } from './lib/impostazioni'
import type { Calcolo, Parametri, Ricetta, VenditeProdotto } from './lib/industria'
import { locale, t, tx } from './lib/lingua'
import {
  alternativeMateriali,
  cercaLotto,
  type DatiLotto,
  type Limite,
  type ObiettivoLotto,
  type RisultatoLotto,
  type ScenarioLotto,
  viaggioDaHub,
} from './lib/lotto'
import { decimale, LIMITI, OBIETTIVI, testoDurata, testoGiorni, testoPezzi, useScorteDove } from './lib/testiLotto'
import type { RispostaFuzzwork } from './lib/trasporto'
import { confrontaPreventivo, leggiIsk, type ConfrontoPreventivo } from './lib/verificaAcquisti'
import type { Base } from './Industria'

const percentuale = (n: number, cifre = 2) =>
  new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: cifre }).format(n)
const milioni = (n: number) => formattaBreve(n) + ' ISK'
function Attenzione({ children }: { children: ReactNode }) {
  return (
    <div className="segnale attenzione" role="status">
      <span aria-hidden="true">⚠️</span> <span className="visivamente-nascosto">{t('Attenzione:')} </span>
      {children}
    </div>
  )
}

/** Obiettivo, giorni e linee: valgono per la classifica e per il calcolatore. */
export function SceltaLotto({ b }: { b: Base }) {
  const { imp } = b
  const [lineeTesto, setLineeTesto] = useState(imp.lineeIndustria === null ? '' : String(imp.lineeIndustria))
  const [erroreLinee, setErroreLinee] = useState(false)
  const cambiaLinee = (testo: string) => {
    setLineeTesto(testo)
    const v = testo.trim()
    if (v === '') {
      setErroreLinee(false)
      cambiaImpostazioni({ lineeIndustria: null })
      return
    }
    const n = Number(v)
    if (Number.isInteger(n) && n >= 1 && n <= 50) {
      setErroreLinee(false)
      cambiaImpostazioni({ lineeIndustria: n })
    } else setErroreLinee(true)
  }
  return (
    <>
      <div className="scelta">
        <div>
          <span className="etichetta">{t('Obiettivo')}</span>
          <div className="segmenti" role="radiogroup" aria-label={t('Obiettivo')}>
            {(Object.keys(OBIETTIVI) as ObiettivoLotto[]).map((k) => (
              <button
                key={k}
                role="radio"
                aria-checked={imp.obiettivoIndustria === k}
                className={imp.obiettivoIndustria === k ? 'attiva' : ''}
                onClick={() => cambiaImpostazioni({ obiettivoIndustria: k })}
              >
                {OBIETTIVI[k].etichetta()}
              </button>
            ))}
          </div>
          <p className="tenue piccolo">{OBIETTIVI[imp.obiettivoIndustria].descrizione()}</p>
        </div>
      </div>
      <div className="filtri">
        <label>
          <span className="etichetta">{t('In quanti giorni')}</span>
          <select
            value={imp.orizzonteIndustria}
            onChange={(e) => cambiaImpostazioni({ orizzonteIndustria: Number(e.target.value) })}
          >
            {MOTORE_INDUSTRIA.orizzonti.map((g) => (
              <option key={g} value={g}>
                {testoGiorni(g)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={`etichetta ${erroreLinee ? 'da-correggere' : ''}`}>
            {t('Linee di produzione libere')} {erroreLinee && <em>{t('da correggere')}</em>}
          </span>
          <input
            id="industria-linee"
            inputMode="numeric"
            placeholder={String(b.lineeDaSkill)}
            value={lineeTesto}
            aria-invalid={erroreLinee || undefined}
            aria-describedby="industria-linee-nota"
            onChange={(e) => cambiaLinee(e.target.value)}
          />
        </label>
      </div>
      <p id="industria-linee-nota" className={`piccolo ${erroreLinee ? 'da-correggere' : 'tenue'}`}>
        {erroreLinee
          ? t('Scrivi un numero intero da 1 a 50, oppure lascia vuoto.')
          : b.skill
            ? t('Con le tue skill puoi avere {n} lavori di produzione insieme. Lascia vuoto per usarli tutti, o scrivi quante linee sono libere adesso.', {
                n: formattaNumero(b.lineeDaSkill),
              })
            : t('Senza le tue skill conto una linea: scrivi quante ne hai libere.')}
      </p>
    </>
  )
}

/** Quello che serve al lotto, letto quando premi «Calcola». */
export interface ContestoLotto {
  ricetta: Ricetta
  par: Omit<Parametri, 'run' | 'linee'>
  prezzi: RispostaFuzzwork
  adjusted: Map<number, number>
  vendite: VenditeProdotto | null // null = non lette (vendita subito, o CCP non ha risposto)
  perProdotto: Map<number, Ricetta>
}

function notaLimite(l: Limite, r: RisultatoLotto, x: ContestoLotto, b: Base, cassa: number | null): string {
  const mio = x.par.miei?.get(x.ricetta.blueprint) ?? null
  switch (l.tipo) {
    case 'blueprint':
      return mio?.originale
        ? t('originale: tutti i run')
        : mio && !x.ricetta.invenzione
          ? t('i run delle tue copie')
          : x.ricetta.invenzione
            ? t('le copie T2 che mancano si inventano')
            : t('non hai il blueprint: è una simulazione')
    case 'linee':
      return t('linee: {n}, entro {giorni}, trasporti inclusi', { n: formattaNumero(b.linee), giorni: testoGiorni(r.orizzonteGiorni) })
    case 'budget':
      return cassa === null ? t('non indicata: limite non applicato') : t('fino a {isk}', { isk: milioni(cassa) })
    case 'materiali':
      return t('in vendita nell’hub più le tue scorte qui (stima: comprando molto, il prezzo sale)')
    case 'compratori':
      return l.stimato ? t('miglior prezzo e volume in acquisto (stima)') : t('compratori letti da CCP, con raggio e quantità minima')
    case 'domanda':
      return x.vendite === null
        ? t('vendite del prodotto non note: limite non applicato')
        : t('la tua quota ({pct}) di {n} pezzi al giorno nella regione (stima): la cassa torna entro {giorni}', {
            pct: percentuale(INDUSTRIA.quotaMercato),
            n: decimale(x.vendite.alGiorno),
            giorni: testoGiorni(r.orizzonteGiorni),
          })
    case 'calendario':
      return t('linee e laboratori già presi dai lotti prima nel piano')
  }
}

/** Perché non c'è un lotto da consigliare. */
function motivoNessuno(r: RisultatoLotto): string {
  const zero = r.limiti.find((l) => l.run === 0)
  if (!zero)
    return t('Nessun lotto entro i limiti rende almeno il {pct} netto, oppure manca un dato per calcolarlo (vedi gli avvisi sopra).', {
      pct: percentuale(INDUSTRIA.margineMinimo),
    })
  switch (zero.tipo) {
    case 'linee':
      return t('Nemmeno un run finisce entro {giorni} con le linee che hai: scegli più giorni.', { giorni: testoGiorni(r.orizzonteGiorni) })
    case 'budget':
      return t('La cassa non basta nemmeno per un run.')
    case 'compratori':
      return t('Adesso non ci sono compratori per questo prodotto: vendilo con un ordine.')
    case 'materiali':
      return t('Nell’hub non ci sono abbastanza materiali in vendita nemmeno per un run.')
    case 'blueprint':
      return t('Le tue copie non hanno run.')
    case 'domanda':
      return t('Con la tua quota delle vendite non vendi nemmeno un run entro {giorni}.', { giorni: testoGiorni(r.orizzonteGiorni) })
    case 'calendario':
      return t('Le linee e i laboratori sono già presi dai lotti prima nel piano.')
  }
}

function Riquadro({ etichetta, valore, allarme }: { etichetta: string; valore: string; allarme?: boolean }) {
  return (
    <div className={`riquadro ${allarme ? 'allarme' : ''}`}>
      <div className="etichetta">{etichetta}</div>
      <div className="valore">{valore}</div>
    </div>
  )
}

function Metriche({ s }: { s: ScenarioLotto }) {
  return (
    <div className="riepilogo">
      <Riquadro etichetta={t('Cassa da spendere')} valore={milioni(s.cassa)} />
      <Riquadro etichetta={t('Utile del lotto')} valore={milioni(s.utile)} allarme={s.utile < 0} />
      <Riquadro
        etichetta={t('Ciclo, dall’acquisto all’incasso')}
        valore={s.giorniCiclo === null ? t('non noto') : testoDurata(s.giorniCiclo)}
      />
      <Riquadro etichetta={t('Per ora di linea')} valore={milioni(s.perOraLinea)} />
      <Riquadro etichetta={t('Per ora tua')} valore={milioni(s.perOraAttiva)} />
      <Riquadro
        etichetta={t('Per giorno del ciclo')}
        valore={s.perGiornoCiclo === null ? t('non noto') : milioni(s.perGiornoCiclo)}
      />
      <Riquadro
        etichetta={t('Rendimento al giorno')}
        valore={s.rendimentoGiorno === null ? t('non noto') : percentuale(s.rendimentoGiorno)}
      />
    </div>
  )
}

function Stress({ s }: { s: ScenarioLotto }) {
  const M = MOTORE_INDUSTRIA
  const valore = (n: number) => (n < 0 ? t('{isk}: in perdita', { isk: milioni(n) }) : milioni(n))
  return (
    <>
      <h5>{t('Se il mercato peggiora')}</h5>
      <ul className="piccolo">
        <li>{t('Prodotto che vale il {pct} in meno: utile {valore}', { pct: percentuale(M.stressPrezzoProdotto), valore: valore(s.stress.prodotto) })}</li>
        <li>{t('Materiali da comprare il {pct} più cari: utile {valore}', { pct: percentuale(M.stressMateriali), valore: valore(s.stress.materiali) })}</li>
        <li>{t('Tutti e due insieme: utile {valore}', { valore: valore(s.stress.tutti) })}</li>
        {s.stress.venditaLenta !== null && (
          <li>{t('Vendita due volte più lenta: {isk} per giorno del ciclo', { isk: milioni(s.stress.venditaLenta) })}</li>
        )}
      </ul>
    </>
  )
}

function Alternative({ d, s, x, nomi }: { d: DatiLotto; s: ScenarioLotto; x: ContestoLotto; nomi: Record<number, string> }) {
  const righe = useMemo(() => alternativeMateriali(d, s.calcolo, x.perProdotto), [d, s, x.perProdotto])
  const interessanti = righe.filter((a) => a.scorte > 0 || a.produrre !== null)
  if (!interessanti.length) return null
  const isk = (n: number | null) => (n === null ? '—' : milioni(n))
  const prodotti = righe.filter((a) => a.consiglio === 'produci' && a.subito !== null && a.produrre)
  const risparmio = prodotti.reduce((somma, a) => somma + a.subito! - a.produrre!.costo, 0)
  const ore = prodotti.reduce((somma, a) => somma + a.produrre!.oreLinea, 0)
  return (
    <>
      <h5>{t('Materiali: comprarli, usare i tuoi o produrli?')}</h5>
      <div className="tabella-scorre">
        <table className="tabella">
          <thead>
            <tr>
              <th scope="col">{t('Materiale')}</th>
              <th scope="col">{t('Quantità')}</th>
              <th scope="col">{t('Comprarli subito')}</th>
              <th scope="col">{t('Con un ordine')}</th>
              <th scope="col">{t('Tuoi, qui')}</th>
              <th scope="col">{t('Produrli tu')}</th>
              <th scope="col">{t('Conviene')}</th>
            </tr>
          </thead>
          <tbody>
            {interessanti.map((a) => (
              <tr key={a.id}>
                <td>{nomi[a.id] ?? a.id}</td>
                <td>{formattaNumero(a.quantita)}</td>
                <td>{isk(a.subito)}</td>
                <td>{isk(a.conOrdine)}</td>
                <td>{formattaNumero(a.scorte)}</td>
                <td>
                  {a.produrre === null
                    ? '—'
                    : a.produrre.incompleto
                      ? t('dati mancanti')
                      : a.produrre.avanzano > 0
                        ? t('{isk} (avanzano {n})', { isk: milioni(a.produrre.costo), n: formattaNumero(a.produrre.avanzano) })
                        : milioni(a.produrre.costo)}
                </td>
                <td>
                  {a.consiglio === 'scorte'
                    ? t('i tuoi')
                    : a.scorte > 0
                      ? a.consiglio === 'produci'
                        ? t('i tuoi, il resto produrlo')
                        : t('i tuoi, il resto comprarlo')
                      : a.consiglio === 'produci'
                        ? t('produrli')
                        : t('comprarli')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {prodotti.length > 0 && (
        <p className="piccolo">
          {t('Producendo tu i componenti segnati risparmieresti {isk}, con {ore} ore-linea in più. Il lotto consigliato sopra li compra: produrli è una tua scelta.', {
            isk: milioni(risparmio),
            ore: decimale(ore),
          })}
        </p>
      )}
      <p className="tenue piccolo">
        {t('Con un ordine d’acquisto paghi meno, ma non sai quando si riempie. Produrre un componente richiede le sue skill e il suo blueprint (con ME e TE scelti sopra, se non è tuo). La raffinazione del minerale è nella scheda Minerale.')}
      </p>
    </>
  )
}

/** Il lotto consigliato per l'obiettivo, con i limiti che lo decidono e i suoi numeri. */
export function LottoConsigliato({
  b,
  x,
  nomi,
  cassa,
  onUsa,
}: {
  b: Base
  x: ContestoLotto
  nomi: Record<number, string>
  cassa: number | null
  onUsa: (run: number) => void
}) {
  const ids = useMemo(() => x.ricetta.materiali.map((m) => m.id), [x.ricetta])
  const scorte = useScorteDove(b.characterId, b.sistema, ids, b.luogo)
  const d = useMemo<DatiLotto>(
    () => ({
      ricetta: x.ricetta,
      par: { ...x.par, linee: b.linee },
      prezzi: x.prezzi,
      adjusted: x.adjusted,
      orizzonteGiorni: b.imp.orizzonteIndustria,
      cassa,
      vendutiAlGiorno: x.vendite?.alGiorno ?? null,
      quotaMercato: INDUSTRIA.quotaMercato,
      scorte: scorte?.qui,
      ...viaggioDaHub(b.hub, b.sistema, b.luogo),
    }),
    [x, b.linee, b.imp.orizzonteIndustria, cassa, scorte, b.sistema, b.hub, b.luogo],
  )
  const r = useMemo(() => (scorte === undefined ? null : cercaLotto(d, b.imp.obiettivoIndustria)), [d, b.imp.obiettivoIndustria, scorte])
  if (!r) return <p className="tenue piccolo">{t('Controllo quali materiali hai già…')}</p>
  const s = r.scelto
  const mio = x.par.miei?.get(x.ricetta.blueprint) ?? null
  return (
    <div className="pannello blocco lotto-industria">
      <h4>{t('Quanto costruire')}</h4>
      {s ? (
        <>
          <p>
            {tx('Lotto consigliato: {run} ({pezzi}), per l’obiettivo «{obiettivo}» entro {giorni}.', {
              run: <b>{t('{n} run', { n: formattaNumero(s.run) })}</b>,
              pezzi: testoPezzi(s.calcolo.pezzi),
              obiettivo: OBIETTIVI[r.obiettivo].etichetta(),
              giorni: testoGiorni(r.orizzonteGiorni),
            })}
          </p>
          <div className="azioni">
            <button className="primario" onClick={() => onUsa(s.run)}>
              {t('Calcola con {n} run', { n: formattaNumero(s.run) })}
            </button>
          </div>
          <p className="piccolo">
            {r.completa
              ? t('Ho ricalcolato per intero tutte le quantità da 1 al massimo ({n}): {ok} rendono abbastanza e questa è la migliore per l’obiettivo.', {
                  n: formattaNumero(r.provate),
                  ok: formattaNumero(r.candidati.length),
                })
              : t('Ho ricalcolato per intero {n} quantità scelte tra 1 e il massimo (le prime, una griglia e i punti dove i conti cambiano: compratori, copie, linee, scorte): {ok} rendono abbastanza e questa è la migliore che ho trovato per l’obiettivo.', {
                  n: formattaNumero(r.provate),
                  ok: formattaNumero(r.candidati.length),
                })}{' '}
            {r.vincolo
              ? t('Il massimo è {n} run: lo decide il limite «{limite}».', { n: formattaNumero(r.massimo), limite: LIMITI[r.vincolo]() })
              : t('Nessun limite stretto: mi fermo a {n} run.', { n: formattaNumero(r.massimo) })}{' '}
            {r.minimo !== null &&
              t('Il lotto più piccolo che rende almeno il {pct} netto è di {n} run.', {
                pct: percentuale(INDUSTRIA.margineMinimo),
                n: formattaNumero(r.minimo),
              })}
          </p>
          {r.ripiego && <p className="piccolo">{t('Per questo obiettivo servono le vendite del prodotto, che non ho: intanto ho scelto il lotto con più utile.')}</p>}
        </>
      ) : (
        <Attenzione>{motivoNessuno(r)}</Attenzione>
      )}

      <h5>{t('I limiti del lotto')}</h5>
      <div className="tabella-scorre">
        <table className="tabella">
          <thead>
            <tr>
              <th scope="col">{t('Limite')}</th>
              <th scope="col">{t('Run al massimo')}</th>
              <th scope="col">{t('Da dove viene')}</th>
            </tr>
          </thead>
          <tbody>
            {r.limiti.map((l) => (
              <tr key={l.tipo}>
                <td>
                  {LIMITI[l.tipo]()} {r.vincolo === l.tipo && <b>{t('(decide)')}</b>}
                </td>
                <td>{Number.isFinite(l.run) ? formattaNumero(l.run) : t('nessun limite')}</td>
                <td>{notaLimite(l, r, x, b, cassa)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.mancano.includes('cassa') && <p className="tenue piccolo">{t('Non hai indicato la cassa: il lotto non tiene conto di quanto puoi spendere.')}</p>}
      {r.mancano.includes('vendite') && (
        <p className="tenue piccolo">{t('Non ho le vendite del prodotto: non so in quanti giorni lo vendi, e il limite della domanda non è applicato.')}</p>
      )}

      {s && (
        <>
          <Metriche s={s} />
          <p className="tenue piccolo">
            {t('Produzione {produzione} su {linee} linee ({ore} ore-linea), vendita {vendita}. Il tuo tempo al computer: circa {minuti} minuti (stima PROVVISORIA).', {
              produzione: testoDurata(s.giorniProduzione),
              linee: formattaNumero(b.linee),
              ore: decimale(s.oreLinea),
              vendita: s.giorniVendita === null ? t('non nota') : s.giorniVendita === 0 ? t('subito') : testoDurata(s.giorniVendita),
              minuti: formattaNumero(Math.round(s.minutiAttivi)),
            })}
          </p>
          {s.scorte.length > 0 && (
            <p className="piccolo">
              {t('Usi materiali tuoi che valgono {isk} se li vendi adesso: l’utile ne tiene già conto, quindi costruire rende {utile} più che vendere quei materiali.', {
                isk: milioni(s.valoreScorte),
                utile: milioni(s.utile),
              })}
              {s.scorte.some((x) => x.prudente) &&
                ' ' + t('Per i materiali senza compratori conto quanto costerebbe ricomprarli.')}
            </p>
          )}
          {mio?.originale ? (
            <p className="tenue piccolo">{t('Il blueprint originale è tuo: il suo prezzo è un investimento già fatto, non un costo di questo lotto.')}</p>
          ) : mio && !x.ricetta.invenzione ? (
            <p className="tenue piccolo">
              {t('Il lotto consuma {n} run delle tue copie: ne restano {resto}. Le copie non hanno un prezzo di mercato, quindi il loro valore non è contato.', {
                n: formattaNumero(s.run),
                resto: formattaNumero(Math.max(0, mio.run - s.run)),
              })}
            </p>
          ) : (
            !mio &&
            !x.ricetta.invenzione && (
              <p className="tenue piccolo">{t('Non hai questo blueprint: è una simulazione. Per costruire devi procurartelo, e il suo prezzo non è contato.')}</p>
            )
          )}
          <Stress s={s} />
          <Alternative d={d} s={s} x={x} nomi={nomi} />
        </>
      )}
      <p className="tenue piccolo">
        {t('Valori PROVVISORI: quota di mercato del {quota}, minuti per comprare, avviare i lavori e vendere, ore di trasporto, stress del {stress}. Non ancora contati: il tempo dell’invenzione e degli slot di ricerca, e i lavori già in corso sulle tue linee.', {
          quota: percentuale(INDUSTRIA.quotaMercato),
          stress: percentuale(MOTORE_INDUSTRIA.stressPrezzoProdotto),
        })}
      </p>
    </div>
  )
}

/** Preventivo delle tasse del lavoro, voce per voce: si confronta con «Total job cost» nel gioco. */
export function PreventivoLavoro({ c }: { c: Calcolo }) {
  const a = c.aliquote
  // Confronto con il gioco: finché il giocatore non lo fa, il preventivo resta «non confrontato»
  const [gioco, setGioco] = useState('')
  const [errore, setErrore] = useState(false)
  const [confronto, setConfronto] = useState<ConfrontoPreventivo | null>(null)
  const confronta = () => {
    const x = leggiIsk(gioco)
    if (x === null || x < 0) {
      setErrore(true)
      setConfronto(null)
      document.getElementById('costo-lavoro-gioco')?.focus()
      return
    }
    setErrore(false)
    setConfronto(confrontaPreventivo(c.costoLavoro, x, c.lavori.length))
  }
  const righe: { voce: string; aliquota: number | null }[] = [
    { voce: t('Indice di costo del sistema'), aliquota: a.indice },
    {
      voce: a.strutturaDichiarata ? t('Tassa della struttura (scritta da te)') : t('Tassa della struttura (stazione NPC, PROVVISORIA)'),
      aliquota: a.struttura,
    },
    { voce: t('Supplemento SCC'), aliquota: a.scc },
    ...(a.alpha > 0 ? [{ voce: t('Supplemento per gli account Alpha'), aliquota: a.alpha }] : []),
  ]
  return (
    <details className="dettagli-scheda">
      <summary>{t('Preventivo delle tasse del lavoro, da confrontare con il gioco')}</summary>
      <p className="tenue piccolo">
        {t('Formula: valore stimato del lotto × somma delle aliquote. Il valore stimato (EIV) è la somma dei materiali di base, senza ME, ai prezzi di riferimento di CCP.')}
      </p>
      <div className="tabella-scorre">
        <table className="tabella">
          <thead>
            <tr>
              <th scope="col">{t('Voce')}</th>
              <th scope="col">{t('Aliquota')}</th>
              <th scope="col">{t('Importo')}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{t('Valore stimato (EIV)')}</td>
              <td>—</td>
              <td>{milioni(c.valoreStimato)}</td>
            </tr>
            {righe.map((r) => (
              <tr key={r.voce}>
                <td>{r.voce}</td>
                <td>{r.aliquota === null ? t('non pubblicato da CCP') : percentuale(r.aliquota)}</td>
                <td>{r.aliquota === null ? '—' : milioni(c.valoreStimato * r.aliquota)}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">{t('Tasse del lavoro')}</th>
              <td />
              <td>
                <b>{milioni(c.costoLavoro)}</b>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="tenue piccolo">
        {c.lavori.length === 1
          ? t('Nel gioco: finestra Industria, voce «Total job cost». Se è diverso, scrivi qui sopra la tassa della struttura che vedi nel gioco.')
          : t('Sono {n} lavori: nel gioco ognuno ha il suo «Total job cost», e la somma deve tornare. Se è diversa, scrivi qui sopra la tassa della struttura che vedi nel gioco.', {
              n: formattaNumero(c.lavori.length),
            })}{' '}
        {t('Le pagine di supporto di CCP non riportano la formula: aliquote e supplementi sono valori del programma, e il confronto con il gioco serve a verificarli.')}
      </p>
      <div className="filtri">
        <label>
          <span className={`etichetta ${errore ? 'da-correggere' : ''}`}>
            {c.lavori.length === 1 ? t('«Total job cost» nel gioco (ISK)') : t('Somma dei «Total job cost» nel gioco (ISK)')}{' '}
            {errore && <em>{t('da correggere')}</em>}
          </span>
          <input
            id="costo-lavoro-gioco"
            inputMode="decimal"
            placeholder={t('es. 1.234.567')}
            value={gioco}
            aria-invalid={errore || undefined}
            onChange={(e) => {
              setGioco(e.target.value)
              setErrore(false)
              setConfronto(null)
            }}
          />
        </label>
        <button onClick={confronta}>{t('Confronta con il gioco')}</button>
      </div>
      <p className={`piccolo ${confronto?.esito === 'diverso' ? 'negativo' : confronto ? 'stato-ok' : 'tenue'}`} role="status">
        {errore
          ? t('Scrivi l’importo come lo vedi nel gioco, per esempio 1.234.567.')
          : confronto === null
            ? t('Stato: non confrontato con il gioco. Finché non lo confronti, il preventivo è una stima del programma.')
            : confronto.esito === 'corrisponde'
              ? '✔ ' + t('Confrontato con il gioco: corrisponde (differenza {diff} ISK, entro l’arrotondamento).', { diff: formattaNumero(Math.round(confronto.differenza)) })
              : t('Confrontato con il gioco: diverso di {diff} ISK ({pct}). Un’aliquota del programma non è quella del gioco, di solito la tassa della struttura: scrivila in «Costruisci a» e rifai il calcolo.', {
                  diff: formattaNumero(Math.round(confronto.differenza)),
                  pct: percentuale(confronto.relativa),
                })}
      </p>
    </details>
  )
}
