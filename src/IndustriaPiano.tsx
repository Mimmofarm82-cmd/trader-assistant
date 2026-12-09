// Pagina «Piano di produzione»: più lotti sulle stesse risorse (una cassa, le scorte dove costruisci,
// i blueprint, le linee di produzione e i laboratori), in fila nel tempo.
// Il piano non spende e non avvia niente: comprare, avviare e consegnare i lavori lo fa il giocatore
// nel gioco. Il piano che sceglie di seguire resta nel suo browser e si confronta con i lavori letti da CCP.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { caricaBlueprintUnoPerUno, riepilogoBlueprint, type BlueprintIndividuale } from './lib/blueprint'
import { formattaBreve, formattaNumero } from './lib/esi'
import { leggiSessione } from './lib/eveAuth'
import { caricaRicette } from './lib/industria'
import { caricaLavori, type Lavori } from './lib/lavori'
import { locale, t } from './lib/lingua'
import { cercaDaCostruire, viaggioDaHub } from './lib/lotto'
import { nomeLuogo, scorteConLuogo } from './lib/magazzino'
import { scortePerLuogo } from './lib/opportunita'
import {
  acquistiPiano,
  copieDai,
  pianifica,
  riconcilia,
  salvabile,
  type FaseLavoro,
  type EsitoInvenzione,
  type LottoRiconciliato,
  type MotivoEscluso,
  type Piano,
  type PianoSalvato,
  type RisorsePiano,
  type Spostamento,
  type StatoLottoPiano,
} from './lib/piano'
import { copieLibere, lavoriDelGioco, leggiPiano, scriviPiano } from './lib/pianoSeguito'
import { useRiempiUnaVolta } from './lib/riempiUnaVolta'
import { OBIETTIVI, testoGiorni, testoPezzi } from './lib/testiLotto'
import { eLuogoDiLavoro, posizione, radiceDi, sistemiDi, type Posizione } from './lib/strutturaIndustria'
import { registraUso } from './lib/traguardi'
import { verificaAcquisti, type VerificaAcquisti } from './lib/verificaAcquisti'
import type { Hub } from './config'
import type { Base } from './Industria'

const milioni = (n: number) => formattaBreve(n) + ' ISK'
const quando = (ms: number) =>
  Number.isFinite(ms)
    ? new Date(ms).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : t('non noto')
const percentuale = (x: number) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(x)

// ---------- dati letti da CCP ----------

interface LetturaAsset {
  qui: Map<number, number> // materiali sul posto: nella struttura scelta, o (senza) in tutto il sistema
  radici: Map<number, number> // ogni oggetto → la stazione o struttura dove sta
  sistemi: Map<number, number | null> // ogni stazione o struttura → il suo sistema
}

/** Scorte sul posto e dove sta ogni oggetto; null se il login non ha il permesso degli asset. */
async function letturaAsset(characterId: number, sistema: number, scelta: number | null): Promise<LetturaAsset | null> {
  const p = scorteConLuogo(characterId)
  if (!p) return null
  const { scorte, radici } = await p
  const sistemi = await sistemiDi([...scorte.map((s) => s.luogo), ...radici.values()].filter(eLuogoDiLavoro))
  const qui = scelta !== null ? new Set([scelta]) : new Set([...sistemi].filter(([, s]) => s === sistema).map(([l]) => l))
  return { qui: scortePerLuogo(scorte, qui).qui, radici, sistemi }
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
  dove: (x: BlueprintIndividuale) => Posizione,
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
  // Un originale che non è dove costruisci è libero dopo lo spostamento; il piano dice di portarlo
  const originali = new Map<number, number[]>()
  const luoghiOriginali = new Map<number, (number | null)[]>()
  for (const x of blueprint) {
    if (!x.originale) continue
    const v = originali.get(x.typeId) ?? []
    const l = luoghiOriginali.get(x.typeId) ?? []
    const d = dove(x)
    for (let i = 0; i < x.quantita; i++) {
      v.push((x.lavoro ? Math.max(ora, x.lavoro.fine) : ora) + d.ore * 3_600_000)
      l.push(d.fuori)
    }
    originali.set(x.typeId, v)
    luoghiOriginali.set(x.typeId, l)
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
      luoghiOriginali,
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
    case 'copie':
      return t('le copie di {blueprint} che hai sono già usate dai lotti prima, e non hai l’originale per farne altre.', { blueprint: nomeBlueprint })
    case 'cassa':
      return t('la cassa che resta non basta nemmeno per un run.')
    case 'linee':
      return t('linee o laboratori già presi dai lotti prima: non finisce entro {giorni}.', { giorni: testoGiorni(giorni) })
    case 'non-rende':
      return t('con le risorse che restano non rende abbastanza.')
  }
}

