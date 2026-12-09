// Risultati → Piano di crescita: obiettivo, ritmo, proiezione settimana per settimana, confronto con
// la realtà e cosa fare nella fase in cui sei. Il rendimento è un'ipotesi dichiarata: quello consigliato
// viene dai tuoi risultati veri (con prudenza) o dai valori PROVVISORI della fase (configCrescita.ts).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CRESCITA, SKILL } from './config'
import {
  confronta,
  consigliFase,
  erroriPiano,
  faseDi,
  PIANO_VUOTO,
  proietta,
  rendimentoConsigliato,
  rendimentoReale,
  type ChiaveSkill,
  type PianoCrescita,
  type Proiezione,
} from './lib/crescita'
import type { FaseCrescita } from './configCrescita'
import { formattaBreve as breve, formattaData, formattaIsk, formattaNumero } from './lib/esi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'
import { storicoPerConti } from './lib/profitti'
import { profittoPeriodo } from './lib/riassuntoProfitto'
import { useRevisione } from './lib/revisione'
import { caricaSkill, livello } from './lib/skill'
import { calcolaPatrimonio, fotoPatrimonio, type Patrimonio } from './lib/traguardi'

const GIORNO = 86_400_000
const M = 1_000_000
// Un valore diverso da zero ma più piccolo dei decimali mostrati non diventa «0%» o «-0%»
const percento = (x: number, cifre = 2) =>
  new Intl.NumberFormat(
    locale,
    x !== 0 && Math.abs(x * 100) < 0.5 * 10 ** -cifre
      ? { style: 'percent', maximumSignificantDigits: 1 }
      : { style: 'percent', maximumFractionDigits: cifre },
  ).format(x)
const numero = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.'))
const dataBreve = (ms: number) => formattaData(new Date(ms).toISOString())

const NOMI_FASE: Record<FaseCrescita, () => string> = {
  fondamenta: () => t('Fondamenta'),
  crescita: () => t('Crescita'),
  scala: () => t('Grande scala'),
}
const NOMI_PROFILO = { prudente: () => t('Prudente'), equilibrato: () => t('Equilibrato'), aggressivo: () => t('Aggressivo') }
// Nomi delle skill come nel gioco (in inglese anche nel client italiano)
const NOMI_SKILL: Record<ChiaveSkill, string> = {
  accounting: 'Accounting',
  brokerRelations: 'Broker Relations',
  advancedBrokerRelations: 'Advanced Broker Relations',
  trade: 'Trade',
  retail: 'Retail',
  wholesale: 'Wholesale',
  tycoon: 'Tycoon',
}

/** Il rendimento che hai avuto davvero negli ultimi 14 giorni, dallo storico salvato. */
function rendimentoDaiDati(characterId: number, capitale: number): { reale: number | null; giorniAttivi: number; vendite: number; giorniCoperti: number } {
  const { transazioni: tr, registro } = storicoPerConti(characterId)
  const da = new Date(Date.now() - CRESCITA.giorniDatiMinimi * GIORNO).toISOString()
  const p = profittoPeriodo(tr, registro, da)
  const giorniAttivi = new Set(tr.filter((x) => !x.is_buy && x.date >= da).map((x) => x.date.slice(0, 10))).size
  const piuVecchia = tr.reduce<string | null>((m, x) => (m === null || x.date < m ? x.date : m), null)
  const giorniCoperti = piuVecchia ? (Date.now() - Date.parse(piuVecchia)) / GIORNO : 0
  const x = { profitto: p.netto, giorniAttivi, vendite: p.vendite, giorniCoperti }
  return { ...x, reale: rendimentoReale(x, capitale) }
}

