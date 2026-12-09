// Contabilità per lotto: da dove arriva ogni utile o perdita, verificabile riga per riga.
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { HUB } from './config'
import { formattaData, formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { dataOra, nomiOggetti, scaricaCsv } from './lib/esporta'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'
import {
  costruisciLotti,
  type Contabilita,
  type Lotto,
  type MancaCosto,
  type OrigineDichiarata,
  type OrigineLotto,
  type ProduzioneContabile,
  type StatoTassa,
} from './lib/lotti'
import { aggiornaLavoriRegistrati, leggiLavoriRegistrati, produzioniContabili } from './lib/consuntivoIndustria'
import { caricaRicette } from './lib/industria'
import { leggiFisico, nomeLuogo, prezziFuzzwork } from './lib/magazzino'
import { riconciliaPosizioni, type Riconciliazione, type StatoPosizione } from './lib/posizioni'
import { sequenzaManuale, type Tranche } from './lib/capitale'
import { testoPerIlGioco } from './lib/prezzi'
import { copiaTesto } from './lib/copia'
import { leggiOrigini, ORIGINI, salvaOrigine } from './lib/origini'
import { calcolaLiquidazione, richiesteDaLotti, type RisultatoLiquidazione } from './lib/liquidazione'
import { aggiornaStorico, type StoricoLetto } from './lib/profitti'
import { buchi } from './lib/letturaStorico'
import { esiGet } from './lib/esi'
import { tasseDelPersonaggio } from './lib/tasse'
import LiberaIsk, { type OrdineMioBreve } from './LiberaIsk'
import SimulaScenario from './SimulaScenario'

export const nomeStatoTassa = (s: StatoTassa) =>
  ({
    confermata: '',
    stimata: t('stimata'),
    'non-assegnata': t('non assegnata'),
    mancante: t('non trovata'),
    'non-disponibile': t('registro non letto'),
  })[s]

/** Quanto è completo lo storico letto: buchi nei periodi e vendite senza tassa. */
function AvvisoCopertura({ storico, conti }: { storico: StoricoLetto; conti: Contabilita }) {
  const prima = conti.lotti.reduce<string | null>((m, l) => (m === null || l.data < m ? l.data : m), null)
  // Fino all'ultima lettura: dopo non è stato letto niente, ma non manca niente di quello che mostro
  const adesso = storico.copertura.ultimaLettura?.quando ?? new Date().toISOString()
  const mancaR = prima ? buchi(storico.copertura.registro, prima, adesso) : []
  const mancaT = prima ? buchi(storico.copertura.transazioni, prima, adesso) : []
  const ultima = !storico.completo.transazioni || !storico.completo.registro
  if (!ultima && conti.utileCompleto && !mancaR.length && !mancaT.length) return null
  const periodo = (x: { da: string; a: string }) => `${formattaData(x.da)}–${formattaData(x.a)}`
  return (
    <div className="avviso-copertura pannello blocco" role="status">
      <strong>{t('Conti incompleti')}</strong>
      <ul className="piccolo">
        {ultima && <li>{t('L’ultima lettura da CCP non è arrivata tutta (una pagina è mancata o i dati sono cambiati a metà): riprova fra qualche minuto.')}</li>}
        {conti.venditeSenzaTassa > 0 && (
          <li>
            {t('{n} vendite senza la loro tassa di vendita: il loro risultato non comprende la tassa, quindi l’utile è più alto del vero. Non stimo la tassa con le tariffe di oggi, che possono essere diverse da quelle di allora.', { n: formattaNumero(conti.venditeSenzaTassa) })}
          </li>
        )}
        {mancaR.length > 0 && (
          <li>{t('Registro del portafoglio non letto per intero in questi periodi: {periodi}.', { periodi: mancaR.slice(0, 4).map(periodo).join(', ') })}</li>
        )}
        {mancaT.length > 0 && (
          <li>{t('Compravendite non lette per intero in questi periodi: {periodi}.', { periodi: mancaT.slice(0, 4).map(periodo).join(', ') })}</li>
        )}
      </ul>
      <p className="tenue piccolo">{t('CCP conserva circa 30 giorni: i periodi più vecchi si recuperano solo da un backup fatto allora.')}</p>
    </div>
  )
}

export const nomeOrigine = (o: OrigineLotto) =>
  ({
    trading: t('Comprato per trading'),
    estratto: t('Estratto (mining)'),
    prodotto: t('Prodotto (industria)'),
    dono: t('Dono o trasferimento'),
    sconosciuto: t('Origine sconosciuta'),
  })[o]

const PAGINA = 50

type Filtro = 'aperti' | 'tutti' | 'senza-costo' | 'industria'

const MANCA: Record<MancaCosto, () => string> = {
  materiali: () => t('materiali senza acquisto documentato'),
  ricetta: () => t('ricetta o ME del blueprint non noti'),
  'tassa-lavoro': () => t('tassa del lavoro non letta'),
  scienza: () => t('costo dell’invenzione non noto'),
}

export default function Lotti({ characterId, attiva }: { characterId: number; attiva: boolean }) {
  const imp = useImpostazioni()
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  const [storico, setStorico] = useState<StoricoLetto | null>(null)
  const [nomi, setNomi] = useState<Map<number, string>>(new Map())
  const [offerte, setOfferte] = useState<Map<number, number> | null>(null)
  const [origini, setOrigini] = useState(leggiOrigini)
  // Lavori di industria per il consuntivo: letti da CCP (se c'è il permesso) e salvati nel browser
  const [produzioni, setProduzioni] = useState<ProduzioneContabile[]>([])
  const [errore, setErrore] = useState<string | null>(null)
  const [erroreOfferte, setErroreOfferte] = useState(false)
  const [caricamento, setCaricamento] = useState(false)
  const [filtro, setFiltro] = useState<Filtro>('aperti')
  const [quanti, setQuanti] = useState(PAGINA)

  const carica = useCallback(async () => {
    setCaricamento(true)
    try {
      const [s, lavori, ricette] = await Promise.all([
        aggiornaStorico(characterId),
        aggiornaLavoriRegistrati(characterId).catch(() => null),
        caricaRicette().catch(() => null),
      ])
      const prod = ricette ? produzioniContabili(lavori ?? leggiLavoriRegistrati(), ricette.ricette) : []
      setStorico(s)
      setProduzioni(prod)
      setErrore(null)
      const ids = [...new Set([...s.transazioni.map((x) => x.type_id), ...prod.map((p) => p.prodotto)])]
      if (ids.length) setNomi(await nomiOggetti(ids))
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCaricamento(false)
    }
  }, [characterId])

  useEffect(() => {
    if (attiva) carica()
  }, [attiva, carica])

  const conti: Contabilita | null = useMemo(
    () => (storico ? costruisciLotti(storico.transazioni, storico.registro, origini, storico.copertura.registro, produzioni) : null),
    [storico, origini, produzioni],
  )

  // Quanto offrono adesso i compratori nell'hub per la merce rimasta: una stima, non un incasso
  const tipiResidui = useMemo(
    () => [...new Set((conti?.lotti ?? []).filter((l) => l.quantitaResidua > 0).map((l) => l.typeId))].sort((a, b) => a - b),
    [conti],
  )
  useEffect(() => {
    if (!tipiResidui.length) return setOfferte(new Map())
    let vivo = true
    prezziFuzzwork(hub.stazione, tipiResidui)
      .then((p) => {
        if (!vivo) return
        const m = new Map<number, number>()
        for (const id of tipiResidui) {
          const b = Number(p[id]?.buy?.max ?? 0)
          if (b > 0) m.set(id, b)
        }
        setOfferte(m)
        setErroreOfferte(false)
      })
      .catch(() => vivo && setErroreOfferte(true))
    return () => {
      vivo = false
    }
  }, [tipiResidui, hub.stazione])

  const valutazione = useMemo(() => {
    if (!conti || !offerte) return null
    let valore = 0
    let senzaOfferta = 0
    for (const l of conti.lotti)
      if (l.quantitaResidua > 0) {
        const b = offerte.get(l.typeId)
        if (b) valore += b * l.quantitaResidua
        else senzaOfferta += l.quantitaResidua
      }
    return { valore, senzaOfferta }
  }, [conti, offerte])

  const nome = (id: number) => nomi.get(id) ?? t('Oggetto {id}', { id })

  const visibili = (conti?.lotti ?? []).filter((l) =>
    filtro === 'aperti'
      ? l.quantitaResidua > 0
      : filtro === 'senza-costo'
        ? l.costo === null
        : filtro === 'industria'
          ? l.industria !== undefined
          : true,
  )
  const lottiIndustriali = (conti?.lotti ?? []).filter((l) => l.industria !== undefined).length

  const esporta = () => {
    if (!conti) return
    const righe: (string | number | null)[][] = []
    for (const l of [...conti.lotti].reverse()) {
      const base = [
        l.id,
        nome(l.typeId),
        nomeOrigine(l.origine),
        dataOra(l.data),
        l.transazioneAcquisto ?? null,
        l.quantitaIniziale,
        l.prezzoAcquisto,
        l.costo,
      ]
      for (const v of l.vendite)
        righe.push([...base, dataOra(v.data), v.transazione, v.quantita, v.prezzo, v.incasso, v.costo, v.tassa,
          nomeStatoTassa(v.statoTassa), v.risultato])
      if (l.quantitaResidua > 0)
        righe.push([...base, t('ancora da vendere'), null, l.quantitaResidua, null, null, l.costoResiduo, null, '', null])
    }
    scaricaCsv(
      `contabilita-lotti-${new Date().toISOString().slice(0, 10)}.csv`,
      [t('Lotto'), t('Oggetto'), t('Origine'), t('Data acquisto (ora di EVE)'), t('Transazione di acquisto'),
        t('Pezzi iniziali'), t('Prezzo di acquisto (ISK)'), t('Costo del lotto (ISK)'), t('Data vendita (ora di EVE)'),
        t('Transazione di vendita'), t('Pezzi'), t('Prezzo di vendita (ISK)'), t('Incasso (ISK)'), t('Costo attribuito (ISK)'),
        t('Tassa di vendita (ISK)'), t('Tassa'), t('Risultato (ISK)')],
      righe,
    )
  }

  const segno = (n: number) => (n >= 0 ? 'positivo' : 'negativo')
  const senzaCosto = conti ? (Object.entries(conti.ricavoSenzaCosto) as [OrigineDichiarata, number][]).filter(([, v]) => v !== 0) : []

  return (
    <section className="lotti">
      <div className="ordini-testata">
        <h2>{t('Contabilità per lotto')}</h2>
        <button onClick={carica} disabled={caricamento}>
          {caricamento ? t('Calcolo…') : t('Aggiorna')}
        </button>
      </div>
      <p className="tenue piccolo">
        {t('Ogni acquisto è un lotto. Metodo FIFO: ogni vendita consuma prima i pezzi comprati per primi dello stesso oggetto, in qualsiasi stazione. Prezzi e pezzi vengono dalle transazioni; dal registro del portafoglio prendo solo tasse e commissioni, così niente è contato due volte.')}
      </p>

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {!conti && caricamento && <p className="tenue">{t('Calcolo…')}</p>}

      {conti && (
        <>
          <div className="riepilogo">
            <div className="riquadro">
              <div className={`etichetta ${conti.utileCompleto ? '' : 'da-correggere'}`}>
                {t('Utile realizzato')} {!conti.utileCompleto && <em>{t('incompleto')}</em>}
              </div>
              <div className={`valore isk-piccolo ${segno(conti.utileRealizzato)}`}>{formattaIsk(conti.utileRealizzato)}</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('Capitale impegnato')}</div>
              <div className="valore isk-piccolo">{formattaIsk(conti.capitaleImpegnato)}</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('Merce non venduta, valutata')}</div>
              <div className="valore isk-piccolo">
                {valutazione ? formattaIsk(valutazione.valore) : erroreOfferte ? t('non disponibile') : '…'}
              </div>
            </div>
          </div>

          <AvvisoCopertura storico={storico!} conti={conti} />

          <ul className="piccolo voci-conto">
            <li>
              {t('Utile realizzato: incassi delle vendite − costo dei pezzi venduti − tasse di vendita assegnate, solo per la merce comprata. Il prezzo di un tuo ordine di vendita ancora aperto non conta: diventa utile quando si vende.')}
            </li>
            <li>
              {t('Capitale impegnato: quanto hai pagato i {n} pezzi comprati e non ancora venduti.', { n: formattaNumero(conti.pezziResidui) })}
            </li>
            <li>
              {t('Merce non venduta, valutata: pezzi rimasti × miglior offerta di acquisto a {hub} adesso (Fuzzwork), prima delle tasse. È una stima, non un incasso.', { hub: hub.nome })}
              {valutazione && valutazione.senzaOfferta > 0 &&
                ' ' + t('{n} pezzi non hanno compratori: valutati zero.', { n: formattaNumero(valutazione.senzaOfferta) })}
            </li>
            <li>
              {t('Commissioni del broker non assegnate: {isk}. CCP non dice a quale ordine appartengono, quindi non le attribuisco a un lotto.', { isk: formattaIsk(conti.commissioniNonAssegnate) })}
            </li>
            {conti.tasseNonAssegnate !== 0 && (
              <li>
                {t('Tasse di vendita non assegnate: {isk}, perché nello stesso secondo c\'erano più vendite.', { isk: formattaIsk(conti.tasseNonAssegnate) })}
              </li>
            )}
            {conti.tasseStimate !== 0 && (
              <li>
                {t('Tasse assegnate per orario (stimate): {isk}. Sono segnate con * nei lotti.', { isk: formattaIsk(conti.tasseStimate) })}
              </li>
            )}
            <li>
              <strong>
                {t('Risultato del trading dopo i costi non assegnati: {isk}', {
                  isk: formattaIsk(conti.utileRealizzato - conti.commissioniNonAssegnate - conti.tasseNonAssegnate),
                })}
              </strong>
              {conti.venditeTassaNonTrovata > 0 &&
                ' ' + t('Incompleto: mancano le tasse di {n} vendite, quindi è più alto del vero.', { n: formattaNumero(conti.venditeTassaNonTrovata) })}
            </li>
            {senzaCosto.map(([o, v]) => (
              <li key={o}>
                {t('Ricavo netto da merce senza acquisto salvato ({origine}): {isk}. Non è utile di trading: il costo non è noto.', {
                  origine: nomeOrigine(o),
                  isk: formattaIsk(v),
                })}
              </li>
            ))}
            {conti.transazioniDoppie > 0 && (
              <li>{t('{n} transazioni doppie scartate.', { n: formattaNumero(conti.transazioniDoppie) })}</li>
            )}
          </ul>

          {produzioni.length > 0 && (
            <div className="pannello blocco">
              <h3>{t('Industria: consuntivo dei lotti prodotti')}</h3>
              <div className="riepilogo">
                <div className="riquadro">
                  <div className={`etichetta ${conti.utileIndustrialeCompleto ? '' : 'da-correggere'}`}>
                    {t('Utile industriale')} {!conti.utileIndustrialeCompleto && <em>{t('incompleto')}</em>}
                  </div>
                  <div className={`valore isk-piccolo ${segno(conti.utileIndustriale)}`}>{formattaIsk(conti.utileIndustriale)}</div>
                </div>
                <div className="riquadro">
                  <div className={`etichetta ${conti.capitaleInProduzioneCompleto ? '' : 'da-correggere'}`}>
                    {t('In produzione')} {!conti.capitaleInProduzioneCompleto && <em>{t('incompleto')}</em>}
                  </div>
                  <div className="valore isk-piccolo">{formattaIsk(conti.capitaleInProduzione)}</div>
                </div>
                <div className="riquadro">
                  <div className="etichetta">{t('Prodotti non venduti, al costo')}</div>
                  <div className="valore isk-piccolo">{formattaIsk(conti.capitaleProdotti)}</div>
                </div>
              </div>
              <ul className="piccolo voci-conto">
                <li>
                  {t('Ogni lavoro di produzione consegnato è un lotto: i materiali escono dai tuoi lotti FIFO quando il lavoro parte, i prodotti entrano quando lo consegni. Il costo è materiali + tassa del lavoro + invenzione; le vendite dei prodotti consumano questi lotti come quelli comprati.')}
                </li>
                <li>
                  {t('Utile industriale: incassi − costo − tasse delle vendite dei prodotti con costo noto. È separato dall’utile del trading.')}
                </li>
                <li>
                  {t('In produzione: materiali, tasse e invenzione dei lavori non ancora consegnati (solo le parti con costo noto).')}
                </li>
                {conti.invenzioneDaAttribuire > 0 && (
                  <li>
                    {t('Invenzione non ancora attribuita: {isk}, per copie T2 non ancora usate o tentativi senza successi. Passa ai prodotti quando produci con quelle copie.', {
                      isk: formattaIsk(conti.invenzioneDaAttribuire),
                    })}
                  </li>
                )}
                {conti.lavoriSenzaCosto > 0 && (
                  <li>
                    {t('{n} lotti prodotti hanno un costo non noto per intero: il loro risultato non entra nell’utile industriale e va tra i ricavi senza costo. Il perché è scritto in ogni lotto.', {
                      n: formattaNumero(conti.lavoriSenzaCosto),
                    })}
                  </li>
                )}
                <li>
                  {t('Stime: CCP non dice i bonus ai materiali di una struttura dei giocatori né il decryptor usato; le tasse dei lavori di copia non entrano. CCP tiene i lavori finiti circa 90 giorni: quelli che il programma ha visto restano salvati nel tuo browser.')}
                </li>
              </ul>
            </div>
          )}

          <p className="piccolo">
            {t('Quanto incasseresti vendendo subito la merce rimasta e come liberare gli ISK fermi:')}{' '}
            <button className="collegamento" onClick={() => cambiaImpostazioni({ gruppo: 'patrimonio', schedaPatrimonio: 'liquidazione' })}>
              {t('Patrimonio → Piano di liquidazione')}
            </button>
          </p>

          <div className="filtri">
            <div className="schede piccole" role="radiogroup" aria-label={t('Quali lotti')}>
              {(
                [
                  ['aperti', t('Con pezzi rimasti')],
                  ['senza-costo', t('Senza acquisto')],
                  ...(lottiIndustriali > 0 ? [['industria', t('Prodotti')]] : []),
                  ['tutti', t('Tutti')],
                ] as [Filtro, string][]
              ).map(([id, testo]) => (
                <button
                  key={id}
                  role="radio"
                  aria-checked={filtro === id}
                  className={filtro === id ? 'attiva' : ''}
                  onClick={() => {
                    setFiltro(id)
                    setQuanti(PAGINA)
                  }}
                >
                  {testo}
                </button>
              ))}
            </div>
            <button onClick={esporta} disabled={!conti.lotti.length}>
              {t('Scarica il dettaglio (CSV)')}
            </button>
          </div>

          {visibili.length === 0 && <p className="tenue">{t('Nessun lotto da mostrare.')}</p>}
          <ul className="elenco">
            {visibili.slice(0, quanti).map((l) => (
              <SchedaLotto
                key={l.id}
                l={l}
                nome={nome(l.typeId)}
                origine={origini[l.typeId] ?? 'sconosciuto'}
                cambiaOrigine={(o) => setOrigini(salvaOrigine(l.typeId, o))}
              />
            ))}
          </ul>
          {visibili.length > quanti && (
            <button onClick={() => setQuanti(quanti + PAGINA)}>
              {t('Mostra altri {n}', { n: Math.min(PAGINA, visibili.length - quanti) })}
            </button>
          )}
        </>
      )}
    </section>
  )
}