/** Com'è andata l'invenzione di un lotto, in breve. */
function testoEsito(e: EsitoInvenzione): string {
  const uscite =
    e.usciti !== null && e.necessari !== null
      ? t('uscite {usciti} su {necessari}', { usciti: formattaNumero(e.usciti), necessari: formattaNumero(e.necessari) })
      : e.runDisponibili !== null
        ? t('copie libere per {n} run', { n: formattaNumero(e.runDisponibili) })
        : ''
  switch (e.esito) {
    case 'in-attesa':
      return t('da consegnare: l’esito si sa dopo')
    case 'riuscita':
      return uscite ? t('bastano ({uscite})', { uscite }) : t('bastano')
    case 'scarsa':
      return t('non bastano ({uscite}): {n} run possibili', { uscite, n: formattaNumero(e.runPossibili ?? 0) })
    case 'da-verificare':
      return t('consegnate: controlla nel gioco quante sono uscite')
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
  trasporto: boolean // i materiali comprati nell'hub vanno portati dove costruisci
  dove: string // la struttura scelta, o il sistema
  // Disponibilità sul posto: verificata solo con la struttura esatta, gli asset letti e ogni blueprint usato localizzato
  sulPosto: { verificata: boolean; struttura: boolean; asset: boolean; blueprintIgnoti: number }
  spostamenti: (Spostamento & { quanti: number })[] // blueprint da portare, uniti per tipo e luogo
  luoghi: Record<number, string> // nomi dei luoghi da cui portarli
}

/** Gli spostamenti uniti per tipo di blueprint e luogo di partenza. */
function unisciSpostamenti(v: Spostamento[]): (Spostamento & { quanti: number })[] {
  const m = new Map<string, Spostamento & { quanti: number }>()
  for (const x of v) {
    const k = `${x.blueprint}:${x.da}`
    const c = m.get(k)
    if (c) c.quanti++
    else m.set(k, { ...x, quanti: 1 })
  }
  return [...m.values()]
}

/**
 * Controllo finale sugli ordini veri: per ogni oggetto da comprare, gli ordini di vendita di adesso nella
 * stazione dell'hub, il prezzo limite, i pezzi che mancano e la cassa del piano rifatta con i costi veri.
 */
function VerificaOrdini({ p, hub, nome }: { p: Piano; hub: Hub; nome: (id: number) => string }) {
  const [v, setV] = useState<VerificaAcquisti | null>(null)
  const [leggo, setLeggo] = useState(false)
  const [errore, setErrore] = useState<string | null>(null)
  const verifica = async () => {
    setLeggo(true)
    setErrore(null)
    try {
      setV(await verificaAcquisti(hub, acquistiPiano(p), p.cassaImpegnata, p.cassa))
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setLeggo(false)
    }
  }
  const isk = (n: number | null) => (n === null ? '—' : milioni(n))
  return (
    <div className="verifica-acquisti">
      <h4>{t('Acquisti sugli ordini veri')}</h4>
      <p className="tenue piccolo">
        {v
          ? t('Verificati sugli ordini di vendita di {hub} il {quando}. Gli ordini cambiano di continuo: è una fotografia di quel momento.', {
              hub: hub.nome,
              quando: quando(v.ora),
            })
          : t('Non verificati: il piano usa i prezzi aggregati di Fuzzwork. Prima di comprare controlla gli ordini veri di {hub}.', { hub: hub.nome })}
      </p>
      <button onClick={verifica} disabled={leggo}>
        {leggo ? t('Leggo gli ordini…') : v ? t('Verifica di nuovo') : t('Verifica gli acquisti sugli ordini veri')}
      </button>
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {v && (
        <>
          <p className={v.basta ? 'stato-ok' : 'negativo'} role="status">
            {v.basta
              ? '✔ ' +
                t('Si trova tutto e la cassa basta: costo vero {vero} contro la stima {stima}; il piano con i costi veri impegna {cassa} su {disponibile}.', {
                  vero: milioni(v.totaleVero),
                  stima: milioni(v.totaleStimato),
                  cassa: milioni(v.cassaVera),
                  disponibile: milioni(p.cassa),
                })
              : v.incompleti > 0
                ? v.incompleti === 1
                  ? t('Non si trova tutto: per un oggetto a {hub} ci sono meno pezzi in vendita di quelli che servono. Compra altrove, usa un ordine di acquisto o prepara un piano più piccolo.', {
                      hub: hub.nome,
                    })
                  : t('Non si trova tutto: per {n} oggetti a {hub} ci sono meno pezzi in vendita di quelli che servono. Compra altrove, usa un ordine di acquisto o prepara un piano più piccolo.', {
                      n: formattaNumero(v.incompleti),
                      hub: hub.nome,
                    })
                : t('Con i prezzi veri la cassa non basta: il piano impegnerebbe {cassa} su {disponibile}. Prepara il piano con meno cassa o aspetta prezzi migliori.', {
                    cassa: milioni(v.cassaVera),
                    disponibile: milioni(p.cassa),
                  })}
          </p>
          <div className="tabella-scorre">
            <table className="tabella">
              <thead>
                <tr>
                  <th scope="col">{t('Oggetto')}</th>
                  <th scope="col">{t('Da comprare')}</th>
                  <th scope="col">{t('In vendita')}</th>
                  <th scope="col">{t('Prezzo limite')}</th>
                  <th scope="col">{t('Costo vero')}</th>
                  <th scope="col">{t('Stima del piano')}</th>
                  <th scope="col">{t('Mancano')}</th>
                </tr>
              </thead>
              <tbody>
                {v.righe.map((x) => (
                  <tr key={x.id}>
                    <td>{nome(x.id)}</td>
                    <td>{formattaNumero(x.quantita)}</td>
                    <td>{formattaNumero(x.disponibili)}</td>
                    <td>{x.prezzoLimite === null ? '—' : formattaNumero(x.prezzoLimite)}</td>
                    <td>{isk(x.costoVero)}</td>
                    <td>{isk(x.stimato)}</td>
                    <td className={x.mancano > 0 ? 'negativo' : ''}>{x.mancano > 0 ? formattaNumero(x.mancano) : t('nessuno')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="tenue piccolo">
            {t('Prezzo limite: il prezzo più alto da accettare (in ISK per pezzo) per avere tutti i pezzi coperti, comprando dai venditori più economici di {hub}. Il costo vero conta solo i pezzi coperti.', { hub: hub.nome })}
          </p>
        </>
      )}
    </div>
  )
}

function PianoProposto({
  r,
  hub,
  nomeSistema,
  seguito,
  onSegui,
  copia,
}: {
  r: Risultato
  hub: Hub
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
              etichetta={t('Materiali e blueprint sul posto')}
              valore={r.sulPosto.verificata ? t('verificati') : t('non verificati')}
            />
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
            {r.trasporto && acquisti.length > 0 && (
              <li>{t('Porta i materiali comprati nell’hub a {luogo}, dove costruisci.', { luogo: r.dove })}</li>
            )}
            {r.spostamenti.map((x) => (
              <li key={`${x.blueprint}:${x.da}`}>
                {t('Porta {blueprint} ({n}) da {da} a {luogo}: il piano conta il tempo del viaggio prima del suo primo lavoro.', {
                  blueprint: nome(x.blueprint),
                  n: formattaNumero(x.quanti),
                  da: r.luoghi[x.da] ?? String(x.da),
                  luogo: r.dove,
                })}
              </li>
            ))}
            <li>{t('Avvia i lavori come nel calendario qui sotto: il primo {quando}.', { quando: quando(lavori[0]?.x.inizio ?? p.ora) })}</li>
            <li>
              {vendite
                ? t('Quando un lavoro finisce, consegnalo e vendi i prodotti come hai scelto (subito o con un ordine).')
                : t('Quando un lavoro finisce, consegnalo e metti i prodotti in vendita con un ordine.')}
            </li>
          </ol>

          {acquisti.length > 0 && <VerificaOrdini p={p} hub={hub} nome={nome} />}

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
      {!r.sulPosto.verificata && (
        <p className="segnale attenzione" role="status">
          <span aria-hidden="true">⚠️</span> <span className="visivamente-nascosto">{t('Attenzione:')} </span>
          {!r.sulPosto.struttura
            ? t('Disponibilità sul posto non verificata: non hai scelto la stazione o struttura esatta dove costruisci, quindi conto materiali e blueprint di tutto il sistema {sistema}. Sceglila qui sopra, in «Costruisci a».', { sistema: nomeSistema })
            : !r.sulPosto.asset
              ? t('Disponibilità sul posto non verificata: non ho letto i tuoi oggetti (permesso degli asset), quindi non so dove stanno materiali e blueprint.')
              : t('Disponibilità sul posto non verificata: non so dove stanno {n} blueprint che il piano usa (per esempio in una struttura che non posso leggere). Controlla nel gioco che siano a {luogo}.', {
                  n: formattaNumero(r.sulPosto.blueprintIgnoti),
                  luogo: r.dove,
                })}
        </p>
      )}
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
    Promise.all([lavoriDelGioco(p.characterId), copieLibere(p.characterId).catch(() => null)])
      .then(([l, copie]) => {
        if (!vivo) return
        setErrore(null)
        setStato(l === null ? null : riconcilia(p, l, Date.now(), copie))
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
                <th scope="col">{t('Copie T2 inventate')}</th>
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
                  <td>{l.invenzione ? testoEsito(l.invenzione) : '—'}</td>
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
      const [lavori, blueprint, asset] = await Promise.all([
        caricaLavori(personaggio).catch(() => null),
        bp,
        letturaAsset(personaggio, b.sistema, b.luogo).catch(() => null),
      ])
      if (!attuale()) return
      // Dove sta ogni blueprint rispetto alla struttura dove costruisci
      const radiciBp = blueprint.elenco.map((x) => radiceDi(x, asset?.radici ?? null))
      const sistemiBp = asset ? asset.sistemi : await sistemiDi(radiciBp.filter((x): x is number => x !== null))
      const posizioni = new Map(
        blueprint.elenco.map((x, i) => {
          const r = radiciBp[i]
          return [x.itemId, posizione(r, r === null ? null : (sistemiBp.get(r) ?? null), b.sistema, b.luogo)] as const
        }),
      )
      const dove = (x: BlueprintIndividuale) => posizioni.get(x.itemId) ?? { fuori: null, ore: 0, verificata: false }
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
        b.luogo,
      )
      if (!attuale()) return
      setAvanzamento(t('Metto insieme il piano…'))
      await new Promise((ok) => setTimeout(ok, 0))
      const ora = Date.now()
      const { ris, pronti } = risorseAdesso(ora, b, lavori, blueprint.elenco, asset?.qui ?? null, cassa, dove)
      const candidati = r.proposte.map((x) => ({ dati: x.dati, runDaSolo: x.scelto.run }))
      const perItem = new Map(blueprint.elenco.map((x) => [x.itemId, dove(x)]))
      ris.copie = copieDai(candidati, ora, (id) => (id === null ? { fuori: null, ore: 0 } : (perItem.get(id) ?? { fuori: null, ore: 0 })))
      const piano = pianifica(candidati, ris, imp.obiettivoIndustria)
      // Disponibilità sul posto dei blueprint che il piano usa
      const tipiUsati = new Set(piano.lotti.flatMap((l) => [l.scenario.calcolo.ricetta.blueprint, ...l.lavori.map((x) => x.blueprint)]))
      const blueprintIgnoti = blueprint.elenco.filter((x) => tipiUsati.has(x.typeId) && !dove(x).verificata).length
      const spostamenti = unisciSpostamenti(piano.spostamenti)
      const daNominare = [...new Set(spostamenti.map((x) => x.da))]
      const nomiLuoghi = await Promise.all(daNominare.map((id) => nomeLuogo(id)))
      if (!attuale()) return
      setRisultato({
        piano,
        prodotti: r.proposte.map((x) => x.dati.ricetta.prodotto),
        nomi: r.nomi,
        pronti,
        scorteNote: asset !== null,
        lavoriNoti: lavori !== null,
        trasporto: viaggioDaHub(b.hub, b.sistema, b.luogo).trasporto,
        dove: b.nomeLuogo ?? b.nomeSistema,
        sulPosto: {
          verificata: b.luogo !== null && asset !== null && blueprintIgnoti === 0,
          struttura: b.luogo !== null,
          asset: asset !== null,
          blueprintIgnoti,
        },
        spostamenti,
        luoghi: Object.fromEntries(daNominare.map((id, i) => [id, nomiLuoghi[i]])),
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
    const s = salvabile(risultato.piano, b.characterId, b.sistema, risultato.nomi)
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
        <PianoProposto key={risultato.piano.ora} r={risultato} hub={b.hub} nomeSistema={b.nomeSistema} seguito={seguito !== null} onSegui={segui} copia={copia} />
      )}
    </>
  )
}
