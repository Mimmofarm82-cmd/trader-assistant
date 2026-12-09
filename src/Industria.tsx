import { useEffect, useMemo, useRef, useState } from 'react'
import { useRiempiUnaVolta } from './lib/riempiUnaVolta'
import MappaEconomica from './MappaEconomica'
import { HUB, INDUSTRIA, SKILL } from './config'
import { caricaMieiBlueprint, type MieiBlueprint, type MioBlueprint } from './lib/blueprint'
import { formattaBreve, formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { cambiaImpostazioni, useImpostazioni, type Impostazioni } from './lib/impostazioni'
import {
  calcola,
  caricaRicette,
  compratoriDelProdotto,
  datacoreNecessari,
  indiciDiCosto,
  listaMultibuy,
  prezziDiRiferimento,
  prezziPerRicette,
  venditeDelProdotto,
  type Calcolo,
  type DatiIndustria,
  type Indici,
  type LivelloTech,
} from './lib/industria'
import { cercaDaCostruire, ricetteCollegate, type Proposta, type RisultatoRicerca } from './lib/lotto'
import { LottoConsigliato, PreventivoLavoro, SceltaLotto, type ContestoLotto } from './IndustriaLotto'
import { PianoProduzione } from './IndustriaPiano'
import { LIMITI, OBIETTIVI, testoDurata, testoPezzi, useScorteDove } from './lib/testiLotto'
import { leggiSessione } from './lib/eveAuth'
import { locale, t, tx } from './lib/lingua'
import { apriNelGioco, testoFinestraInviata } from './lib/mercato'
import { testoPerIlGioco } from './lib/prezzi'
import { caricaSkill, livello, type Skill } from './lib/skill'
import { tasseDelPersonaggio, type Tasse } from './lib/tasse'
import { registraUso } from './lib/traguardi'
import { costoOpportunita } from './lib/opportunita'
import { AvvisiCalcolo, BlueprintUnoPerUno, SceltaStruttura, TassaStruttura, TestoInvenzione } from './IndustriaDati'
import { contabilitaDi, costoResiduoMedio } from './lib/contabilita'
import { transazioniSalvate } from './lib/profitti'
import type { RispostaFuzzwork } from './lib/trasporto'

const percentuale = (n: number) =>
  new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(n)

// Importi brevi: «13,4 Mln ISK», ma anche «45.000 ISK» per le cifre piccole.
const milioni = (n: number) => formattaBreve(n) + ' ISK'

function durata(secondi: number): string {
  const min = Math.max(1, Math.round(secondi / 60))
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h === 0) return t('{m} min', { m })
  return m === 0 ? t('{h} h', { h }) : t('{h} h {m} min', { h, m })
}

const VENDITA: Record<Impostazioni['venditaIndustria'], { etichetta: () => string; descrizione: () => string }> = {
  ordine: {
    etichetta: () => t('Con un ordine di vendita'),
    descrizione: () => t('Metti un tuo ordine appena sotto il venditore più economico: guadagni di più ma aspetti.'),
  },
  subito: {
    etichetta: () => t('Vendi subito'),
    descrizione: () => t('Vendi agli ordini di acquisto che ci sono già: incassi subito, ma a un prezzo più basso.'),
  },
}

/** Dati comuni alle due sottoschede: tasse, skill e dove costruisci. */
function useBase(characterId: number) {
  const imp = useImpostazioni()
  const [tasse, setTasse] = useState<Tasse | null>(null)
  const [skill, setSkill] = useState<Skill | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  // I tuoi blueprint: undefined mentre li leggo, null se il login non ha il permesso.
  const [miei, setMiei] = useState<MieiBlueprint | null | undefined>(undefined)
  const [erroreMiei, setErroreMiei] = useState<string | null>(null)
  useEffect(() => {
    Promise.all([tasseDelPersonaggio(characterId), caricaSkill(characterId)])
      .then(([t, s]) => {
        setTasse(t)
        setSkill(s)
        setErrore(null) // un tentativo precedente fallito non resta a schermo
      })
      .catch((e: Error) => setErrore(e.message))
    const p = caricaMieiBlueprint(characterId)
    if (!p) setMiei(null)
    else p.then(setMiei).catch((e: Error) => setErroreMiei(e.message))
  }, [characterId])
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  // Si costruisce nella base, se c'è; altrimenti nel sistema dell'hub.
  const sistema = imp.base?.sistemaId ?? hub.sistema
  const nomeSistema = imp.base?.nome ?? hub.nome
  // La stazione o struttura esatta, se scelta (e se è ancora nel sistema della base)
  const scelta = imp.strutturaIndustria && imp.strutturaIndustria.sistemaId === sistema ? imp.strutturaIndustria : null
  const luogo = scelta?.luogoId ?? null
  const nomeLuogo = scelta?.nome ?? null
  // Tassa scritta dal giocatore (dato dichiarato): per la struttura scelta; senza struttura, quella vecchia per sistema.
  // Con la struttura, il valore vecchio del sistema non vale da solo: lo propongo soltanto.
  const struttura = imp.struttureIndustria[String(luogo ?? sistema)] ?? null
  const strutturaDelSistema = luogo !== null ? (imp.struttureIndustria[String(sistema)] ?? null) : null
  // Alpha: qualche skill allenata più in alto di quanto il gioco lascia usare.
  const alpha = skill ? [...skill.values()].some((s) => s.allenato > s.attivo) : false
  // Lavori di produzione insieme: 1 più Mass Production e Advanced Mass Production; il giocatore può scriverne meno
  const lineeDaSkill = skill ? 1 + livello(skill, SKILL.massProduction) + livello(skill, SKILL.advancedMassProduction) : 1
  const linee = imp.lineeIndustria ?? lineeDaSkill
  // Copia e invenzione insieme: 1 più Laboratory Operation e Advanced Laboratory Operation
  const laboratori = skill ? 1 + livello(skill, SKILL.laboratoryOperation) + livello(skill, SKILL.advancedLaboratoryOperation) : 1
  return {
    characterId,
    imp,
    tasse,
    skill,
    errore,
    hub,
    sistema,
    nomeSistema,
    luogo,
    nomeLuogo,
    struttura,
    strutturaDelSistema,
    alpha,
    miei,
    erroreMiei,
    lineeDaSkill,
    linee,
    laboratori,
  }
}

