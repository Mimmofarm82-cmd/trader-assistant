// Pagina «Oggi» (modalità Industria): il piano che segui, le cose da fare nel gioco, i lavori pronti,
// cosa blocca la produzione e la cassa. Solo lettura: comprare, avviare, consegnare e vendere li fa
// il giocatore nel gioco.
import { useEffect, useState } from 'react'
import CosaFareAdesso from './CosaFareAdesso'
import { PERMESSO_BLUEPRINT } from './lib/blueprint'
import { formattaBreve, formattaNumero } from './lib/esi'
import { haPermesso } from './lib/eveAuth'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { PERMESSO_LAVORI, useUltimiLavori } from './lib/lavori'
import { locale, t } from './lib/lingua'
import { PERMESSO_ASSET } from './lib/magazzino'
import { percorso, versoPosizione, type Posizione } from './lib/navigazione'
import { cassaDelPiano, fineDelPiano, passiDelPiano, type PassoPiano } from './lib/oggi'
import { riconcilia, type LottoRiconciliato, type PianoSalvato } from './lib/piano'
import { ascoltaPiano, copieLibere, lavoriDelGioco, leggiPiano } from './lib/pianoSeguito'

const quando = (ms: number) =>
  new Date(ms).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const milioni = (n: number) => formattaBreve(n) + ' ISK'

const PIANO: Posizione = { gruppo: 'industria', pagina: 'piano' }
const vai = (p: Posizione) => cambiaImpostazioni(versoPosizione(p))

/** Che cosa fare, in parole: «Avvia la produzione (10 run)», «Consegna le copie pronte»… */
function azione(x: PassoPiano): string {
  const n = formattaNumero(x.run)
  if (x.tipo === 'vendi') return t('Consegnato: mettilo in vendita ({n} run)', { n })
  if (x.tipo === 'verifica')
    return t('Invenzione consegnata, ma consegnata non vuol dire riuscita: controlla nel gioco quante copie T2 sono uscite prima di produrre ({n} run da coprire)', { n })
  if (x.tipo === 'scarsa') {
    const e = x.invenzione
    const uscite =
      e?.usciti !== null && e?.usciti !== undefined && e.necessari !== null
        ? t('Sono uscite {usciti} copie T2 su {necessari}', { usciti: formattaNumero(e.usciti), necessari: formattaNumero(e.necessari) })
        : t('Le copie T2 che hai coprono meno run del previsto')
    return x.run > 0
      ? t('{uscite}: puoi produrre {n} run, non tutti quelli del piano; per gli altri rifai i tentativi o prepara un nuovo piano', { uscite, n })
      : t('{uscite}: non puoi produrre; rifai i tentativi o prepara un nuovo piano', { uscite })
  }
  if (x.tipo === 'consegna')
    return x.fase === 'copia'
      ? t('Consegna nel gioco le copie pronte')
      : x.fase === 'invenzione'
        ? t('Consegna nel gioco l’invenzione pronta')
        : t('Consegna nel gioco la produzione pronta')
  if (x.tipo === 'aspetta')
    return x.fase === 'copia' ? t('Copia in corso') : x.fase === 'invenzione' ? t('Invenzione in corso') : t('Produzione in corso')
  if (x.fase === 'copia') return t('Avvia la copia del blueprint T1 ({n} run)', { n })
  if (x.fase === 'invenzione') return x.run === 1 ? t('Avvia l’invenzione (1 tentativo)') : t('Avvia l’invenzione ({n} tentativi)', { n })
  return t('Avvia la produzione ({n} run)', { n })
}

function momento(x: PassoPiano): string {
  if (x.tipo === 'prossimo') return t('Dal {quando}', { quando: quando(x.inizio) })
  if (x.tipo === 'aspetta') return t('Fine prevista: {quando}', { quando: quando(x.fine) })
  if (x.ritardo) return t('In ritardo: doveva finire il {quando}', { quando: quando(x.fine) })
  return t('Adesso')
}

function Riquadro({ etichetta, valore, allarme }: { etichetta: string; valore: string; allarme?: boolean }) {
  return (
    <div className={`riquadro ${allarme ? 'allarme' : ''}`}>
      <div className="etichetta">{etichetta}</div>
      <div className="valore">{valore}</div>
    </div>
  )
}