function SchedaLotto({
  l,
  nome,
  origine,
  cambiaOrigine,
}: {
  l: Lotto
  nome: string
  origine: OrigineDichiarata
  cambiaOrigine: (o: OrigineDichiarata) => void
}) {
  const segno = (n: number) => (n >= 0 ? 'positivo' : 'negativo')
  const costi = l.vendite.reduce((s, v) => s + (v.costo ?? 0), 0)
  return (
    <li className="ordine lotto">
      <img src={iconaOggetto(l.typeId)} alt="" width={40} height={40} />
      <div className="ordine-corpo">
        <details>
          <summary>
            <strong className="nome">{nome}</strong>
            <div className="ordine-riga dati">
              <span>
                {nomeOrigine(l.origine)} · {formattaData(l.data)}
              </span>
              <span>
                {l.costo === null && !l.industria
                  ? t('{n} pz venduti', { n: formattaNumero(l.quantitaIniziale) })
                  : t('{rimasti} di {iniziali} pz rimasti', {
                      rimasti: formattaNumero(l.quantitaResidua),
                      iniziali: formattaNumero(l.quantitaIniziale),
                    })}
              </span>
              {l.risultato !== null && l.vendite.length > 0 && (
                <span className={`profitto-riga ${segno(l.risultato)}`}>
                  {l.risultato >= 0 ? t('Guadagno') : t('Perdita')} {formattaIsk(l.risultato)}
                </span>
              )}
            </div>
          </summary>

          {l.industria ? (
            <div className="piccolo">
              <p>
                {t('Prodotto dal lavoro {id}: {pezzi} pz, partito il {inizio}, consegnato il {fine}.', {
                  id: String(l.industria.lavoro),
                  pezzi: formattaNumero(l.quantitaIniziale),
                  inizio: formattaData(l.industria.inizio),
                  fine: formattaData(l.data),
                })}
              </p>
              <p>
                {t('Costo: materiali {materiali} + tassa del lavoro {tassa} + invenzione {scienza} = {costo}.', {
                  materiali:
                    l.industria.materiali !== null
                      ? formattaIsk(l.industria.materiali)
                      : t('non noto (noto {isk})', { isk: formattaIsk(l.industria.materialiNoti) }),
                  tassa: l.industria.tassaLavoro !== null ? formattaIsk(l.industria.tassaLavoro) : t('non nota'),
                  scienza: l.industria.scienza !== null ? formattaIsk(l.industria.scienza) : t('non nota'),
                  costo: l.costo !== null ? formattaIsk(l.costo) : t('non noto (parte nota {isk})', { isk: formattaIsk(l.industria.parziale) }),
                })}
              </p>
              {l.industria.mancano.length > 0 && (
                <p className="da-correggere">
                  {t('Costo non noto per intero: {perche}. Le vendite di questo lotto vanno tra i ricavi senza costo.', {
                    perche: l.industria.mancano.map((m) => MANCA[m]()).join(', '),
                  })}
                  {l.industria.pezziSenzaCosto > 0 &&
                    ' ' + t('{n} pezzi di materiale senza acquisto documentato.', { n: formattaNumero(l.industria.pezziSenzaCosto) })}
                </p>
              )}
              {l.industria.stima.length > 0 && <p className="tenue">{t('Stima: {perche}.', { perche: l.industria.stima.join('; ') })}</p>}
            </div>
          ) : l.costo !== null ? (
            <p className="piccolo">
              {t('Acquisto: {pezzi} pz a {prezzo} = {costo} (transazione {id}).', {
                pezzi: formattaNumero(l.quantitaIniziale),
                prezzo: formattaIsk(l.prezzoAcquisto ?? 0),
                costo: formattaIsk(l.costo),
                id: String(l.transazioneAcquisto),
              })}
            </p>
          ) : (
            <label className="piccolo">
              <span className="etichetta">{t('Da dove arriva questo oggetto?')}</span>
              <select value={origine} onChange={(e) => cambiaOrigine(e.target.value as OrigineDichiarata)}>
                {ORIGINI.map((o) => (
                  <option key={o} value={o}>
                    {nomeOrigine(o)}
                  </option>
                ))}
              </select>
              <span className="tenue">
                {t('Nessun acquisto salvato per questi pezzi: non li conto come comprati a zero. Vale per tutte le vendite di questo oggetto senza acquisto.')}
              </span>
            </label>
          )}

          {l.vendite.length > 0 && (
            <div className="tabella-scorre">
              <table className="tabella-minerale">
                <thead>
                  <tr>
                    <th scope="col">{t('Data')}</th>
                    <th scope="col">{t('Pezzi')}</th>
                    <th scope="col">{t('Incasso')}</th>
                    <th scope="col">{t('Costo')}</th>
                    <th scope="col">{t('Tassa')}</th>
                    <th scope="col">{t('Risultato')}</th>
                  </tr>
                </thead>
                <tbody>
                  {l.vendite.map((v) => (
                    <tr key={v.transazione}>
                      <th scope="row">{formattaData(v.data)}</th>
                      <td>{formattaNumero(v.quantita)}</td>
                      <td>{formattaIsk(v.incasso)}</td>
                      <td>{v.costo === null ? '—' : formattaIsk(v.costo)}</td>
                      <td>
                        {v.statoTassa === 'confermata' || v.statoTassa === 'stimata' ? formattaIsk(v.tassa) : '—'}
                        {v.statoTassa !== 'confermata' && <span className="tenue piccolo"> ({nomeStatoTassa(v.statoTassa)})</span>}
                      </td>
                      <td>
                        {v.risultato === null ? '—' : formattaIsk(v.risultato)}
                        {v.risultato !== null && v.statoTassa !== 'confermata' && v.statoTassa !== 'stimata' && (
                          <span className="tenue piccolo"> ({t('senza tassa')})</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {l.consumi && l.consumi.length > 0 && (
            <p className="tenue piccolo">
              {t('Usati come materiale nei lavori di produzione: {pezzi} pz ({lavori} lavori), costati {costo}. Non sono vendite: il loro costo passa ai prodotti.', {
                pezzi: formattaNumero(l.consumi.reduce((s, c) => s + c.quantita, 0)),
                lavori: formattaNumero(new Set(l.consumi.map((c) => c.lavoro)).size),
                costo: l.consumi.some((c) => c.costo === null) ? t('non noto') : formattaIsk(l.consumi.reduce((s, c) => s + (c.costo ?? 0), 0)),
              })}
            </p>
          )}

          {l.costo !== null && l.risultato !== null && l.vendite.length > 0 && (
            <p className="tenue piccolo">
              {t('Verifica: incassi {incasso} − costi {costi} − tasse {tasse} = {risultato}. Restano {pezzi} pz che sono costati {residuo}.', {
                incasso: formattaIsk(l.incasso),
                costi: formattaIsk(costi),
                tasse: formattaIsk(l.tasse),
                risultato: formattaIsk(l.risultato),
                pezzi: formattaNumero(l.quantitaResidua),
                residuo: formattaIsk(l.costoResiduo ?? 0),
              })}
            </p>
          )}
        </details>
      </div>
    </li>
  )
}

export const nomeStatoPosizione = (s: StatoPosizione) =>
  ({
    verificata: t('verificata'),
    spostata: t('in un\'altra stazione'),
    parziale: t('trovata in parte'),
    'non-trovata': t('non trovata'),
    ipotizzata: t('posizione ipotizzata'),
  })[s]

/** Come vendere a mano, una tranche alla volta: niente automazione, le vendite le fai tu nel gioco. */
function SequenzaTranche({ tranche, tassa, luogo }: { tranche: Tranche[]; tassa: number; luogo: (id: number) => string }) {
  const [copiato, setCopiato] = useState<string | null>(null)
  if (!tranche.length) return null
  const s = sequenzaManuale(tranche, tassa)
  return (
    <div className="sequenza-tranche">
      <h4>{t('Come vendere a mano, una tranche alla volta')}</h4>
      <ol className="piccolo">
        {s.passi.map((p) => (
          <li key={p.passo}>
            {t('Vendi {pezzi} pezzi a non meno di {prezzo}{dove}: incassi {netto} (in tutto {finora}).', {
              pezzi: formattaNumero(p.pezzi),
              prezzo: formattaIsk(p.prezzoMinimo),
              dove: p.luogo ? ' ' + t('(compratore a {luogo})', { luogo: luogo(p.luogo) }) : '',
              netto: formattaIsk(p.netto),
              finora: formattaIsk(p.nettoFinQui),
            })}{' '}
            <button
              className="piccolo"
              onClick={() =>
                copiaTesto(testoPerIlGioco(p.prezzoMinimo)).then(
                  (ok) => setCopiato(ok ? t('Prezzo {p} copiato: incollalo nel gioco.', { p: testoPerIlGioco(p.prezzoMinimo) }) : t('Non riesco a copiare: scrivi {p} nel gioco.', { p: testoPerIlGioco(p.prezzoMinimo) })),
                )
              }
            >
              {t('Copia il prezzo')}
            </button>
          </li>
        ))}
      </ol>
      {copiato && <p className="piccolo" role="status">{copiato}</p>}
      <p className="piccolo tenue">
        {t('Il totale ({simulato}) presume una vendita per compratore, ognuna al suo prezzo. Con una vendita sola e un prezzo limite unico di {limite} è sicuro solo il minimo: {minimo}. I compratori cambiano di minuto in minuto: controlla ogni passo nella finestra del mercato.', {
          simulato: formattaIsk(s.simulato),
          limite: s.prezzoLimiteUnico === null ? '—' : formattaIsk(s.prezzoLimiteUnico),
          minimo: formattaIsk(s.minimoUnPrezzo),
        })}
      </p>
    </div>
  )
}

/** Dove sta la merce: asset di CCP contro pezzi dei lotti (il costo resta quello dei lotti). */
function AvvisoPosizioni({ p, nome, luogo }: { p: { r: Riconciliazione; ora: Date | null; motivo: 'permesso' | 'errore' | null }; nome: (id: number) => string; luogo: (id: number) => string }) {
  const { r } = p
  if (!r.assetLetti)
    return (
      <p className="piccolo tenue" role="status">
        <strong>{t('Posizione ipotizzata')}</strong>{' '}
        {p.motivo === 'permesso'
          ? t('Senza il permesso di leggere gli asset considero la merce nella stazione dove l\'hai comprata: se l\'hai spostata, consumata o messa in un contratto, il conto è sbagliato.')
          : t('Non sono riuscito a leggere gli asset da CCP: considero la merce nella stazione dove l\'hai comprata, senza verifica.')}
      </p>
    )
  const diversi = r.oggetti.filter((o) => o.stato !== 'verificata')
  return (
    <div className="piccolo" role="status">
      <p>
        {t('Posizioni lette dagli asset di CCP alle {ora}: trovati {v} pezzi su {n} dei lotti. Il costo resta quello dei lotti (FIFO).', {
          ora: p.ora ? p.ora.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) : '—',
          v: formattaNumero(r.verificati),
          n: formattaNumero(r.totali),
        })}
      </p>
      {diversi.length > 0 && (
        <ul className="voci-conto">
          {diversi.map((o) => (
            <li key={o.typeId} className={o.nonTrovati > 0 ? 'negativo' : ''}>
              {nome(o.typeId)} — {nomeStatoPosizione(o.stato)}
              {o.dove.length > 0 && ': ' + o.dove.map((d) => t('{n} a {luogo}', { n: formattaNumero(d.pezzi), luogo: luogo(d.luogo) }) + (d.inVendita ? ` (${t('{n} in vendita', { n: formattaNumero(d.inVendita) })})` : '')).join(', ')}
              {o.nonTrovati > 0 &&
                ' · ' +
                  t('{n} pezzi non trovati: forse in un contratto, consumati in produzione, spostati in un\'altra struttura o persi. Non li conto nell\'incasso.', {
                    n: formattaNumero(o.nonTrovati),
                  })}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** «Quanto incasserei vendendo adesso?»: consuma i compratori veri, dal migliore al peggiore. */
export function ValoreDiLiquidazione({
  characterId,
  lotti,
  stazione,
  nome,
}: {
  characterId: number
  lotti: Lotto[]
  stazione: number
  nome: (id: number) => string
}) {
  const [r, setR] = useState<RisultatoLiquidazione | null>(null)
  const [contesto, setContesto] = useState<{ tasse: { vendita: number; broker: number }; miei: OrdineMioBreve[] } | null>(null)
  const [aperto, setAperto] = useState<string | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [calcolo, setCalcolo] = useState(false)
  const [posizioni, setPosizioni] = useState<{ r: Riconciliazione; ora: Date | null; motivo: 'permesso' | 'errore' | null } | null>(null)
  const [nomiLuoghi, setNomiLuoghi] = useState<Map<number, string>>(new Map())
  const richieste = richiesteDaLotti(lotti, stazione)
  if (!richieste.length) return null
  const luogo = (id: number) => nomiLuoghi.get(id) ?? String(id)
  // Costo dei pezzi rimasti, sempre dalla contabilità dei lotti. Con le posizioni ipotizzate per
  // stazione d'acquisto; con quelle verificate al costo medio dei pezzi rimasti dell'oggetto,
  // perché la merce spostata non porta con sé il suo lotto.
  const costoDi = (typeId: number, luogo: number) => {
    const propri = lotti.filter((l) => l.origine === 'trading' && l.typeId === typeId)
    if (!posizioni?.r.assetLetti)
      return propri.filter((l) => (l.stazione ?? stazione) === luogo).reduce((s, l) => s + (l.costoResiduo ?? 0), 0)
    const pezzi = propri.reduce((s, l) => s + l.quantitaResidua, 0)
    const costo = propri.reduce((s, l) => s + (l.costoResiduo ?? 0), 0)
    const qui = posizioni.r.richieste.find((x) => x.typeId === typeId && x.luogo === luogo)?.pezzi ?? 0
    return pezzi > 0 ? (costo / pezzi) * qui : 0
  }

  const calcola = async () => {
    setCalcolo(true)
    setErrore(null)
    try {
      const [tasse, miei, letto] = await Promise.all([
        tasseDelPersonaggio(characterId, stazione),
        esiGet<OrdineMioBreve[]>(`/characters/${characterId}/orders`, true),
        leggiFisico(characterId).then(
          (x) => (x ? { ...x, motivo: null } : { fisico: null, ora: null, motivo: 'permesso' as const }),
          () => ({ fisico: null, ora: null, motivo: 'errore' as const }),
        ),
      ])
      const pos = riconciliaPosizioni(richieste, letto.fisico)
      setPosizioni({ r: pos, ora: letto.ora, motivo: letto.motivo })
      const conto = await calcolaLiquidazione(pos.richieste, tasse.vendita, new Set(miei.map((o) => o.order_id)))
      setR(conto)
      // Nomi delle stazioni: dove sta la merce e dove stanno i compratori
      const ids = [
        ...new Set([
          ...pos.oggetti.flatMap((o) => o.dove.map((d) => d.luogo)),
          ...conto.righe.flatMap((x) => [x.luogo, ...x.tranche.flatMap((y) => (y.luogo ? [y.luogo] : []))]),
        ]),
      ]
      Promise.all(ids.map((id) => nomeLuogo(id).then((n) => [id, n] as const)))
        .then((n) => setNomiLuoghi(new Map(n)))
        .catch(() => undefined)
      setContesto({ tasse: { vendita: tasse.vendita, broker: tasse.broker }, miei })
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCalcolo(false)
    }
  }

  const netto = r?.righe.reduce((s, x) => s + x.netto, 0) ?? 0
  const senza = r?.righe.reduce((s, x) => s + x.senzaCompratori, 0) ?? 0
  const strutture = r?.righe.reduce((s, x) => s + x.strutturaNonVerificata, 0) ?? 0

  return (
    <div className="pannello blocco liquidazione">
      <h3>{t('Quanto incasserei vendendo subito?')}</h3>
      <p className="tenue piccolo">
        {t("Uso gli ordini di acquisto visibili adesso da CCP: prima il compratore che paga di più, solo per i pezzi che vuole, poi gli altri. Escludo i tuoi ordini e i compratori nelle strutture dei giocatori (non posso verificare l'accesso). Dove sta la merce lo leggo dagli asset di CCP, se mi hai dato il permesso; il costo viene sempre dai lotti.")}
      </p>
      <button onClick={calcola} disabled={calcolo}>
        {calcolo ? t('Calcolo…') : r ? t('Ricalcola') : t('Calcola il valore di liquidazione')}
      </button>
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {posizioni && <AvvisoPosizioni p={posizioni} nome={nome} luogo={luogo} />}
      {r && (
        <>
          <p>
            <strong>
              {t('Incasso netto vendendo subito: {isk}', { isk: formattaIsk(netto) })}
            </strong>{' '}
            <span className="tenue piccolo">
              {t('(dopo la tassa di vendita; ordini letti alle {ora})', {
                ora: r.ora.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
              })}
            </span>
          </p>
          {senza > 0 && <p className="piccolo negativo">{t('{n} pezzi non hanno compratori raggiungibili adesso.', { n: formattaNumero(senza) })}</p>}
          {strutture > 0 && (
            <p className="tenue piccolo">
              {t('Compratori in strutture esclusi: potrebbero prendere fino a {n} pezzi, se hai accesso.', { n: formattaNumero(strutture) })}
            </p>
          )}
          {(r.nonCalcolati.length > 0 || r.oltreIlLimite > 0) && (
            <p className="piccolo negativo">
              {t('Copertura parziale: {n} oggetti non calcolati (CCP non ha risposto o sono troppi). Il totale non li comprende.', {
                n: r.nonCalcolati.length + r.oltreIlLimite,
              })}
            </p>
          )}
          <div className="tabella-scorre">
            <table className="tabella-minerale">
              <thead>
                <tr>
                  <th scope="col">{t('Oggetto')}</th>
                  <th scope="col">{t('Dove')}</th>
                  <th scope="col">{t('Pezzi')}</th>
                  <th scope="col">{t('Vendibili adesso')}</th>
                  <th scope="col">{t('Prezzo medio')}</th>
                  <th scope="col">{t('Incasso netto')}</th>
                  <th scope="col">{t('Compratori usati')}</th>
                  <th scope="col">{t('Liberare gli ISK')}</th>
                </tr>
              </thead>
              <tbody>
                {r.righe.map((x) => {
                  const k = `${x.typeId}:${x.luogo}`
                  return (
                    <Fragment key={k}>
                      <tr>
                        <th scope="row">{nome(x.typeId)}</th>
                        <td>
                          {luogo(x.luogo)}
                          <span className="piccolo tenue">
                            {' '}
                            ({nomeStatoPosizione(posizioni?.r.oggetti.find((o) => o.typeId === x.typeId)?.stato ?? 'ipotizzata')})
                          </span>
                        </td>
                        <td>{formattaNumero(x.pezzi)}</td>
                        <td className={x.senzaCompratori > 0 ? 'negativo' : ''}>{formattaNumero(x.vendibili)}</td>
                        <td>{x.prezzoMedio === null ? '—' : formattaIsk(x.prezzoMedio)}</td>
                        <td>{formattaIsk(x.netto)}</td>
                        <td>{formattaNumero(x.tranche.length)}</td>
                        <td>
                          <button aria-expanded={aperto === k} onClick={() => setAperto(aperto === k ? null : k)}>
                            {aperto === k ? t('Chiudi') : t('Confronta le scelte')}
                          </button>
                        </td>
                      </tr>
                      {aperto === k && contesto && (
                        <tr>
                          <td colSpan={8}>
                            <SequenzaTranche tranche={x.tranche} tassa={contesto.tasse.vendita} luogo={luogo} />
                            <LiberaIsk
                              typeId={x.typeId}
                              luogo={x.luogo}
                              pezzi={x.pezzi}
                              costo={costoDi(x.typeId, x.luogo)}
                              nome={nome(x.typeId)}
                              r={r}
                              tasse={contesto.tasse}
                              miei={contesto.miei}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="tenue piccolo">
            {t('È una stima a tranche: un solo ordine di vendita a un prezzo unico non incassa per forza questa cifra, e gli ordini cambiano di minuto in minuto. Controlla sempre nella finestra del mercato del gioco.')}
          </p>
          {contesto && (
            <SimulaScenario characterId={characterId} r={r} tassaVendita={contesto.tasse.vendita} costoDi={costoDi} nome={nome} />
          )}
        </>
      )}
    </div>
  )
}