export default function Industria({ characterId, saldo }: { characterId: number; saldo: number | null }) {
  const b = useBase(characterId)
  return (
    <section className="occasioni industria">
      {b.imp.schedaIndustria === 'classifica' ? (
        <Classifica b={b} saldo={saldo} />
      ) : b.imp.schedaIndustria === 'piano' ? (
        <PianoProduzione
          key={characterId}
          b={b}
          saldo={saldo}
          parametri={
            <>
              <SceltaLivello b={b} />
              <Parametri b={b} />
              <div className="stazione-gioco">
                <p>{tx('Costruisci a {sistema}.', { sistema: <b>{b.nomeSistema}</b> })}</p>
                <StrutturaDiLavoro b={b} />
              </div>
            </>
          }
        />
      ) : b.imp.schedaIndustria === 'lavori' ? null : b.imp.schedaIndustria === 'mappa' ? (
        <MappaEconomica b={b} characterId={characterId} />
      ) : (
        <Calcolatore b={b} saldo={saldo} />
      )}
    </section>
  )
}

export type Base = ReturnType<typeof useBase>

function Parametri({ b }: { b: Base }) {
  const { imp } = b
  const numero = (s: string, max: number) => Math.max(0, Math.min(max, Math.round(Number(s) || 0)))
  return (
    <>
      <div className="filtri">
        <label>
          <span className="etichetta">{t('Hub dove compri e vendi')}</span>
          <select value={imp.hubIndice} onChange={(e) => cambiaImpostazioni({ hubIndice: Number(e.target.value) })}>
            {HUB.map((h, i) => (
              <option key={h.stazione} value={i}>
                {h.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="etichetta">{t('Efficienza materiali (ME) 0-10')}</span>
          <input
            inputMode="numeric"
            value={imp.me}
            onChange={(e) => cambiaImpostazioni({ me: numero(e.target.value, 10) })}
          />
        </label>
        <label>
          <span className="etichetta">{t('Efficienza tempo (TE) 0-20')}</span>
          <input
            inputMode="numeric"
            value={imp.te}
            onChange={(e) => cambiaImpostazioni({ te: numero(e.target.value, 20) })}
          />
        </label>
      </div>
      <p className="tenue piccolo">
        {t('ME e TE sono le ricerche fatte sul blueprint. Se lo compri nuovo e non lo ricerchi, metti 0 e 0.')}{' '}
        <StatoMiei b={b} />
      </p>
      {b.miei && b.miei.size > 0 && <BlueprintUnoPerUno characterId={b.characterId} />}
      <div className="scelta">
        <div>
          <span className="etichetta">{t('Come vendi il prodotto')}</span>
          <div className="segmenti" role="radiogroup" aria-label={t('Come vendi il prodotto')}>
            {(Object.keys(VENDITA) as Impostazioni['venditaIndustria'][]).map((k) => (
              <button
                key={k}
                role="radio"
                aria-checked={imp.venditaIndustria === k}
                className={imp.venditaIndustria === k ? 'attiva' : ''}
                onClick={() => cambiaImpostazioni({ venditaIndustria: k })}
              >
                {VENDITA[k].etichetta()}
              </button>
            ))}
          </div>
          <p className="tenue piccolo">{VENDITA[imp.venditaIndustria].descrizione()}</p>
        </div>
      </div>
      <SceltaLotto b={b} />
    </>
  )
}

/** Dice se uso i blueprint del personaggio, o cosa fare per usarli. */
function StatoMiei({ b }: { b: Base }) {
  if (b.erroreMiei) return <>{t('Non riesco a leggere i tuoi blueprint: {errore}', { errore: b.erroreMiei })}</>
  if (b.miei === null)
    return (
      <b>
        {t('Per usare i tuoi blueprint esci e rifai il login una volta: il programma chiede un permesso nuovo, solo per leggerli.')}
      </b>
    )
  if (b.miei === undefined) return <>{t('Leggo i tuoi blueprint…')}</>
  const occupati = [...b.miei.values()].reduce((s, m) => s + (m.occupati ?? 0), 0)
  return (
    <>
      {t('Hai {n} blueprint: per quelli uso i loro ME e TE, questi valori servono per gli altri.', {
        n: formattaNumero(b.miei.size),
      })}
      {occupati > 0 &&
        ' ' +
          (occupati === 1
            ? t('Uno è in un lavoro non ancora consegnato: lo conto, ma finché il lavoro non finisce non è libero.')
            : t('{n} sono in lavori non ancora consegnati: li conto, ma finché il lavoro non finisce non sono liberi.', {
                n: formattaNumero(occupati),
              }))}
    </>
  )
}

/** «Tuo blueprint: originale, ME 10, TE 20» oppure «3 copie, 30 run, …». */
function descriviMio(m: MioBlueprint): string {
  return m.originale
    ? t('Tuo blueprint: originale, ME {me}, TE {te}', { me: m.me, te: m.te })
    : m.copie === 1
      ? t('Tuo blueprint: una copia con {run} run, ME {me}, TE {te}', { run: formattaNumero(m.run), me: m.me, te: m.te })
      : t('Tuo blueprint: {copie} copie con {run} run in tutto, ME {me}, TE {te}', {
        copie: m.copie,
        run: formattaNumero(m.run),
        me: m.me,
        te: m.te,
      })
}

function DoveCostruisci({ b, indici }: { b: Base; indici: Indici | null }) {
  const indice = indici?.produzione ?? null
  // Un indice che CCP non pubblica per il sistema non vale zero: lo dico
  const mostra = (x: number | null) => (x === null ? '…' : Number.isFinite(x) ? percentuale(x) : t('non pubblicato da CCP'))
  return (
    <div className="stazione-gioco">
      <p>
      {tx('Costruisci a {sistema}: indice di costo {indice}, invenzione {invenzione}.', {
        sistema: <b>{b.nomeSistema}</b>,
        indice: <b>{mostra(indice)}</b>,
        invenzione: <b>{mostra(indici?.invenzione ?? null)}</b>,
      })}{' '}
      {b.alpha && (
        <span className="tenue piccolo">
          {t('Account Alpha: paghi il {pct} in più sulle tasse di produzione.', { pct: percentuale(INDUSTRIA.tassaAlpha) })}{' '}
        </span>
      )}
      {!b.imp.base && (
        <span className="tenue piccolo">
          {t('Salva la tua base nella scheda Personaggio per calcolare dove costruisci davvero.')}
        </span>
      )}
      {indice !== null && indice > 0.08 && (
        <span className="tenue piccolo">
          {' '}
          {t("L'indice è alto: in un sistema vicino con meno produzione paghi meno tasse sul lavoro.")}
        </span>
      )}
      </p>
      <StrutturaDiLavoro b={b} />
    </div>
  )
}

/** La stazione o struttura esatta dove costruisci e la sua tassa: in Cosa costruire, nel calcolatore e nel piano. */
function StrutturaDiLavoro({ b }: { b: Base }) {
  return (
    <>
      <SceltaStruttura
        characterId={b.characterId}
        sistema={b.sistema}
        nomeSistema={b.nomeSistema}
        scelta={b.luogo !== null ? { luogoId: b.luogo, nome: b.nomeLuogo ?? String(b.luogo) } : null}
      />
      <TassaStruttura
        chiave={b.luogo ?? b.sistema}
        nome={b.nomeLuogo ?? b.nomeSistema}
        dichiarata={b.struttura}
        suggerita={b.strutturaDelSistema}
      />
    </>
  )
}

// ---------- classifica ----------

/** Cassa per un lotto, in milioni: proposta la metà del portafoglio. */
function useCassa(saldo: number | null) {
  const [testo, setTesto] = useState('')
  const [errore, setErrore] = useState(false)
  useRiempiUnaVolta(saldo !== null, () =>
    setTesto((v) => (v === '' ? String(Math.max(1, Math.floor(saldo! / 2 / 1_000_000))) : v)),
  )
  return { testo, setTesto, errore, setErrore }
}

/** Il valore in ISK: null se il campo è vuoto (non indicata), NaN se è scritto male. */
const leggiCassa = (testo: string) => (testo.trim() === '' ? null : Number(testo.replace(',', '.')) * 1_000_000)

function CampoCassa({ id, c }: { id: string; c: ReturnType<typeof useCassa> }) {
  return (
    <label>
      <span className={`etichetta ${c.errore ? 'da-correggere' : ''}`}>
        {t('Cassa per un lotto (milioni ISK)')} {c.errore && <em>{t('da correggere')}</em>}
      </span>
      <input
        id={id}
        inputMode="decimal"
        value={c.testo}
        aria-invalid={c.errore || undefined}
        onChange={(e) => {
          c.setTesto(e.target.value)
          c.setErrore(false)
        }}
      />
    </label>
  )
}

/** T1, T2 o tutti: la stessa scelta per la classifica e per il piano. */
function SceltaLivello({ b }: { b: Base }) {
  const { imp } = b
  return (
    <div className="scelta">
      <div>
        <span className="etichetta">{t('Cosa cerco')}</span>
        <div className="segmenti" role="radiogroup" aria-label={t('Cosa cerco')}>
          {LIVELLI.map((l) => (
            <button
              key={l.id}
              role="radio"
              aria-checked={imp.livelloIndustria === l.id}
              className={imp.livelloIndustria === l.id ? 'attiva' : ''}
              onClick={() => cambiaImpostazioni({ livelloIndustria: l.id })}
            >
              {l.etichetta()}
            </button>
          ))}
        </div>
        {imp.livelloIndustria !== 'T1' && (
          <p className="tenue piccolo">
            {t(
              'Il T2 richiede un account Omega. Il blueprint T2 si ottiene con l’invenzione: nel costo conto datacore, decryptor, copia del blueprint T1 e tasse, divisi per la probabilità di riuscita con le tue skill. Per ogni oggetto scelgo il decryptor più conveniente.',
            )}
          </p>
        )}
      </div>
    </div>
  )
}

function Classifica({ b, saldo }: { b: Base; saldo: number | null }) {
  const { imp } = b
  const cassaCampo = useCassa(saldo)
  const [risultato, setRisultato] = useState<RisultatoRicerca | null>(null)
  // Ogni ricerca ha il suo numero: il risultato di una ricerca superata (o di un altro personaggio) non si mostra
  const ultima = useRef(0)
  const [avanzamento, setAvanzamento] = useState<string | null>(null)
  const [errore, setErrore] = useState<string | null>(null)

  const cerca = async () => {
    if (!b.tasse) return
    const cassa = leggiCassa(cassaCampo.testo)
    if (cassa === null || !(cassa > 0)) {
      setErrore(t('Scrivi quanta cassa puoi usare per un lotto, maggiore di zero.'))
      cassaCampo.setErrore(true)
      document.getElementById('industria-budget')?.focus()
      return
    }
    setErrore(null)
    cassaCampo.setErrore(false)
    setRisultato(null)
    setAvanzamento(t('Avvio la ricerca…'))
    const numero = ++ultima.current
    const personaggio = b.characterId
    const attuale = () => numero === ultima.current && personaggio === leggiSessione()?.characterId
    try {
      const r =
        await cercaDaCostruire(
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
            miei: b.miei,
            struttura: b.struttura,
            linee: b.linee,
            laboratori: b.laboratori,
          },
          {
            soloConSkill: imp.soloConSkill,
            livelloTech: imp.livelloIndustria,
            soloMiei: imp.soloMiei && !!b.miei,
            obiettivo: imp.obiettivoIndustria,
            orizzonteGiorni: imp.orizzonteIndustria,
          },
          (s) => attuale() && setAvanzamento(s),
          b.luogo,
        )
      if (!attuale()) return
      setRisultato(r)
      registraUso('industria')
    } catch (e) {
      if (attuale()) setErrore((e as Error).message)
    } finally {
      if (numero === ultima.current) setAvanzamento(null)
    }
  }

  return (
    <>
      <h2>{t('Cosa conviene costruire')}</h2>
      <p className="tenue">
        {t(
          'Per ogni oggetto cerco il lotto migliore entro i giorni scelti: materiali comprati nell’hub, tasse dei lavori, linee di produzione, cassa e quanto compra il mercato. Ogni lotto è ricalcolato per intero, e la classifica segue l’obiettivo scelto: lo stesso del calcolatore.',
        )}
      </p>
      <SceltaLivello b={b} />
      <Parametri b={b} />
      <div className="filtri">
        <CampoCassa id="industria-budget" c={cassaCampo} />
        <button className="primario" onClick={cerca} disabled={!b.tasse || avanzamento !== null}>
          {avanzamento ? t('Cerco…') : risultato ? t('Cerca di nuovo') : t('Trova cosa costruire')}
        </button>
      </div>
      <label className="interruttore">
        <input
          type="checkbox"
          checked={imp.soloConSkill}
          onChange={(e) => cambiaImpostazioni({ soloConSkill: e.target.checked })}
        />
        {t('Solo quello che posso costruire con le mie skill')}
      </label>
      <label className="interruttore">
        <input
          type="checkbox"
          checked={imp.soloMiei && !!b.miei}
          disabled={!b.miei}
          onChange={(e) => cambiaImpostazioni({ soloMiei: e.target.checked })}
        />
        {t('Solo i blueprint che ho (per il T2 basta il blueprint T1 da cui inventarlo)')}
      </label>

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

      {risultato && (
        <>
          <DoveCostruisci b={b} indici={risultato.indici} />
          {risultato.proposte.length === 0 ? (
            <p className="tenue">{t('Niente di conveniente con questi valori. Prova un altro hub, ME più alto, più giorni o più cassa.')}</p>
          ) : (
            <ol className="elenco">
              {risultato.proposte.map((p, i) => (
                <SchedaProposta key={p.scelto.calcolo.ricetta.prodotto} p={p} posizione={i + 1} r={risultato} />
              ))}
            </ol>
          )}
          {risultato.incompleti > 0 && (
            <p className="segnale attenzione" role="status">
              <span aria-hidden="true">⚠️</span> <span className="visivamente-nascosto">{t('Attenzione:')} </span>
              {t('{n} oggetti esclusi perché CCP non pubblica un dato che serve (prezzo di riferimento o indice di costo): il loro costo sarebbe sbagliato per difetto. Puoi controllarli uno per uno nel Calcolatore.', {
                n: formattaNumero(risultato.incompleti),
              })}
            </p>
          )}
          {imp.venditaIndustria === 'subito' && (
            <p className="tenue piccolo">
              {t('Vendita subito: qui uso il miglior compratore dell’hub e il volume in acquisto (stima). Nel Calcolatore leggo i compratori veri da CCP.')}
            </p>
          )}
          <p className="tenue piccolo">
            {t(
              'Non è contato il prezzo del blueprint, che compri una volta sola. Le tasse sono calcolate dalle tue skill; le standing non sono ancora considerate. Controlla sempre il mercato nel gioco prima di comprare.',
            )}{' '}
            {t('Le vendite sono quelle della regione dell’hub (storico di CCP), con una quota PROVVISORIA del {pct}: non sono vendite osservate nell’hub.', {
              pct: percentuale(INDUSTRIA.quotaMercato),
            })}
          </p>
        </>
      )}
    </>
  )
}

function SkillMancanti({ c, nomi }: { c: Calcolo; nomi: Record<number, string> }) {
  if (c.skillMancanti.length === 0) return null
  return (
    <p className="segnale attenzione">
      <span aria-hidden="true">⚠️</span> <span className="visivamente-nascosto">{t('Attenzione:')} </span>
      {t('Ti mancano le skill: {elenco}', {
        elenco: c.skillMancanti
          .map((s) => t('{skill} {lv} (hai {hai})', { skill: nomi[s.id] ?? s.id, lv: s.lv, hai: s.hai }))
          .join(', '),
      })}
    </p>
  )
}

function SchedaProposta({ p, posizione, r }: { p: Proposta; posizione: number; r: RisultatoRicerca }) {
  const s = p.scelto
  const c = s.calcolo
  const id = c.ricetta.prodotto
  const nomi = r.nomi
  return (
    <li className={`occasione ${posizione === 1 ? 'la-migliore' : ''}`}>
      <div className="posizione" aria-hidden="true">
        {posizione}
      </div>
      <img src={iconaOggetto(id)} alt="" width={48} height={48} />
      <div className="ordine-corpo">
        <strong className="nome">
          {c.ricetta.tech === 2 && <span className="tipo">T2</span>} {nomi[id]}
        </strong>
        <div className="profitto">
          {formattaIsk(s.utile)}{' '}
          <span className="tenue piccolo">
            {t('di utile con un lotto di {n} run ({pezzi})', { n: formattaNumero(s.run), pezzi: testoPezzi(c.pezzi) })}
          </span>
        </div>
        <div className="ordine-riga dati">
          <span>{tx('cassa {isk}', { isk: <b>{milioni(s.cassa)}</b> })}</span>
          <span>{tx('ciclo {giorni}', { giorni: <b>{s.giorniCiclo === null ? t('non noto') : testoDurata(s.giorniCiclo)}</b> })}</span>
          {s.perGiornoCiclo !== null && <span>{tx('{isk} per giorno del ciclo', { isk: <b>{milioni(s.perGiornoCiclo)}</b> })}</span>}
        </div>
        <div className="ordine-riga dati tenue">
          <span>{t('Margine netto {pct}', { pct: percentuale(s.margine) })}</span>
          <span>{t('{isk} per ora di linea', { isk: milioni(s.perOraLinea) })}</span>
          <span>{t('{isk} per ora tua', { isk: milioni(s.perOraAttiva) })}</span>
          {s.rendimentoGiorno !== null && <span>{t('Rendimento {pct} al giorno', { pct: percentuale(s.rendimentoGiorno) })}</span>}
          <span>{t('Produzione {giorni}', { giorni: testoDurata(s.giorniProduzione) })}</span>
          <span>{t('Vendite nella regione: {n} al giorno', { n: formattaNumero(Math.round(p.vendutiAlGiorno)) })}</span>
          {c.mio && <span>{descriviMio(c.mio)}</span>}
          {c.invenzione && (
            <span>
              {t('Invenzione: riesce il {pct}, costa {isk} per run', {
                pct: percentuale(c.invenzione.probabilita),
                isk: milioni(c.invenzione.costo / Math.max(1, c.invenzione.runDaInventare)),
              })}
              {' · '}
              {c.invenzione.decryptor ? nomi[c.invenzione.decryptor.id] : t('senza decryptor')}
            </span>
          )}
        </div>
        <p className="piccolo">
          {t('In classifica per «{obiettivo}».', { obiettivo: OBIETTIVI[r.obiettivo].etichetta() })}{' '}
          {p.lotto.vincolo && t('Il lotto è limitato da «{limite}».', { limite: LIMITI[p.lotto.vincolo]() })}
        </p>
        {s.stress.tutti < 0 && (
          <p className="segnale attenzione" role="status">
            <span aria-hidden="true">⚠️</span> <span className="visivamente-nascosto">{t('Attenzione:')} </span>
            {t('Margine stretto: con il prodotto più basso e i materiali più cari del 10% andrebbe in perdita.')}
          </p>
        )}
        <SkillMancanti c={c} nomi={nomi} />
        <div className="azioni">
          <button
            className="primario"
            onClick={() => cambiaImpostazioni({ schedaIndustria: 'calcolatore', prodottoCalcolatore: id, runCalcolatore: s.run })}
          >
            {t('Apri nel calcolatore')}
          </button>
          <BottoneMappa typeId={id} />
          <BottoneGioco typeId={id} />
        </div>
      </div>
    </li>
  )
}

/** Collegamento alla «Mappa economica» con l'oggetto al centro. */
export function BottoneMappa({ typeId }: { typeId: number }) {
  return (
    <button onClick={() => cambiaImpostazioni({ gruppo: 'industria', schedaIndustria: 'mappa', oggettoMappa: typeId })}>
      {t('Vedi nella mappa')}
    </button>
  )
}

function BottoneGioco({ typeId }: { typeId: number }) {
  const [messaggio, setMessaggio] = useState<string | null>(null)
  return (
    <>
      <button
        onClick={async () => {
          try {
            await apriNelGioco(typeId)
            setMessaggio(testoFinestraInviata())
          } catch (e) {
            setMessaggio((e as Error).message)
          }
          setTimeout(() => setMessaggio(null), 6000)
        }}
      >
        {t('Apri nel gioco')}
      </button>
      {messaggio && (
        <div className="messaggio" role="status">
          {messaggio}
        </div>
      )}
    </>
  )
}

const LIVELLI: { id: LivelloTech; etichetta: () => string }[] = [
  { id: 'T1', etichetta: () => t('Solo T1') },
  { id: 'T2', etichetta: () => t('Solo T2') },
  { id: 'tutti', etichetta: () => t('T1 e T2') },
]

function Invenzione({ c, nomi }: { c: Calcolo; nomi: Record<number, string> }) {
  const inv = c.invenzione!
  const r = c.ricetta.invenzione!
  return (
    <div className="blocco-invenzione">
      <h3>{t('Invenzione')}</h3>
      <p className="piccolo">
        {tx(
          'Da una copia di {blueprint} con i datacore e {decryptor}. Probabilità di riuscita: {pct}. Ogni copia riuscita dà {run} run con ME {me} e TE {te}.',
          {
            blueprint: <b>{nomi[r.blueprintT1]}</b>,
            decryptor: <b>{inv.decryptor ? nomi[inv.decryptor.id] : t('nessun decryptor')}</b>,
            pct: <b>{percentuale(inv.probabilita)}</b>,
            run: <b>{inv.runPerCopia}</b>,
            me: inv.me,
            te: inv.te,
          },
        )}
      </p>
      <TestoInvenzione c={c} />
      <p className="tenue piccolo">
        {inv.runDaCopiare > 0
          ? t('Tempi: prima la copia del blueprint T1 ({run} run, {copia}), poi l’invenzione ({tentativi} tentativi su {laboratori} laboratori, {invenzione}); la produzione parte dopo.', {
              run: formattaNumero(inv.runDaCopiare),
              copia: inv.durataCopia === null ? t('tempo non noto') : durata(inv.durataCopia),
              tentativi: formattaNumero(inv.tentativiPianificati),
              laboratori: formattaNumero(inv.laboratori),
              invenzione: durata(inv.durataInvenzione),
            })
          : t('Tempi: l’invenzione ({tentativi} tentativi su {laboratori} laboratori, {invenzione}) usa le copie T1 che hai già; la produzione parte dopo.', {
              tentativi: formattaNumero(inv.tentativiPianificati),
              laboratori: formattaNumero(inv.laboratori),
              invenzione: durata(inv.durataInvenzione),
            })}{' '}
        {t('Sono i tempi di base di CCP, senza le riduzioni di skill e struttura: una stima prudente.')}
        {inv.runCopieT1 > 0 &&
          ' ' + t('Usi prima {n} run delle copie T1 che hai.', { n: formattaNumero(inv.runCopieT1) })}
      </p>
      <div className="tabella-scorre">
        <table className="tabella">
          <thead>
            <tr>
              <th scope="col">{t('Datacore e decryptor')}</th>
              <th scope="col">{t('Da comprare')}</th>
              <th scope="col">{t('Prezzo')}</th>
            </tr>
          </thead>
          <tbody>
            {datacoreNecessari(c).map((d) => (
              <tr key={d.id}>
                <td>{nomi[d.id]}</td>
                <td>{formattaNumero(d.quantita)}</td>
                <td>{formattaIsk(inv.datacore.find((x) => x.id === d.id)?.prezzo ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="tenue piccolo">
        {t(
          'Ogni tentativo costa {tentativo}: datacore, decryptor, tasse dell’invenzione e {copia} per copiare un run del blueprint T1.',
          { tentativo: milioni(inv.costoTentativo), copia: milioni(inv.costoCopia) },
        )}
      </p>
    </div>
  )
}

// ---------- calcolatore ----------

/**
 * Costo opportunità dei materiali che hai già: usarli vuol dire rinunciare a venderli. Mostra
 * quanto incasseresti vendendoli adesso, quanto li avevi pagati e quanto costerebbe ricomprarli.
 */
function CostoOpportunita({ c, b, prezzi, nomi }: { c: Calcolo; b: Base; prezzi: RispostaFuzzwork; nomi: Record<number, string> }) {
  // Le scorte valgono solo dove costruisci: quelle in altri sistemi richiedono un trasporto
  const ids = useMemo(() => c.materiali.map((m) => m.id), [c.materiali])
  const scorte = useScorteDove(b.characterId, b.sistema, ids, b.luogo)
  if (!b.tasse) return null
  if (scorte === undefined) return <p className="tenue piccolo">{t('Controllo quali materiali hai già…')}</p>
  if (scorte === null)
    return <p className="tenue piccolo">{t('Non posso leggere il tuo magazzino (permesso degli asset): il conto considera tutti i materiali da comprare.')}</p>
  const altrove = c.materiali.filter((m) => (scorte.altrove.get(m.id) ?? 0) > 0)
  const notaAltrove = altrove.length > 0 && (
    <p className="tenue piccolo">
      {t('Hai anche {elenco} in altri sistemi: per usarli devi portarli a {sistema}, e il trasporto non è contato. Qui conto solo le scorte dove costruisci.', {
        elenco: altrove.map((m) => `${formattaNumero(scorte.altrove.get(m.id)!)} ${nomi[m.id] ?? m.id}`).join(', '),
        sistema: b.nomeSistema,
      })}
    </p>
  )
  const acquisto = new Map(c.materiali.map((m) => [m.id, Number(prezzi[m.id]?.buy.max) || 0]))
  const o = costoOpportunita(c.materiali, scorte.qui, acquisto, costoResiduoMedio(contabilitaDi(transazioniSalvate())), b.tasse.vendita, c.profitto)
  const tuoi = o.materiali.filter((m) => m.usati > 0)
  if (!tuoi.length)
    return (
      <>
        <p className="tenue piccolo">
          {t('Non hai nessuno di questi materiali a {sistema}: li compri tutti, e il conto sopra è già quello giusto.', { sistema: b.nomeSistema })}
        </p>
        {notaAltrove}
      </>
    )
  const isk = (n: number | null) => (n === null ? '—' : milioni(n))
  return (
    <div className="pannello blocco opportunita">
      <h4>{t('Conviene usare i materiali che hai?')}</h4>
      <div className="tabella-scorre">
        <table className="tabella">
          <thead>
            <tr>
              <th scope="col">{t('Materiale')}</th>
              <th scope="col">{t('Ne usi dei tuoi')}</th>
              <th scope="col">{t('Se li vendi adesso')}</th>
              <th scope="col">{t('Li avevi pagati')}</th>
              <th scope="col">{t('Per ricomprarli')}</th>
            </tr>
          </thead>
          <tbody>
            {tuoi.map((m) => (
              <tr key={m.id}>
                <td>{nomi[m.id] ?? m.id}</td>
                <td>
                  {formattaNumero(m.usati)} / {formattaNumero(m.servono)}
                </td>
                <td>{m.seLiVendi === null ? t('nessun compratore') : isk(m.seLiVendi)}</td>
                <td>{m.costoStorico === null ? t('non salvato') : isk(m.costoStorico)}</td>
                <td>{m.riacquisto === null ? t('non in vendita') : isk(m.riacquisto)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        {o.profittoControVendita === null
          ? t('Manca un prezzo (nessun compratore o niente in vendita): non faccio il confronto, invece di contare zero.')
          : o.profittoControVendita >= 0
            ? t('Usando i tuoi materiali rinunci a {vendi} che incasseresti vendendoli adesso. Produrre rende {isk} più che vendere i materiali.', {
                vendi: milioni(o.seLiVendi),
                isk: milioni(o.profittoControVendita),
              })
            : t('Usando i tuoi materiali rinunci a {vendi} che incasseresti vendendoli adesso. Produrre rende {isk} meno che vendere i materiali: conviene venderli.', {
                vendi: milioni(o.seLiVendi),
                isk: milioni(-o.profittoControVendita),
              })}
      </p>
      <p className="tenue piccolo">
        {t('Il costo pagato (dallo storico salvato) dice quanto hai speso, non quanto valgono oggi: per decidere conta quanto incasseresti vendendoli adesso, tassa di vendita tolta.')}
      </p>
      {notaAltrove}
    </div>
  )
}

function Calcolatore({ b, saldo }: { b: Base; saldo: number | null }) {
  const { imp } = b
  const [dati, setDati] = useState<DatiIndustria | null>(null)
  const [testo, setTesto] = useState('')
  // Dalla classifica arriva anche il lotto consigliato
  const [runTesto, setRunTesto] = useState(String(imp.runCalcolatore ?? 1))
  const cassaCampo = useCassa(saldo)
  const [contesto, setContesto] = useState<ContestoLotto | null>(null)
  const [calcolo, setCalcolo] = useState<Calcolo | null>(null)
  const [prezziCalcolo, setPrezziCalcolo] = useState<RispostaFuzzwork | null>(null)
  const [indici, setIndici] = useState<Indici | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [daCorreggere, setDaCorreggere] = useState<'oggetto' | 'run' | 'budget' | 'tentativi' | null>(null)
  // T2: tentativi d'invenzione che prepari; vuoto = quelli attesi, arrotondati per eccesso
  const [tentativiTesto, setTentativiTesto] = useState('')
  const [inCorso, setInCorso] = useState(false)
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const [senzaBook, setSenzaBook] = useState(false) // i compratori veri non si sono letti: resta la stima
  // Il risultato di un calcolo superato (o di un altro personaggio) non sostituisce quello nuovo
  const ultimo = useRef(0)

  useEffect(() => {
    caricaRicette()
      .then(setDati)
      .catch((e: Error) => setErrore(e.message))
  }, [])

  // Se arrivi dalla classifica, l'oggetto è già scelto.
  useEffect(() => {
    if (dati && imp.prodottoCalcolatore) setTesto(dati.nomi[imp.prodottoCalcolatore] ?? '')
  }, [dati, imp.prodottoCalcolatore])

  const perNome = useMemo(() => {
    const m = new Map<string, number>()
    dati?.ricette.forEach((r) => m.set((dati.nomi[r.prodotto] ?? '').toLowerCase(), r.prodotto))
    return m
  }, [dati])

  const sbaglia = (campo: 'oggetto' | 'run' | 'budget' | 'tentativi', testoErrore: string) => {
    setErrore(testoErrore)
    setDaCorreggere(campo)
    if (campo === 'budget') cassaCampo.setErrore(true)
    document.getElementById(`calcolatore-${campo}`)?.focus()
  }

  // Cassa: vuota = non indicata (il lotto non ne tiene conto, e lo dice); scritta male = da correggere
  const cassa = leggiCassa(cassaCampo.testo)
  const cassaValida = cassa === null || cassa > 0

  const calcolaOra = async (runScelti?: number) => {
    if (!dati || !b.tasse) return
    const id = perNome.get(testo.trim().toLowerCase())
    const run = runScelti ?? Math.round(Number(runTesto.replace(',', '.')))
    if (!id) return sbaglia('oggetto', t('Non trovo «{nome}» tra gli oggetti che si costruiscono. Scegli un nome dall’elenco.', { nome: testo }))
    if (!(run >= 1)) return sbaglia('run', t('Il numero di run deve essere almeno 1.'))
    if (!cassaValida) return sbaglia('budget', t('Scrivi la cassa in milioni di ISK, maggiore di zero, oppure lascia vuoto.'))
    const tentativi = tentativiTesto.trim() === '' ? null : Number(tentativiTesto.trim())
    if (tentativi !== null && !(Number.isInteger(tentativi) && tentativi >= 1 && tentativi <= 10_000))
      return sbaglia('tentativi', t('I tentativi sono un numero intero da 1 in su, oppure lascia vuoto per quelli attesi.'))
    if (runScelti !== undefined) setRunTesto(String(runScelti))
    setErrore(null)
    setDaCorreggere(null)
    cassaCampo.setErrore(false)
    cambiaImpostazioni({ prodottoCalcolatore: id, runCalcolatore: null })
    setInCorso(true)
    const numero = ++ultimo.current
    const personaggio = b.characterId
    const attuale = () => numero === ultimo.current && personaggio === leggiSessione()?.characterId
    try {
      const r = dati.perProdotto.get(id)!
      const subito = imp.venditaIndustria === 'subito'
      const [prezzi, adjusted, ind, book, vendite] = await Promise.all([
        // Anche i prezzi dei componenti, per confrontare comprarli con produrli
        prezziPerRicette(b.hub, [r, ...ricetteCollegate(r, dati.perProdotto)]),
        prezziDiRiferimento(),
        indiciDiCosto(b.sistema),
        // Vendita subito: i compratori veri della regione; se CCP non risponde resta la stima aggregata
        subito ? compratoriDelProdotto(b.hub, r.prodotto).catch(() => null) : Promise.resolve(null),
        // Con un ordine: quanto si vende nella regione, per sapere in quanti giorni torna la cassa
        subito ? Promise.resolve(null) : venditeDelProdotto(b.hub, r.prodotto).catch(() => null),
      ])
      if (!attuale()) return
      const par = {
        me: imp.me,
        te: imp.te,
        decryptor: imp.decryptor,
        alpha: b.alpha,
        indici: ind,
        modoVendita: imp.venditaIndustria,
        tasse: b.tasse,
        skill: b.skill,
        miei: b.miei,
        struttura: b.struttura,
        book,
        laboratori: b.laboratori,
        tentativi,
      }
      setIndici(ind)
      setPrezziCalcolo(prezzi)
      setSenzaBook(subito && !book)
      setContesto({ ricetta: r, par, prezzi, adjusted, vendite, perProdotto: dati.perProdotto })
      setCalcolo(calcola(r, { ...par, run, linee: b.linee }, prezzi, adjusted))
      registraUso('industria')
    } catch (e) {
      if (attuale()) setErrore((e as Error).message)
    } finally {
      if (numero === ultimo.current) setInCorso(false)
    }
  }

  const copia = async (contenuto: string, fatto: string) => {
    try {
      await navigator.clipboard.writeText(contenuto)
      setMessaggio(fatto)
    } catch {
      setMessaggio(t('Non riesco a copiare: scrivilo a mano'))
    }
    setTimeout(() => setMessaggio(null), 3000)
  }

  const c = calcolo
  return (
    <>
      <h2>{t('Calcolatore di produzione')}</h2>
      <p className="tenue">{t('Scegli un oggetto T1 o T2: ti dico materiali, costi, tempo e quanto guadagni.')}</p>
      <div className="filtri">
        <label>
          <span className={`etichetta ${daCorreggere === 'oggetto' ? 'da-correggere' : ''}`}>
            {t('Oggetto da costruire')} {daCorreggere === 'oggetto' && <em>{t('da correggere')}</em>}
          </span>
          <input
            id="calcolatore-oggetto"
            list="oggetti-costruibili"
            placeholder={t('es. Rifter')}
            value={testo}
            aria-invalid={daCorreggere === 'oggetto' || undefined}
            onChange={(e) => {
              setTesto(e.target.value)
              setDaCorreggere(null)
            }}
          />
          <datalist id="oggetti-costruibili">
            {dati?.ricette.map((r) => <option key={r.prodotto} value={dati.nomi[r.prodotto]} />)}
          </datalist>
        </label>
        <label>
          <span className={`etichetta ${daCorreggere === 'run' ? 'da-correggere' : ''}`}>
            {t('Run')} {daCorreggere === 'run' && <em>{t('da correggere')}</em>}
          </span>
          <input
            id="calcolatore-run"
            inputMode="numeric"
            value={runTesto}
            aria-invalid={daCorreggere === 'run' || undefined}
            onChange={(e) => {
              setRunTesto(e.target.value)
              setDaCorreggere(null)
            }}
          />
        </label>
        {dati && dati.perProdotto.get(perNome.get(testo.trim().toLowerCase()) ?? 0)?.invenzione && (
          <label>
            <span className={`etichetta ${daCorreggere === 'tentativi' ? 'da-correggere' : ''}`}>
              {t('Tentativi d’invenzione')} {daCorreggere === 'tentativi' && <em>{t('da correggere')}</em>}
            </span>
            <input
              id="calcolatore-tentativi"
              inputMode="numeric"
              placeholder={t('quelli attesi')}
              value={tentativiTesto}
              aria-invalid={daCorreggere === 'tentativi' || undefined}
              onChange={(e) => {
                setTentativiTesto(e.target.value)
                setDaCorreggere(null)
              }}
            />
          </label>
        )}
        {dati && dati.perProdotto.get(perNome.get(testo.trim().toLowerCase()) ?? 0)?.invenzione && (
          <label>
            <span className="etichetta">{t('Decryptor')}</span>
            <select
              value={String(imp.decryptor)}
              onChange={(e) =>
                cambiaImpostazioni({ decryptor: e.target.value === 'auto' ? 'auto' : Number(e.target.value) })
              }
            >
              <option value="auto">{t('Il più conveniente (automatico)')}</option>
              <option value="0">{t('Nessun decryptor')}</option>
              {dati.decryptor.map((d) => (
                <option key={d.id} value={d.id}>
                  {dati.nomi[d.id]}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <Parametri b={b} />
      <div className="filtri">
        <CampoCassa id="calcolatore-budget" c={cassaCampo} />
        <button className="primario" onClick={() => calcolaOra()} disabled={!dati || !b.tasse || inCorso}>
          {inCorso ? t('Calcolo…') : t('Calcola')}
        </button>
      </div>

      {(errore || b.errore) && (
        <div className="errore" role="alert">
          {errore ?? b.errore}
        </div>
      )}

      {c && dati && (
        <div className="pannello calcolo">
          <DoveCostruisci b={b} indici={indici} />
          <h3 className="con-icona">
            <img src={iconaOggetto(c.ricetta.prodotto, 32)} alt="" width={32} height={32} />
            {t('{n} × {nome}', { n: formattaNumero(c.pezzi), nome: dati.nomi[c.ricetta.prodotto] })}
          </h3>
          <SkillMancanti c={c} nomi={dati.nomi} />
          {c.mio && (
            <p className="piccolo">
              {descriviMio(c.mio)}
              {c.ricetta.tech === 2 && !c.invenzione && ' · ' + t('non serve inventare')}
            </p>
          )}
          <AvvisiCalcolo c={c} nomi={dati.nomi} />
          {senzaBook && (
            <p className="tenue piccolo">{t('Non sono riuscito a leggere i compratori da CCP: per la vendita subito resta la stima.')}</p>
          )}
          <div className="tabella-scorre">
            <table className="tabella">
              <thead>
                <tr>
                  <th scope="col">{t('Materiale')}</th>
                  <th scope="col">{t('Quantità')}</th>
                  <th scope="col">{t('Prezzo')}</th>
                  <th scope="col">{t('Totale')}</th>
                </tr>
              </thead>
              <tbody>
                {c.materiali.map((m) => (
                  <tr key={m.id}>
                    <td>{dati.nomi[m.id]}</td>
                    <td>{formattaNumero(m.quantita)}</td>
                    <td>{m.prezzo > 0 ? formattaIsk(m.prezzo) : t('non in vendita')}</td>
                    <td>{milioni(m.totale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PreventivoLavoro c={c} />
          {prezziCalcolo && <CostoOpportunita c={c} b={b} prezzi={prezziCalcolo} nomi={dati.nomi} />}
          {c.invenzione && c.ricetta.invenzione && (
            <Invenzione c={c} nomi={dati.nomi} />
          )}
          <div className="riepilogo">
            <div className="riquadro">
              <div className="etichetta">{t('Materiali')}</div>
              <div className="valore">{milioni(c.costoMateriali)}</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">{t('Tasse di produzione')}</div>
              <div className="valore">{milioni(c.costoLavoro)}</div>
            </div>
            {c.invenzione && (
              <div className="riquadro">
                <div className="etichetta">{t('Invenzione')}</div>
                <div className="valore">{milioni(c.invenzione.costo)}</div>
              </div>
            )}
            <div className="riquadro">
              <div className="etichetta">{t('Incassi')}</div>
              <div className="valore">{milioni(c.ricavo)}</div>
            </div>
            <div className={`riquadro ${c.profitto < 0 ? 'allarme' : ''}`}>
              <div className="etichetta">{c.profitto < 0 ? t('Perdita') : t('Profitto')}</div>
              <div className="valore">{milioni(c.profitto)}</div>
            </div>
          </div>
          <div className="ordine-riga dati tenue">
            <span>{t('Margine netto {pct}', { pct: percentuale(c.margine) })}</span>
            <span>
              {c.lavori.length > 1 && b.linee > 1
                ? t('Tempo {tempo} su {n} linee ({ore} ore-linea)', {
                    tempo: durata(c.durata),
                    n: formattaNumero(Math.min(b.linee, c.lavori.length)),
                    ore: formattaNumero(Math.round(c.secondi / 3600)),
                  })
                : t('Tempo {tempo}', { tempo: durata(c.durata) })}
            </span>
            <span>{t('{isk} per ora di linea', { isk: milioni(c.profittoOra) })}</span>
            <span>
              {t('Vendi a {prezzo}', {
                prezzo: c.prezzoVendita > 0 ? formattaIsk(c.prezzoVendita) : t('nessun prezzo'),
              })}
            </span>
          </div>
          <div className="azioni">
            <button
              className="primario"
              onClick={() =>
                copia(
                  listaMultibuy(c, dati.nomi),
                  t('Lista copiata: nel mercato del gioco apri «Multibuy» e incollala con Ctrl+V'),
                )
              }
            >
              {t('Copia la lista per Multibuy')}
            </button>
            {c.prezzoVendita > 0 && (
              <button
                onClick={() =>
                  copia(testoPerIlGioco(c.prezzoVendita), t('Prezzo di vendita copiato: incollalo nel gioco con Ctrl+V'))
                }
              >
                {t('Copia prezzo vendita')}
              </button>
            )}
            <BottoneMappa typeId={c.ricetta.prodotto} />
            <BottoneGioco typeId={c.ricetta.prodotto} />
          </div>
          {messaggio && (
            <div className="messaggio" role="status">
              {messaggio}
            </div>
          )}
          {contesto && contesto.ricetta === c.ricetta && cassaValida && (
            <LottoConsigliato b={b} x={contesto} nomi={dati.nomi} cassa={cassa} onUsa={(n) => calcolaOra(n)} />
          )}
          <p className="tenue piccolo">
            {tx('Materiali comprati subito ai prezzi di {hub}. Dati dei blueprint di CCP, versione {versione}.', {
              hub: b.hub.nome,
              versione: dati.versione.slice(0, 8),
            })}
          </p>
        </div>
      )}
    </>
  )
}
