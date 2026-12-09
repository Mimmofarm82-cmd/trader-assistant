// Pagina «Piano di produzione»: più lotti sulle stesse risorse (una cassa, le scorte dove costruisci,
// i blueprint, le linee di produzione e i laboratori), in fila nel tempo.
// Il piano non spende e non avvia niente: comprare, avviare e consegnare i lavori lo fa il giocatore
// nel gioco. Il piano che sceglie di seguire resta nel suo browser e si confronta con i lavori letti da CCP.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { caricaBlueprintUnoPerUno, riepilogoBlueprint, type BlueprintIndividuale } from './lib/blueprint'
import { esiGet, formattaBreve, formattaNumero } from './lib/esi'
import { haPermesso, leggiSessione } from './lib/eveAuth'
import { caricaRicette } from './lib/industria'
import { caricaLavori, PERMESSO_LAVORI, type Lavori } from './lib/lavori'
import { locale, t } from './lib/lingua'
import { luogo } from './lib/liquidazione'
import { cercaDaCostruire } from './lib/lotto'
import { scorteConLuogo } from './lib/magazzino'
import { scortePerLuogo } from './lib/opportunita'
import {
  acquistiPiano,
  leggiPianoSalvato,
  pianifica,
  riconcilia,
  salvabile,
  type FaseLavoro,
  type LavoroGioco,
  type LottoRiconciliato,
  type MotivoEscluso,
  type Piano,
  type PianoSalvato,
  type RisorsePiano,
  type StatoLottoPiano,
} from './lib/piano'
import { useRiempiUnaVolta } from './lib/riempiUnaVolta'
import { OBIETTIVI, testoGiorni, testoPezzi } from './lib/testiLotto'
import { registraUso } from './lib/traguardi'
import type { Base } from './Industria'

const milioni = (n: number) => formattaBreve(n) + ' ISK'
const quando = (ms: number) =>
  Number.isFinite(ms)
    ? new Date(ms).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : t('non noto')
const percentuale = (x: number) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(x)

// ---------- piano seguito: nel browser del giocatore, uno per personaggio ----------

const CHIAVE = 'ta.piano-industria'

function tuttiIPiani(): Record<string, unknown> {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE) ?? '{}') as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function leggiPiano(characterId: number): PianoSalvato | null {
  const v = tuttiIPiani()[String(characterId)]
  const p = leggiPianoSalvato(v === undefined ? null : JSON.stringify(v))
  return p && p.characterId === characterId ? p : null
}

function scriviPiano(characterId: number, p: PianoSalvato | null): void {
  const tutti = tuttiIPiani()
  if (p) tutti[String(characterId)] = p
  else delete tutti[String(characterId)]
  localStorage.setItem(CHIAVE, JSON.stringify(tutti))
}

// ---------- dati letti da CCP ----------

interface LavoroEsiCompleto {
  job_id: number
  activity_id: number
  blueprint_type_id: number
  runs: number
  start_date: string
  end_date: string
  status: string
}

/** I lavori del personaggio, anche quelli consegnati (per il confronto con il piano); null senza permesso. */
async function lavoriDelGioco(characterId: number): Promise<LavoroGioco[] | null> {
  if (!haPermesso(PERMESSO_LAVORI)) return null
  const j = await esiGet<LavoroEsiCompleto[]>(`/characters/${characterId}/industry/jobs?include_completed=true`, true)
  return j.map((x) => ({
    id: x.job_id,
    attivita: x.activity_id,
    blueprintTipo: x.blueprint_type_id,
    run: x.runs,
    inizio: Date.parse(x.start_date),
    fine: Date.parse(x.end_date),
    stato: x.status,
  }))
}