export default function Oggi({ characterId, saldo }: { characterId: number; saldo: number | null }) {
  const imp = useImpostazioni()
  const fondo = imp.fondiPersonali[String(characterId)] ?? 0
  const [piano, setPiano] = useState<PianoSalvato | null>(() => leggiPiano(characterId))
  useEffect(() => ascoltaPiano(() => setPiano(leggiPiano(characterId))), [characterId])
  // undefined: in lettura; null: manca il permesso dei lavori
  const [stato, setStato] = useState<{ r: LottoRiconciliato[]; ora: number } | null | undefined>(undefined)
  const [errore, setErrore] = useState<string | null>(null)
  const [giro, setGiro] = useState(0)
  useEffect(() => {
    if (!piano) return
    let vivo = true
    Promise.all([lavoriDelGioco(characterId), copieLibere(characterId).catch(() => null)])
      .then(([l, copie]) => {
        if (!vivo) return
        setErrore(null)
        const ora = Date.now()
        setStato(l === null ? null : { r: riconcilia(piano, l, ora, copie), ora })
      })
      .catch((e: Error) => vivo && setErrore(e.message))
    return () => {
      vivo = false
    }
  }, [piano, characterId, giro])

  const ultimi = useUltimiLavori()
  const lavori = ultimi?.dati ?? null
  const adesso = ultimi?.ora.getTime() ?? 0
  const pronti = lavori ? lavori.lavori.filter((l) => !l.inPausa && l.fine <= adesso).length : 0
  const inCorso = lavori ? lavori.lavori.length - pronti : 0
  const linee = lavori?.linee.produzione

  const passi = piano && stato ? passiDelPiano(piano, stato.r, stato.ora) : []
  const cassa = piano && stato ? cassaDelPiano(piano, stato.r) : null
  const libera = saldo === null ? null : saldo - fondo - (cassa?.daAvviare ?? 0)
  const nome = (id: number) => piano?.nomi?.[String(id)] ?? t('Oggetto {id}', { id })
  const finito = piano !== null && (stato?.ora ?? 0) > fineDelPiano(piano)
  const ritardi = passi.filter((x) => x.ritardo).length

  // Che cosa blocca la produzione, per quello che il programma può vedere
  const blocchi: string[] = []
  if (!haPermesso(PERMESSO_LAVORI)) blocchi.push(t('Per vedere i lavori esci e rifai il login una volta: il programma chiede un permesso nuovo, solo per leggerli.'))
  if (!haPermesso(PERMESSO_BLUEPRINT)) blocchi.push(t('Senza il permesso dei blueprint il piano non sa quali hai: esci e rifai il login una volta.'))
  if (!haPermesso(PERMESSO_ASSET)) blocchi.push(t('Per vedere il magazzino esci e rifai il login una volta: il programma chiede un permesso nuovo, solo per leggerlo.'))
  if (finito && piano) blocchi.push(t('Il piano è finito il {quando}: preparane uno nuovo con i dati di oggi.', { quando: quando(fineDelPiano(piano)) }))
  if (ritardi > 0)
    blocchi.push(
      ritardi === 1
        ? t('Un passo del piano è in ritardo: il calendario non vale più, preparane uno nuovo.')
        : t('{n} passi del piano sono in ritardo: il calendario non vale più, preparane uno nuovo.', { n: ritardi }),
    )
  if (cassa && libera !== null && libera < 0)
    blocchi.push(t('Il saldo meno il fondo per la nave non basta per i lotti ancora da avviare: mancano {isk}.', { isk: milioni(-libera) }))

  return (
    <section className="oggi">
      <div className="pannello blocco">
        <h2>{t('Cassa')}</h2>
        <div className="riepilogo">
          <Riquadro etichetta={t('Saldo')} valore={saldo === null ? '…' : milioni(saldo)} />
          <Riquadro etichetta={t('Fondo per la nave')} valore={milioni(fondo)} />
          {cassa && <Riquadro etichetta={t('Da spendere per i lotti da avviare')} valore={milioni(cassa.daAvviare)} />}
          {libera !== null && <Riquadro etichetta={t('Libera')} valore={milioni(libera)} allarme={libera < 0} />}
        </div>
        <p className="tenue piccolo">
          {cassa && cassa.avviati > 0
            ? t('Stima. I lotti già avviati hanno speso almeno in parte la loro cassa ({cassa}): non la conto di nuovo. Gli ISK fermi negli ordini di acquisto non sono nel saldo.', {
                cassa: milioni(cassa.avviati),
              })
            : t('Stima. Gli ISK fermi negli ordini di acquisto non sono nel saldo. Il fondo per la nave si cambia in «Capitale disponibile».')}
        </p>
      </div>

      <div className="pannello blocco">
        <h2>{t('Il piano che segui')}</h2>
        {!piano ? (
          <>
            <p>{t('Non segui nessun piano. Preparane uno: il programma mette in fila i lotti sulle tue risorse e qui ti dice cosa fare ogni giorno.')}</p>
            <button className="primario" onClick={() => vai(PIANO)}>
              {t('Prepara un piano')}
            </button>
          </>
        ) : (
          <>
            <p className="piccolo">
              {t('Salvato il {quando}: {n} lotti, valido fino al {fine}.', {
                quando: quando(piano.creato),
                n: formattaNumero(piano.lotti.length),
                fine: quando(fineDelPiano(piano)),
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
            {stato && passi.length === 0 && <p className="stato-ok">✔ {t('Tutti i lotti del piano sono finiti e consegnati.')}</p>}
            {passi.length > 0 && (
              <ol className="passi-oggi">
                {passi.map((x) => (
                  <li key={`${x.lotto}-${x.tipo}`}>
                    <strong>{nome(piano.lotti[x.lotto].prodotto)}</strong> — {azione(x)}.{' '}
                    <span className={x.ritardo || x.tipo === 'scarsa' ? 'negativo' : x.tipo === 'avvia' || x.tipo === 'consegna' || x.tipo === 'verifica' ? 'positivo' : 'tenue'}>
                      {momento(x)}.
                    </span>
                  </li>
                ))}
              </ol>
            )}
            <p className="tenue piccolo">
              {t('Confronto il piano con i lavori letti da CCP, avviati dopo il salvataggio. I tempi sono quelli del calendario del piano: quelli veri li dice il gioco.')}
            </p>
            <div className="azioni">
              <button onClick={() => setGiro((g) => g + 1)}>{t('Rileggi i lavori')}</button>
              <button onClick={() => vai(PIANO)}>{t('Apri il piano')}</button>
            </div>
          </>
        )}
      </div>

      <div className="pannello blocco">
        <h2>{t('Lavori nel gioco')}</h2>
        {lavori ? (
          <div className="riepilogo">
            <Riquadro etichetta={t('Pronti da consegnare')} valore={formattaNumero(pronti)} allarme={pronti > 0} />
            <Riquadro etichetta={t('In corso')} valore={formattaNumero(inCorso)} />
            {linee && (
              <Riquadro
                etichetta={t('Linee di produzione occupate')}
                valore={linee.massimo === null ? formattaNumero(linee.usate) : t('{usate} su {massimo}', { usate: formattaNumero(linee.usate), massimo: formattaNumero(linee.massimo) })}
              />
            )}
          </div>
        ) : (
          <p className="tenue">{haPermesso(PERMESSO_LAVORI) ? t('Leggo i lavori da CCP…') : t('Per vedere a che punto sei serve il permesso dei lavori di industria.')}</p>
        )}
        <button onClick={() => vai({ gruppo: 'industria', pagina: 'lavori' })}>{t('Vedi i lavori')}</button>
      </div>

      <div className="pannello blocco">
        <h2>{t('Cosa blocca la produzione')}</h2>
        {blocchi.length === 0 ? (
          <p className="stato-ok">✔ {t('Niente, per quello che posso vedere.')}</p>
        ) : (
          <ul>
            {blocchi.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        )}
      </div>

      <CosaFareAdesso />

      <p className="tenue piccolo">
        {t('Guide passo passo, glossario e spazio di lavoro sono in')} <a href={percorso({ gruppo: 'inizio', pagina: null })}>{t('Inizio')}</a>.
      </p>
    </section>
  )
}