export default function PianoDiCrescita({ characterId }: { characterId: number }) {
  const imp = useImpostazioni()
  const rev = useRevisione()
  const salvato = imp.pianiCrescita[String(characterId)] ?? null
  const [patrimonio, setPatrimonio] = useState<Patrimonio | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [livelli, setLivelli] = useState<Partial<Record<ChiaveSkill, number>> | null>(null)
  const [caricamento, setCaricamento] = useState(false)
  // L'ora di riferimento dei conti: si aggiorna a ogni nuova lettura del patrimonio
  const [oggi, setOggi] = useState(() => Date.now())

  const carica = useCallback(async () => {
    setCaricamento(true)
    try {
      setPatrimonio(await calcolaPatrimonio(characterId))
      setOggi(Date.now())
      setErrore(null)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCaricamento(false)
    }
  }, [characterId])
  useEffect(() => {
    carica()
  }, [carica])
  useEffect(() => {
    let vivo = true
    caricaSkill(characterId)
      .then((s) => {
        if (!vivo) return
        const l: Partial<Record<ChiaveSkill, number>> = {}
        for (const k of Object.keys(NOMI_SKILL) as ChiaveSkill[]) l[k] = livello(s, SKILL[k])
        setLivelli(l)
      })
      .catch(() => vivo && setLivelli(null))
    return () => {
      vivo = false
    }
  }, [characterId])

  const capitale = patrimonio?.totale ?? null
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const dati = useMemo(() => (capitale === null ? null : rendimentoDaiDati(characterId, capitale)), [capitale, rev.storico, characterId])
  const consigliato = capitale === null ? null : rendimentoConsigliato(capitale, dati?.reale ?? null)

  // ---------- parametri (testi dei campi) ----------
  // Senza un piano salvato il rendimento di partenza viene solo dai tuoi dati positivi: niente valori
  // predefiniti moltiplicati per il patrimonio. Altrimenti il campo resta vuoto e la stima non c'è.
  const piano: PianoCrescita = salvato ?? { ...PIANO_VUOTO, rendimentoGiorno: consigliato?.fonte === 'dati' ? consigliato.valore : NaN }
  const stimabile = Number.isFinite(piano.rendimentoGiorno) && piano.rendimentoGiorno > 0
  const [testi, setTesti] = useState<{ obiettivo: string; rendimento: string; giorni: string; spese: string } | null>(null)
  const valoriTesti = testi ?? {
    obiettivo: imp.traguardoIsk ? String(imp.traguardoIsk / M) : '',
    rendimento: Number.isFinite(piano.rendimentoGiorno) ? String(Math.round(piano.rendimentoGiorno * 10000) / 100).replace('.', ',') : '',
    giorni: String(piano.giorniSettimana),
    spese: String(piano.speseSettimana / M).replace('.', ','),
  }
  const [calo, setCalo] = useState<boolean | null>(null)
  const bozza: PianoCrescita = {
    ...piano,
    rendimentoGiorno: numero(valoriTesti.rendimento) / 100,
    giorniSettimana: numero(valoriTesti.giorni),
    speseSettimana: numero(valoriTesti.spese || '0') * M,
    calo: calo ?? piano.calo,
  }
  const obiettivoBozza = valoriTesti.obiettivo.trim() ? numero(valoriTesti.obiettivo) * M : null
  const [mostraErrori, setMostraErrori] = useState(false)
  const errori = erroriPiano(bozza, obiettivoBozza)
  const daCorreggere = (c: (typeof errori)[number]) => mostraErrori && errori.includes(c)
  const modificato = testi !== null || calo !== null

  const salva = (avvia: boolean) => {
    if (errori.length) {
      setMostraErrori(true)
      document.getElementById(`crescita-${errori[0]}`)?.focus()
      return
    }
    const nuovo: PianoCrescita = {
      ...bozza,
      ...(avvia && capitale !== null ? { inizio: new Date().toISOString(), capitaleIniziale: capitale } : {}),
    }
    cambiaImpostazioni({
      traguardoIsk: obiettivoBozza,
      pianiCrescita: { ...imp.pianiCrescita, [String(characterId)]: nuovo },
    })
    setTesti(null)
    setCalo(null)
    setMostraErrori(false)
  }
  // I valori consigliati dai tuoi dati, oppure (dichiarato) lo scenario manuale della fase
  const valoreDaUsare = consigliato?.fonte === 'dati' ? consigliato.valore : consigliato?.fonte === 'non-disponibile' ? consigliato.scenarioFase : null
  const usaConsigliati = () => {
    if (valoreDaUsare === null) return
    setTesti({
      ...valoriTesti,
      rendimento: String(Math.round(valoreDaUsare * 10000) / 100).replace('.', ','),
      giorni: String(CRESCITA.giorniSettimana),
      spese: '0',
    })
    setCalo(true)
  }
  const campo = (k: keyof typeof valoriTesti, v: string) => setTesti({ ...valoriTesti, [k]: v })

  // ---------- proiezione e confronto (con i valori salvati) ----------
  const obiettivo = imp.traguardoIsk
  const avviato = salvato?.inizio != null && salvato.capitaleIniziale != null
  const partenza = avviato ? salvato!.capitaleIniziale! : capitale
  const da = avviato ? Date.parse(salvato!.inizio!) : oggi
  const proiezione = useMemo(
    () => (stimabile && partenza !== null && obiettivo ? proietta(partenza, obiettivo, piano, da) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [partenza, obiettivo, da, piano.rendimentoGiorno, piano.giorniSettimana, piano.speseSettimana, piano.calo],
  )
  // Da oggi, con il patrimonio di adesso: quando arrivi se tieni il ritmo da qui in avanti
  const daOggi = useMemo(
    () => (stimabile && capitale !== null && obiettivo ? proietta(capitale, obiettivo, piano, oggi) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [capitale, obiettivo, piano.rendimentoGiorno, piano.giorniSettimana, piano.speseSettimana, piano.calo],
  )
  const confronto = avviato && capitale !== null ? confronta(salvato!, oggi, capitale) : null
  const consigli = capitale === null ? null : consigliFase(capitale, livelli)

  return (
    <section className="piano-crescita">
      <div className="ordini-testata">
        <h2>
          <span aria-hidden="true">🚀</span> {t('Piano di crescita')}
        </h2>
        <button onClick={carica} disabled={caricamento}>
          {caricamento ? t('Calcolo…') : t('Aggiorna')}
        </button>
      </div>
      <p className="tenue">
        {t('Dove vuoi arrivare con il trading, a che ritmo, e se sei in linea. Il rendimento è un’ipotesi: la proiezione dice dove arrivi se il ritmo regge, non è una promessa.')}
      </p>
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}

      {/* ---------- riepilogo ---------- */}
      <div className="riepilogo">
        <div className="riquadro">
          <div className="etichetta">{t('Patrimonio di trading oggi')}</div>
          <div className="valore isk-piccolo">{capitale === null ? '…' : formattaIsk(capitale)}</div>
        </div>
        <div className="riquadro">
          <div className="etichetta">{t('Obiettivo')}</div>
          <div className="valore isk-piccolo">{obiettivo ? formattaIsk(obiettivo) : t('non scelto')}</div>
        </div>
        <div className="riquadro">
          <div className="etichetta">{t('Arrivo previsto')}</div>
          <div className="valore isk-piccolo">
            {capitale !== null && obiettivo && capitale >= obiettivo
              ? t('Obiettivo raggiunto 🎯')
              : !stimabile
                ? t('stima non disponibile')
                : !daOggi || capitale === null
                  ? '—'
                  : daOggi.arrivo
                    ? dataBreve(daOggi.arrivo.data)
                    : daOggi.problema === 'non-cresce'
                      ? t('non ci arrivi')
                      : t('oltre 5 anni')}
          </div>
          {daOggi?.arrivo && (
            <div className="tenue piccolo">
              {daOggi.arrivo.n === 1 ? t('tra 1 settimana') : t('tra {n} settimane', { n: formattaNumero(daOggi.arrivo.n) })}
            </div>
          )}
        </div>
        {confronto && (
          <div className={`riquadro stato-piano ${confronto.stato}`}>
            <div className="etichetta">{t('Rispetto al piano')}</div>
            <div className="valore isk-piccolo">
              {confronto.stato === 'avanti' ? '▲ ' + t('Avanti') : confronto.stato === 'indietro' ? '▼ ' + t('Indietro') : '● ' + t('In linea')}
            </div>
            <div className="tenue piccolo">
              {t('Atteso oggi {atteso}, scarto {scarto}', {
                atteso: breve(confronto.atteso),
                scarto: (confronto.scarto > 0 ? '+' : '') + percento(confronto.scarto, 1),
              })}
            </div>
          </div>
        )}
      </div>
      {patrimonio && (
        <p className="tenue piccolo">
          {t('Patrimonio di trading: portafoglio {portafoglio} + ISK negli ordini d’acquisto {acquisto} + merce in vendita ai tuoi prezzi {vendita}. È la stessa misura dei Traguardi.', {
            portafoglio: breve(patrimonio.portafoglio),
            acquisto: breve(patrimonio.inAcquisto),
            vendita: breve(patrimonio.inVendita),
          })}
        </p>
      )}
      {confronto?.stato === 'indietro' && (
        <p className="avviso-copertura" role="status">
          {t('Sei indietro rispetto al piano. Prima di cambiare il ritmo guarda in Profitti quali oggetti ti fanno perdere, e controlla di seguire gli ordini superati. Se il ritmo scelto era troppo alto, usa i valori consigliati e ricomincia da oggi.')}
        </p>
      )}

      {/* ---------- parametri ---------- */}
      <div className="pannello blocco">
        <h3>{t('Parametri del piano')}</h3>
        {consigliato && (
          <p className="tenue piccolo">
            {consigliato.fonte === 'dati'
              ? t('Rendimento consigliato: {r} per giorno di trading. È l’{prudenza} di quello che hai avuto davvero negli ultimi {giorni} giorni ({reale}, {vendite} vendite).', {
                  r: percento(consigliato.valore),
                  prudenza: percento(CRESCITA.prudenzaDati, 0),
                  giorni: CRESCITA.giorniDatiMinimi,
                  reale: percento(dati!.reale!),
                  vendite: formattaNumero(dati!.vendite),
                })
              : consigliato.fonte === 'perdita'
                ? t('Negli ultimi {giorni} giorni il tuo trading ha reso {reale} per giorno ({vendite} vendite): zero o in perdita, quindi non ti propongo un rendimento positivo. Guarda in Profitti cosa ti fa perdere; se vuoi una proiezione, scrivi tu il rendimento: sarà uno scenario manuale, non un dato.', {
                    giorni: CRESCITA.giorniDatiMinimi,
                    reale: percento(consigliato.valore),
                    vendite: formattaNumero(dati!.vendite),
                  })
                : t('Stima non disponibile: servono {giorni} giorni di storico e almeno {vendite} vendite. Puoi usare come scenario manuale il valore di partenza della fase «{fase}» ({r} per giorno di trading): è un’ipotesi, non un tuo risultato.', {
                    r: percento(consigliato.scenarioFase),
                    fase: NOMI_FASE[faseDi(capitale!)](),
                    giorni: CRESCITA.giorniDatiMinimi,
                    vendite: CRESCITA.venditeMinime,
                  })}
          </p>
        )}
        <div className="filtri campi-crescita">
          <Campo id="obiettivo" etichetta={t('Obiettivo (milioni di ISK)')} valore={valoriTesti.obiettivo} errore={daCorreggere('obiettivo')} cambia={(v) => campo('obiettivo', v)} />
          <Campo id="rendimento" etichetta={t('Rendimento per giorno di trading (%)')} valore={valoriTesti.rendimento} errore={daCorreggere('rendimento')} cambia={(v) => campo('rendimento', v)} aiuto={t('tra 0,01 e 5')} />
          <Campo id="giorni" etichetta={t('Giorni di trading a settimana')} valore={valoriTesti.giorni} errore={daCorreggere('giorni')} cambia={(v) => campo('giorni', v)} aiuto={t('da 1 a 7')} />
          <Campo id="spese" etichetta={t('Spese a settimana, non reinvestite (milioni di ISK)')} valore={valoriTesti.spese} errore={daCorreggere('spese')} cambia={(v) => campo('spese', v)} aiuto={t('navi, PLEX, altro')} />
        </div>
        <label className="interruttore">
          <input type="checkbox" checked={calo ?? piano.calo} onChange={(e) => setCalo(e.target.checked)} />
          {t('Il rendimento cala quando il capitale cresce (consigliato: un oggetto non regge lotti enormi)')}
        </label>
        {mostraErrori && errori.length > 0 && (
          <div className="errore" role="alert">
            {t('Correggi i campi segnati in rosso.')}
          </div>
        )}
        <div className="azioni">
          <button onClick={usaConsigliati} disabled={valoreDaUsare === null}>
            {consigliato?.fonte === 'non-disponibile' ? t('Usa lo scenario della fase') : t('Usa i valori consigliati')}
          </button>
          <button onClick={() => salva(false)} disabled={!modificato && !!salvato}>
            {t('Salva i parametri')}
          </button>
          <button className="primario" onClick={() => salva(true)} disabled={capitale === null}>
            {avviato ? t('Ricomincia da oggi') : t('Avvia il piano da oggi')}
          </button>
        </div>
        <p className="tenue piccolo">
          {avviato
            ? t('Piano avviato il {data} con {isk}. «Ricomincia da oggi» riparte dal patrimonio di adesso.', {
                data: dataBreve(Date.parse(salvato!.inizio!)),
                isk: breve(salvato!.capitaleIniziale!),
              })
            : t('Avviando il piano fisso il patrimonio di oggi come partenza: da lì controllo ogni giorno se sei in linea.')}
        </p>
      </div>

      {/* ---------- grafico e tappe ---------- */}
      {proiezione && obiettivo && partenza !== null && (
        <div className="pannello blocco">
          <h3>{t('Il percorso fino all’obiettivo')}</h3>
          {proiezione.problema === 'non-cresce' ? (
            <p className="avviso-copertura" role="status">
              {t('Con questi parametri il patrimonio non cresce: le spese settimanali sono pari o più alte del profitto. Abbassa le spese o aumenta i giorni di trading.')}
            </p>
          ) : (
            <>
              <GraficoCrescita proiezione={proiezione} partenza={partenza} da={da} obiettivo={obiettivo} avviato={avviato} />
              <ol className="tappe-crescita">
                {proiezione.tappe.map((x) => (
                  <li key={x.quota} className={x.giaFatta || (capitale !== null && capitale >= obiettivo * x.quota) ? 'fatta' : ''}>
                    <b>{percento(x.quota, 0)}</b> · {breve(obiettivo * x.quota)} ISK ·{' '}
                    {x.giaFatta || (capitale !== null && capitale >= obiettivo * x.quota)
                      ? '✔ ' + t('raggiunta')
                      : x.settimana
                        ? t('previsto il {data}', { data: dataBreve(x.settimana.data) })
                        : t('oltre l’orizzonte del piano')}
                  </li>
                ))}
              </ol>
              {proiezione.problema === 'troppo-lontano' && (
                <p className="tenue piccolo">{t('Con questo ritmo l’obiettivo è oltre 5 anni: scegline uno intermedio, è più motivante.')}</p>
              )}
              <TabellaSettimane proiezione={proiezione} />
            </>
          )}
        </div>
      )}
      {!obiettivo && <p className="tenue">{t('Scegli un obiettivo nei parametri qui sopra per vedere il percorso.')}</p>}

      {/* ---------- cosa fare in questa fase ---------- */}
      {consigli && capitale !== null && (
        <div className="pannello blocco">
          <h3>
            {t('Cosa fare adesso: fase «{fase}»', { fase: NOMI_FASE[consigli.fase]() })}
          </h3>
          <ul className="consigli-fase">
            <li>
              {t('Tieni in gioco {min}–{max} oggetti diversi, non uno solo: il piano del capitale nelle Occasioni li divide per te.', {
                min: consigli.parametri.oggetti[0],
                max: consigli.parametri.oggetti[1],
              })}
            </li>
            <li>
              {t('Limiti di rischio consigliati: {profilo}.', { profilo: NOMI_PROFILO[consigli.parametri.profilo]() })}{' '}
              {imp.profilo === consigli.parametri.profilo ? (
                <span className="positivo">✔ {t('li stai già usando')}</span>
              ) : (
                <button className="collegamento" onClick={() => cambiaImpostazioni({ profilo: consigli.parametri.profilo })}>
                  {t('Usali nelle Occasioni')}
                </button>
              )}
            </li>
            <li>
              {t('Reinvesti almeno il {quota} di quello che guadagni.', { quota: percento(consigli.parametri.reinvesti, 0) })}{' '}
              {daOggi?.settimane[0] &&
                consigli.parametri.reinvesti < 1 &&
                t('Con il ritmo del piano puoi spendere fino a circa {isk} a settimana.', {
                  isk: breve(daOggi.settimane[0].profitto * (1 - consigli.parametri.reinvesti)),
                })}
            </li>
            <li>
              {t('Skill per questa fase (abbassano le tasse e ti danno più ordini):')}
              <ul>
                {consigli.skill.map((s) => (
                  <li key={s.chiave} className={s.attuale !== null && s.attuale >= s.livello ? 'positivo' : ''}>
                    {s.attuale !== null && s.attuale >= s.livello ? '✔' : '○'} {NOMI_SKILL[s.chiave]} {s.livello}{' '}
                    <span className="tenue">
                      {s.attuale === null ? t('(livello non letto)') : t('(hai il {n})', { n: s.attuale })}
                    </span>
                  </li>
                ))}
              </ul>
              {consigli.skillMancanti.length > 0 && (
                <button className="collegamento" onClick={() => cambiaImpostazioni({ gruppo: 'personaggio', schedaPersonaggio: 'piano' })}>
                  {t('Apri il Piano skill')}
                </button>
              )}
            </li>
            {consigli.fase !== 'scala' && (
              <li className="tenue">
                {t('La fase successiva inizia a {isk} di patrimonio.', { isk: breve(CRESCITA.fasi[consigli.fase].fino) })}
              </li>
            )}
          </ul>
        </div>
      )}

      <p className="tenue piccolo">
        {t('I rendimenti delle fasi sono valori di partenza PROVVISORI, non medie misurate: col tempo conta quello che ottieni tu. Il programma non compra né vende: le operazioni nel gioco le fai sempre tu.')}
      </p>
    </section>
  )
}

function Campo({ id, etichetta, valore, errore, cambia, aiuto }: { id: string; etichetta: string; valore: string; errore: boolean; cambia: (v: string) => void; aiuto?: string }) {
  return (
    <label>
      <span className={`etichetta ${errore ? 'da-correggere' : ''}`}>
        {etichetta} {errore && <em>{t('da correggere')}</em>}
      </span>
      <input id={`crescita-${id}`} inputMode="decimal" value={valore} placeholder={aiuto} aria-invalid={errore || undefined} onChange={(e) => cambia(e.target.value)} />
    </label>
  )
}

// ---------- grafico: piano (linea), tu (punti), obiettivo (tratteggio) ----------
const L = 640
const A = 240
const MX = 76
const MY = 16

function GraficoCrescita({ proiezione, partenza, da, obiettivo, avviato }: { proiezione: Proiezione; partenza: number; da: number; obiettivo: number; avviato: boolean }) {
  const piano = [{ data: da, capitale: partenza }, ...proiezione.settimane.map((s) => ({ data: s.data, capitale: s.capitale }))]
  // I tuoi punti: una fotografia al giorno dal giorno di partenza (solo se il piano è avviato).
  // La lettura che ha fissato la partenza (al massimo una all'ora) arriva prima dell'avvio: la conto e la metto sulla partenza.
  const tuoi = avviato
    ? [...new Map(fotoPatrimonio().filter((f) => f.t >= da - 3_600_000).map((f) => [new Date(f.t).toISOString().slice(0, 10), { ...f, t: Math.max(f.t, da) }])).values()]
    : []
  const fine = Math.max(piano[piano.length - 1].data, ...tuoi.map((f) => f.t), da + 7 * GIORNO)
  const massimo = Math.max(obiettivo, ...piano.map((p) => p.capitale), ...tuoi.map((f) => f.isk)) * 1.05
  const minimo = Math.min(partenza, ...tuoi.map((f) => f.isk)) * 0.9
  const x = (ms: number) => MX + ((L - MX - 8) * (ms - da)) / (fine - da || 1)
  const y = (v: number) => MY + (A - 2 * MY - 16) * (1 - (v - minimo) / (massimo - minimo || 1))
  const linea = piano.map((p, i) => `${i ? 'L' : 'M'}${x(p.data).toFixed(1)},${y(p.capitale).toFixed(1)}`).join(' ')
  const descrizione = t('Piano dal {da} al {a}: da {inizio} a {fine} ISK; obiettivo {obiettivo}.', {
    da: dataBreve(da),
    a: dataBreve(piano[piano.length - 1].data),
    inizio: breve(partenza),
    fine: breve(piano[piano.length - 1].capitale),
    obiettivo: breve(obiettivo),
  })
  const tacche = [minimo, (minimo + massimo) / 2, massimo]
  return (
    <figure className="grafico-crescita">
      <svg viewBox={`0 0 ${L} ${A}`} role="img" aria-label={descrizione}>
        {tacche.map((v) => (
          <g key={v}>
            <line x1={MX} x2={L - 8} y1={y(v)} y2={y(v)} className="gc-griglia" />
            <text x={MX - 6} y={y(v) + 4} textAnchor="end" className="gc-testo">
              {breve(v)}
            </text>
          </g>
        ))}
        <line x1={MX} x2={L - 8} y1={y(obiettivo)} y2={y(obiettivo)} className="gc-obiettivo" />
        <path d={linea} className="gc-piano" />
        {tuoi.map((f) => (
          <circle key={f.t} cx={x(f.t)} cy={y(f.isk)} r={4} className="gc-tu">
            <title>{`${dataBreve(f.t)}: ${formattaIsk(f.isk)}`}</title>
          </circle>
        ))}
        <text x={MX} y={A - 4} className="gc-testo">
          {dataBreve(da)}
        </text>
        <text x={L - 8} y={A - 4} textAnchor="end" className="gc-testo">
          {dataBreve(fine)}
        </text>
      </svg>
      <figcaption className="legenda-crescita piccolo">
        <span>
          <i className="l-piano" aria-hidden="true" /> {t('Piano')}
        </span>
        {avviato && (
          <span>
            <i className="l-tu" aria-hidden="true" /> {t('Tu (patrimonio letto)')}
          </span>
        )}
        <span>
          <i className="l-obiettivo" aria-hidden="true" /> {t('Obiettivo')}
        </span>
      </figcaption>
    </figure>
  )
}

function TabellaSettimane({ proiezione }: { proiezione: Proiezione }) {
  const righe = proiezione.settimane.slice(0, 104)
  if (!righe.length) return null
  return (
    <details>
      <summary>{t('Tabella settimana per settimana')}</summary>
      <div className="tabella-scorre">
        <table>
          <thead>
            <tr>
              <th scope="col">{t('Settimana')}</th>
              <th scope="col">{t('Fino al')}</th>
              <th scope="col">{t('Profitto della settimana')}</th>
              <th scope="col">{t('Patrimonio atteso')}</th>
              <th scope="col">{t('Fase')}</th>
            </tr>
          </thead>
          <tbody>
            {righe.map((s) => (
              <tr key={s.n}>
                <td>{formattaNumero(s.n)}</td>
                <td>{dataBreve(s.data)}</td>
                <td>{formattaIsk(s.profitto)}</td>
                <td>{formattaIsk(s.capitale)}</td>
                <td>{NOMI_FASE[s.fase]()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {proiezione.settimane.length > righe.length && <p className="tenue piccolo">{t('Mostro i primi due anni.')}</p>}
    </details>
  )
}