/** Le scorte nel sistema dove costruisci; null se il login non ha il permesso degli asset. */
async function scorteNelSistema(characterId: number, sistema: number): Promise<Map<number, number> | null> {
  const p = scorteConLuogo(characterId)
  if (!p) return null
  const { scorte } = await p
  const luoghi = [...new Set(scorte.map((s) => s.luogo))]
  const sistemi = await Promise.all(luoghi.map((l) => luogo(l).then((x) => x.sistema, () => null)))
  return scortePerLuogo(scorte, new Set(luoghi.filter((_, i) => sistemi[i] === sistema))).qui
}

/**
 * Le risorse del piano adesso: linee e laboratori occupati dai lavori in corso fino alla loro fine
 * (in pausa: fermi), originali occupati fino alla fine del loro lavoro. Un lavoro pronto libera la
 * linea solo quando lo consegni: il piano lo conta libero e chiede di consegnarlo prima.
 */
function risorseAdesso(
  ora: number,
  b: Base,
  lavori: Lavori | null,
  blueprint: BlueprintIndividuale[],
  scorte: Map<number, number> | null,
  cassa: number,
): { ris: RisorsePiano; pronti: number } {
  const aperti = lavori?.lavori ?? []
  const posti = (quanti: number, linea: 'produzione' | 'ricerca', manuale: boolean) => {
    const occupati = manuale
      ? []
      : aperti
          .filter((l) => l.linea === linea)
          .map((l) => (l.inPausa ? Infinity : Math.max(ora, l.fine)))
          .sort((a, c) => a - c)
          .slice(0, quanti)
    while (occupati.length < quanti) occupati.push(ora)
    return occupati
  }
  const originali = new Map<number, number[]>()
  for (const x of blueprint) {
    if (!x.originale) continue
    const v = originali.get(x.typeId) ?? []
    for (let i = 0; i < x.quantita; i++) v.push(x.lavoro ? Math.max(ora, x.lavoro.fine) : ora)
    originali.set(x.typeId, v)
  }
  return {
    ris: {
      ora,
      orizzonteGiorni: b.imp.orizzonteIndustria,
      cassa,
      scorte: scorte ?? new Map(),
      // Linee scritte a mano: sono quelle libere adesso
      linee: posti(b.linee, 'produzione', b.imp.lineeIndustria !== null),
      laboratori: posti(b.laboratori, 'ricerca', false),
      originali,
    },
    pronti: aperti.filter((l) => !l.inPausa && l.fine <= ora).length,
  }
}

// ---------- testi ----------

const FASE: Record<FaseLavoro, () => string> = {
  copia: () => t('Copia'),
  invenzione: () => t('Invenzione'),
  produzione: () => t('Produzione'),
}

const STATO: Record<StatoLottoPiano, () => string> = {
  'da-avviare': () => t('Da avviare'),
  'in-corso': () => t('In corso'),
  pronto: () => t('Pronto: da consegnare'),
  consegnato: () => t('Consegnato'),
}

function motivo(m: MotivoEscluso, nomeBlueprint: string, giorni: number): string {
  switch (m) {
    case 'blueprint':
      return t('ti manca {blueprint}: l’originale da copiare per l’invenzione, o il blueprint del prodotto.', { blueprint: nomeBlueprint })
    case 'cassa':
      return t('la cassa che resta non basta nemmeno per un run.')
    case 'linee':
      return t('linee o laboratori già presi dai lotti prima: non finisce entro {giorni}.', { giorni: testoGiorni(giorni) })
    case 'non-rende':
      return t('con le risorse che restano non rende abbastanza.')
  }
}

function Riquadro({ etichetta, valore }: { etichetta: string; valore: string }) {
  return (
    <div className="riquadro">
      <div className="etichetta">{etichetta}</div>
      <div className="valore">{valore}</div>
    </div>
  )
}

function Nota({ children }: { children: ReactNode }) {
  return <p className="tenue piccolo">{children}</p>
}

// ---------- piano proposto ----------

interface Risultato {
  piano: Piano
  prodotti: number[] // per ogni candidato, il prodotto (per chi resta fuori)
  nomi: Record<number, string>
  pronti: number
  scorteNote: boolean
  lavoriNoti: boolean
  trasporto: boolean
}

function PianoProposto({
  r,
  nomeSistema,
  seguito,
  onSegui,
  copia,
}: {
  r: Risultato
  nomeSistema: string
  seguito: boolean
  onSegui: () => void
  copia: (testo: string, fatto: string) => void
}) {
  const { piano: p, nomi } = r
  const nome = (id: number) => nomi[id] ?? String(id)
  const acquisti = acquistiPiano(p)
  const lavori = p.lotti
    .flatMap((l) => l.lavori.map((x) => ({ x, prodotto: l.scenario.calcolo.ricetta.prodotto })))
    .sort((a, c) => a.x.inizio - c.x.inizio || a.x.posto - c.x.posto)
  const vendite = p.lotti.some((l) => l.scenario.giorniVendita === 0)
  return (
    <div className="pannello blocco piano-industria">
      <h3>{t('Il piano proposto')}</h3>
      {p.lotti.length === 0 ? (
        <p>{t('Nessun lotto entra nel piano con queste risorse. Guarda qui sotto perché, oppure prova più giorni o più cassa.')}</p>
      ) : (
        <>
          <div className="riepilogo">
            <Riquadro etichetta={t('Lotti nel piano')} valore={formattaNumero(p.lotti.length)} />
            <Riquadro
              etichetta={t('Cassa impegnata')}
              valore={t('{impegnata} su {cassa}', { impegnata: milioni(p.cassaImpegnata), cassa: milioni(p.cassa) })}
            />
            <Riquadro etichetta={t('Utile stimato')} valore={milioni(p.utile)} />
            <Riquadro etichetta={t('Fine della produzione')} valore={p.fine === null ? t('non nota') : quando(p.fine)} />
            <Riquadro
              etichetta={t('Fine delle vendite (stima)')}
              valore={p.fineVendite === null ? t('non nota') : quando(p.fineVendite)}
            />
          </div>
          <Nota>
            {t('In classifica per «{obiettivo}». È il migliore tra {n} ordini dei lotti provati: non è detto che sia il migliore possibile.', {
              obiettivo: OBIETTIVI[p.obiettivo].etichetta(),
              n: formattaNumero(p.prove),
            })}
          </Nota>

          <h4>{t('Che cosa fare, in ordine')}</h4>
          <ol className="passi">
            {r.pronti > 0 && (
              <li>{t('Consegna nel gioco i lavori già pronti ({n}): finché non li consegni le loro linee restano occupate.', { n: formattaNumero(r.pronti) })}</li>
            )}
            {acquisti.length > 0 && (
              <li>
                {t('Compra materiali e datacore: {n} oggetti diversi, con la lista per Multibuy.', { n: formattaNumero(acquisti.length) })}{' '}
                <button
                  onClick={() =>
                    copia(
                      acquisti.map((a) => `${nome(a.id)}\t${a.quantita}`).join('\n'),
                      t('Lista copiata: nel mercato del gioco apri «Multibuy» e incollala con Ctrl+V'),
                    )
                  }
                >
                  {t('Copia la lista per Multibuy')}
                </button>
              </li>
            )}
            {r.trasporto && <li>{t('Porta materiali e blueprint a {sistema}, dove costruisci.', { sistema: nomeSistema })}</li>}
            <li>{t('Avvia i lavori come nel calendario qui sotto: il primo {quando}.', { quando: quando(lavori[0]?.x.inizio ?? p.ora) })}</li>
            <li>
              {vendite
                ? t('Quando un lavoro finisce, consegnalo e vendi i prodotti come hai scelto (subito o con un ordine).')
                : t('Quando un lavoro finisce, consegnalo e metti i prodotti in vendita con un ordine.')}
            </li>
          </ol>

          <h4>{t('I lotti')}</h4>
          <div className="tabella-scorre">
            <table className="tabella">
              <thead>
                <tr>
                  <th scope="col">{t('Prodotto')}</th>
                  <th scope="col">{t('Cassa')}</th>
                  <th scope="col">{t('Utile')}</th>
                  <th scope="col">{t('Produzione')}</th>
                  <th scope="col">{t('Vendite fino a')}</th>
                  <th scope="col">{t('Note')}</th>
                </tr>
              </thead>
              <tbody>
                {p.lotti.map((l) => {
                  const c = l.scenario.calcolo
                  const inv = c.invenzione
                  return (
                    <tr key={l.candidato}>
                      <td>
                        <b>{nome(c.ricetta.prodotto)}</b>
                        <br />
                        {t('{run} run ({pezzi})', { run: formattaNumero(l.scenario.run), pezzi: testoPezzi(c.pezzi) })}
                      </td>
                      <td>{milioni(l.scenario.cassa)}</td>
                      <td>{milioni(l.scenario.utile)}</td>
                      <td>{t('{inizio} → {fine}', { inizio: quando(l.inizio), fine: quando(l.fineProduzione) })}</td>
                      <td>
                        {l.scenario.giorniVendita === 0
                          ? t('subito')
                          : l.fineVendite === null
                            ? t('non noto')
                            : quando(l.fineVendite)}
                      </td>
                      <td>
                        {l.ridotto && <div>{t('Ridotto: una parte delle risorse va ai lotti prima.')}</div>}
                        {inv && (
                          <div>
                            {t('Invenzione: {tentativi} tentativi, probabilità {pct} di avere tutte le copie; se ne escono meno, il lotto si riduce.', {
                              tentativi: formattaNumero(inv.tentativiPianificati),
                              pct: percentuale(inv.probabilitaRiuscita),
                            })}
                          </div>
                        )}
                        {l.scenario.scorte.length > 0 && <div>{t('Usa le tue scorte qui.')}</div>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <h4>{t('Calendario di linee e laboratori')}</h4>
          <div className="tabella-scorre">
            <table className="tabella">
              <thead>
                <tr>
                  <th scope="col">{t('Quando')}</th>
                  <th scope="col">{t('Dove')}</th>
                  <th scope="col">{t('Lavoro')}</th>
                  <th scope="col">{t('Run')}</th>
                </tr>
              </thead>
              <tbody>
                {lavori.map(({ x, prodotto }, i) => (
                  <tr key={i}>
                    <td>{t('{inizio} → {fine}', { inizio: quando(x.inizio), fine: quando(x.fine) })}</td>
                    <td>
                      {x.fase === 'produzione'
                        ? t('Linea {n}', { n: x.posto + 1 })
                        : t('Laboratorio {n}', { n: x.posto + 1 })}
                    </td>
                    <td>
                      {FASE[x.fase]()}: {x.fase === 'produzione' ? nome(prodotto) : nome(x.blueprint)}
                    </td>
                    <td>
                      {x.fase !== 'invenzione'
                        ? formattaNumero(x.run)
                        : x.run === 1
                          ? t('1 tentativo')
                          : t('{n} tentativi', { n: formattaNumero(x.run) })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="azioni">
            <button className="primario" onClick={onSegui}>
              {seguito ? t('Sostituisci il piano che segui') : t('Segui questo piano')}
            </button>
          </div>
        </>
      )}

      {p.esclusi.length > 0 && (
        <>
          <h4>{t('Rimasti fuori')}</h4>
          <ul>
            {p.esclusi.map((e) => (
              <li key={e.candidato}>
                <b>{nome(r.prodotti[e.candidato])}</b>: {motivo(e.motivo, nome(e.blueprint ?? 0), p.orizzonteGiorni)}
              </li>
            ))}
          </ul>
        </>
      )}

      <Nota>
        {t('Cassa: solo quella di adesso. Gli incassi delle vendite non pagano i lotti dopo; gli ISK fermi negli ordini di acquisto sono già fuori dal saldo e non li tolgo due volte. Le scorte e i blueprint servono a un lotto solo.')}
      </Nota>
      <Nota>
        {t('Linee e laboratori: quelli delle tue skill, occupati dai lavori in corso letti da CCP fino alla loro fine. Un blueprint originale fa un lavoro alla volta. I tempi di copia e invenzione sono quelli di base di CCP, senza le riduzioni di skill e struttura: una stima prudente.')}
      </Nota>
      {!r.lavoriNoti && (
        <Nota>{t('I lavori in corso non si sono letti (permesso mancante o CCP non risponde): conto libere tutte le linee e i laboratori.')}</Nota>
      )}
      {!r.scorteNote && <Nota>{t('Le scorte non si sono lette: il piano compra tutti i materiali.')}</Nota>}
      <Nota>
        {t('Per il T2 il piano conta le copie che servono come se l’invenzione andasse come previsto: la probabilità è scritta per ogni lotto. I valori dell’algoritmo sono PROVVISORI.')}
      </Nota>
    </div>
  )
}

// ---------- piano seguito ----------

function PianoSeguito({
  p,
  nomi,
  onSmetti,
}: {
  p: PianoSalvato
  nomi: Record<number, string>
  onSmetti: () => void
}) {
  const [stato, setStato] = useState<LottoRiconciliato[] | null | undefined>(undefined)
  const [errore, setErrore] = useState<string | null>(null)
  const [giro, setGiro] = useState(0)
  useEffect(() => {
    let vivo = true
    lavoriDelGioco(p.characterId)
      .then((l) => {
        if (!vivo) return
        setErrore(null)
        setStato(l === null ? null : riconcilia(p, l, Date.now()))
      })
      .catch((e: Error) => vivo && setErrore(e.message))
    return () => {
      vivo = false
    }
  }, [p, giro])
  const nome = (id: number) => nomi[id] ?? String(id)
  return (
    <div className="pannello blocco piano-seguito">
      <h3>{t('Il piano che segui')}</h3>
      <p className="piccolo">
        {t('Salvato il {quando}: {n} lotti, cassa prenotata {cassa} su {totale}. Il piano non tocca il gioco né il portafoglio: è un promemoria nel tuo browser.', {
          quando: quando(p.creato),
          n: formattaNumero(p.lotti.length),
          cassa: milioni(p.cassaImpegnata),
          totale: milioni(p.cassa),
        })}
      </p>
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {stato === null && <p className="tenue">{t('Per vedere a che punto sei serve il permesso dei lavori di industria.')}</p>}
      {stato === undefined && !errore && (
        <p className="tenue" role="status">
          {t('Leggo i lavori da CCP…')}
        </p>
      )}
      {stato && (
        <div className="tabella-scorre">
          <table className="tabella">
            <thead>
              <tr>
                <th scope="col">{t('Prodotto')}</th>
                <th scope="col">{t('Run')}</th>
                <th scope="col">{t('Stato')}</th>
                <th scope="col">{t('Lavori trovati nel gioco')}</th>
              </tr>
            </thead>
            <tbody>
              {stato.map((l, i) => (
                <tr key={i}>
                  <td>{nome(l.prodotto)}</td>
                  <td>{formattaNumero(p.lotti[i].run)}</td>
                  <td>{STATO[l.stato]()}</td>
                  <td>
                    {l.fasi
                      .map((f) =>
                        t('{fase} {avviati} su {pianificati}', {
                          fase: FASE[f.fase](),
                          avviati: formattaNumero(f.avviati),
                          pianificati: formattaNumero(f.pianificati),
                        }),
                      )
                      .join(' · ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="tenue piccolo">
        {t('Conto i lavori avviati dopo il salvataggio del piano, uno per lotto: un lavoro non vale per due lotti.')}
      </p>
      <div className="azioni">
        <button onClick={() => setGiro((g) => g + 1)}>{t('Rileggi i lavori')}</button>
        <button onClick={onSmetti}>{t('Smetti di seguire il piano')}</button>
      </div>
    </div>
  )
}

// ---------- pagina ----------

const leggiCassa = (testo: string) => (testo.trim() === '' ? NaN : Number(testo.replace(',', '.')) * 1_000_000)

export function PianoProduzione({ b, saldo, parametri }: { b: Base; saldo: number | null; parametri: ReactNode }) {
  const { imp } = b
  const fondo = imp.fondiPersonali[String(b.characterId)] ?? 0
  const [cassaTesto, setCassaTesto] = useState('')
  const [cassaErrata, setCassaErrata] = useState(false)
  useRiempiUnaVolta(saldo !== null, () =>
    setCassaTesto((v) => (v === '' ? String(Math.max(0, Math.floor((saldo! - fondo) / 1_000_000))) : v)),
  )
  const [risultato, setRisultato] = useState<Risultato | null>(null)
  const [avanzamento, setAvanzamento] = useState<string | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const [seguito, setSeguito] = useState<PianoSalvato | null>(() => leggiPiano(b.characterId))
  const [nomi, setNomi] = useState<Record<number, string>>({})
  // Ogni preparazione ha il suo numero: il risultato di una superata (o di un altro personaggio) non si mostra
  const ultima = useRef(0)

  useEffect(() => {
    caricaRicette()
      .then((d) => setNomi(d.nomi))
      .catch(() => {})
  }, [])

  const copia = async (testo: string, fatto: string) => {
    try {
      await navigator.clipboard.writeText(testo)
      setMessaggio(fatto)
    } catch {
      setMessaggio(t('Non riesco a copiare: scrivilo a mano'))
    }
    setTimeout(() => setMessaggio(null), 3000)
  }

  const prepara = async () => {
    if (!b.tasse) return
    const cassa = leggiCassa(cassaTesto)
    if (!(cassa > 0)) {
      setErrore(t('Scrivi quanta cassa può usare il piano, in milioni di ISK, maggiore di zero.'))
      setCassaErrata(true)
      document.getElementById('piano-cassa')?.focus()
      return
    }
    setErrore(null)
    setCassaErrata(false)
    setRisultato(null)
    const numero = ++ultima.current
    const personaggio = b.characterId
    const attuale = () => numero === ultima.current && personaggio === leggiSessione()?.characterId
    try {
      setAvanzamento(t('Leggo lavori in corso, blueprint e scorte…'))
      const bp = caricaBlueprintUnoPerUno(personaggio, true)
      if (!bp) {
        setErrore(t('Per il piano servono i tuoi blueprint: rifai il login con il permesso dei blueprint.'))
        return
      }
      const [lavori, blueprint, scorte] = await Promise.all([
        caricaLavori(personaggio).catch(() => null),
        bp,
        scorteNelSistema(personaggio, b.sistema).catch(() => null),
      ])
      if (!attuale()) return
      // Le copie già in un lavoro non sono disponibili; gli originali sì, quando il lavoro finisce
      const miei = riepilogoBlueprint(blueprint.elenco.filter((x) => x.originale || !x.lavoro))
      const r = await cercaDaCostruire(
        b.hub,
        b.sistema,
        cassa,
        {
          me: imp.me,
          te: imp.te,
          decryptor: 'auto',
          alpha: b.alpha,
          modoVendita: imp.venditaIndustria,
          tasse: b.tasse,
          skill: b.skill,
          miei,
          struttura: b.struttura,
          linee: b.linee,
          laboratori: b.laboratori,
        },
        {
          soloConSkill: true,
          livelloTech: imp.livelloIndustria,
          soloMiei: true,
          obiettivo: imp.obiettivoIndustria,
          orizzonteGiorni: imp.orizzonteIndustria,
        },
        (s) => attuale() && setAvanzamento(s),
      )
      if (!attuale()) return
      setAvanzamento(t('Metto insieme il piano…'))
      await new Promise((ok) => setTimeout(ok, 0))
      const { ris, pronti } = risorseAdesso(Date.now(), b, lavori, blueprint.elenco, scorte, cassa)
      const piano = pianifica(
        r.proposte.map((x) => ({ dati: x.dati, runDaSolo: x.scelto.run })),
        ris,
        imp.obiettivoIndustria,
      )
      if (!attuale()) return
      setRisultato({
        piano,
        prodotti: r.proposte.map((x) => x.dati.ricetta.prodotto),
        nomi: r.nomi,
        pronti,
        scorteNote: scorte !== null,
        lavoriNoti: lavori !== null,
        trasporto: b.sistema !== b.hub.sistema,
      })
      registraUso('industria')
    } catch (e) {
      if (attuale()) setErrore((e as Error).message)
    } finally {
      if (numero === ultima.current) setAvanzamento(null)
    }
  }

  const segui = () => {
    if (!risultato) return
    const s = salvabile(risultato.piano, b.characterId, b.sistema)
    scriviPiano(b.characterId, s)
    setSeguito(s)
  }
  const smetti = () => {
    scriviPiano(b.characterId, null)
    setSeguito(null)
  }

  return (
    <>
      <h2>{t('Piano di produzione')}</h2>
      <p className="tenue">
        {t('Metto insieme i lotti migliori sulle stesse risorse: una cassa sola, le tue scorte dove costruisci, i tuoi blueprint, le linee di produzione e i laboratori, in fila nel tempo. Un piano non spende niente: comprare, avviare e consegnare i lavori lo fai tu nel gioco.')}
      </p>
      {seguito && <PianoSeguito p={seguito} nomi={nomi} onSmetti={smetti} />}
      {parametri}
      <div className="filtri">
        <label>
          <span className={`etichetta ${cassaErrata ? 'da-correggere' : ''}`}>
            {t('Cassa per il piano (milioni ISK)')} {cassaErrata && <em>{t('da correggere')}</em>}
          </span>
          <input
            id="piano-cassa"
            inputMode="decimal"
            value={cassaTesto}
            aria-invalid={cassaErrata || undefined}
            aria-describedby="piano-cassa-nota"
            onChange={(e) => {
              setCassaTesto(e.target.value)
              setCassaErrata(false)
            }}
          />
        </label>
        <button className="primario" onClick={prepara} disabled={!b.tasse || avanzamento !== null || b.miei === null}>
          {avanzamento ? t('Preparo…') : risultato ? t('Prepara di nuovo') : t('Prepara il piano')}
        </button>
      </div>
      <p id="piano-cassa-nota" className="tenue piccolo">
        {saldo === null
          ? t('Proposta: il tuo saldo meno il fondo per la nave.')
          : t('Proposta: il saldo {saldo} meno il fondo per la nave {fondo}. Gli ISK negli ordini di acquisto sono già fuori dal saldo.', {
              saldo: milioni(saldo),
              fondo: milioni(fondo),
            })}{' '}
        {t('Il piano usa solo i blueprint che hai e gli oggetti che sai già costruire.')}
      </p>
      {b.miei === null && (
        <p className="segnale attenzione" role="status">
          <span aria-hidden="true">⚠️</span> <span className="visivamente-nascosto">{t('Attenzione:')} </span>
          {t('Per il piano servono i tuoi blueprint: rifai il login con il permesso dei blueprint.')}
        </p>
      )}
      {avanzamento && (
        <div className="avanzamento" role="status">
          <span className="rotella" aria-hidden="true" /> {avanzamento}
        </div>
      )}
      {(errore || b.errore) && (
        <div className="errore" role="alert">
          {errore ?? b.errore}
        </div>
      )}
      {messaggio && (
        <p className="segnale" role="status">
          {messaggio}
        </p>
      )}
      {risultato && (
        <PianoProposto r={risultato} nomeSistema={b.nomeSistema} seguito={seguito !== null} onSegui={segui} copia={copia} />
      )}
    </>
  )
}
