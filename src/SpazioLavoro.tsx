// «Il mio spazio di lavoro» (Inizio): i pannelli che scegli tu, nell'ordine e nella larghezza che vuoi.
// I pannelli leggono i dati già condivisi dalle altre schede (ordini, occasioni, lavori, mining,
// portafoglio): non fanno controlli in più. Ogni pannello porta alla sua pagina completa.
import { useEffect, useState } from 'react'
import { caricaSkill } from './lib/skill'
import { HUB, RICERCA } from './config'
import RiepilogoOrdini from './RiepilogoOrdini'
import { useUltimeOccasioni } from './lib/daFare'
import { formattaIsk, formattaNumero } from './lib/esi'
import { nomiOggetti } from './lib/esporta'
import { cambiaImpostazioni, useImpostazioni, type Impostazioni } from './lib/impostazioni'
import { useUltimiLavori } from './lib/lavori'
import { locale, t } from './lib/lingua'
import { caricaMining, pubblicaMining, useUltimoMining } from './lib/mining'
import { usePreferiti } from './lib/preferiti'
import { useInLinea } from './lib/rete'
import { segnalaScrittura } from './lib/spazio'
import {
  aggiungi,
  ARCHIVIO_VUOTO,
  archivioSpazioValido,
  cambiaLarghezza,
  conDisposizione,
  disposizioneDi,
  iniziale,
  mancanti,
  PRESET,
  sposta,
  togli,
  type ArchivioSpazio,
  type Dispositivo,
  type IdPannello,
  type Preset,
} from './lib/spazioLavoro'

const CHIAVE = 'ta.spazio-lavoro'

function leggi(): ArchivioSpazio {
  try {
    return archivioSpazioValido(JSON.parse(localStorage.getItem(CHIAVE) ?? 'null')) ?? ARCHIVIO_VUOTO
  } catch {
    return ARCHIVIO_VUOTO
  }
}
let archivio = leggi()
const ascoltatori = new Set<() => void>()
function salva(a: ArchivioSpazio) {
  archivio = a
  try {
    localStorage.setItem(CHIAVE, JSON.stringify(a))
  } catch (e) {
    segnalaScrittura(CHIAVE, e)
  }
  ascoltatori.forEach((f) => f())
}
function useArchivio(): ArchivioSpazio {
  const [a, setA] = useState(archivio)
  useEffect(() => {
    const f = () => setA(archivio)
    ascoltatori.add(f)
    return () => {
      ascoltatori.delete(f)
    }
  }, [])
  return a
}

const TELEFONO = '(max-width: 699px)'
function useDispositivo(): Dispositivo {
  const [d, setD] = useState<Dispositivo>(() => (window.matchMedia?.(TELEFONO).matches ? 'telefono' : 'computer'))
  useEffect(() => {
    const m = window.matchMedia?.(TELEFONO)
    if (!m) return
    const f = () => setD(m.matches ? 'telefono' : 'computer')
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return d
}

const NOME: Record<IdPannello, () => string> = {
  capitale: () => t('Capitale'),
  ordini: () => t('Ordini'),
  occasioni: () => t('Occasioni'),
  preferiti: () => t('Preferiti'),
  mining: () => t('Mining'),
  lavori: () => t('Lavori di industria'),
}
const ICONA: Record<IdPannello, string> = {
  capitale: '💰',
  ordini: '📋',
  occasioni: '💡',
  preferiti: '⭐',
  mining: '⛏️',
  lavori: '⏳',
}
const PAGINA: Record<IdPannello, Partial<Impostazioni>> = {
  capitale: { gruppo: 'risultati', schedaRisultati: 'lotti' },
  ordini: { gruppo: 'ordini', schedaOrdini: 'ordini' },
  occasioni: { gruppo: 'commercio', schedaCommercio: 'stazione' },
  preferiti: { gruppo: 'commercio', schedaCommercio: 'preferiti' },
  mining: { gruppo: 'mining', schedaMining: 'mining' },
  lavori: { gruppo: 'industria', schedaIndustria: 'lavori' },
}
const NOME_PRESET: Record<Preset, () => string> = {
  trading: () => t('Trading'),
  mining: () => t('Mining'),
  industria: () => t('Industria'),
}

const ora = (d: Date | number) => new Date(d).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })

interface Props {
  characterId: number
  saldo: number | null
  aggiornato: Date | null
}

export default function SpazioLavoro({ characterId, saldo, aggiornato }: Props) {
  const a = useArchivio()
  const dispositivo = useDispositivo()
  const d = disposizioneDi(a, characterId, dispositivo)
  const [modifica, setModifica] = useState(false)
  const [annuncio, setAnnuncio] = useState('')
  const cambia = (nuova: typeof d, testo: string) => {
    salva(conDisposizione(archivio, characterId, dispositivo, nuova))
    setAnnuncio(testo)
  }
  const restano = mancanti(d)

  return (
    <section className="spazio-lavoro" aria-labelledby="spazio-lavoro-titolo">
      <div className="ordini-testata">
        <h2 id="spazio-lavoro-titolo">{t('Il mio spazio di lavoro')}</h2>
        <button aria-pressed={modifica} onClick={() => setModifica(!modifica)}>
          {modifica ? t('Fatto') : t('Personalizza')}
        </button>
      </div>
      <p className="tenue piccolo">
        {dispositivo === 'telefono'
          ? t('Disposizione per il telefono di questo personaggio (quella del computer è separata).')
          : t('Disposizione per il computer di questo personaggio (quella del telefono è separata).')}
      </p>

      {modifica && (
        <div className="pannello blocco spazio-modifica">
          <p className="piccolo">{t('Parti da una disposizione pronta:')}</p>
          <div className="azioni">
            {PRESET.map((p) => (
              <button
                key={p}
                className={d.preset === p ? 'attiva' : ''}
                aria-pressed={d.preset === p}
                onClick={() => cambia(iniziale(p, dispositivo), t('Disposizione {nome} applicata.', { nome: NOME_PRESET[p]() }))}
              >
                {NOME_PRESET[p]()}
              </button>
            ))}
            <button onClick={() => cambia(iniziale(d.preset, dispositivo), t('Disposizione iniziale ripristinata.'))}>
              {t('Torna alla disposizione iniziale')}
            </button>
          </div>
          {restano.length > 0 && (
            <div className="azioni">
              <span className="piccolo">{t('Aggiungi:')}</span>
              {restano.map((id) => (
                <button key={id} onClick={() => cambia(aggiungi(d, id), t('{nome} aggiunto in fondo.', { nome: NOME[id]() }))}>
                  + {NOME[id]()}
                </button>
              ))}
            </div>
          )}
          <p className="tenue piccolo">{t('Cambia solo l’aspetto di questa pagina: i tuoi dati non vengono toccati. La disposizione è nel backup.')}</p>
        </div>
      )}
      <p className="solo-lettori" aria-live="polite">
        {annuncio}
      </p>

      {d.pannelli.length === 0 && <p className="tenue">{t('Nessun pannello: premi «Personalizza» per aggiungerne.')}</p>}
      <div className="spazio-griglia">
        {d.pannelli.map((p, i) => (
          <article key={p.id} className={`pannello spazio-pannello ${p.larghezza === 'larga' ? 'largo' : ''}`} aria-labelledby={`sp-${p.id}`}>
            <div className="spazio-testata">
              <h3 id={`sp-${p.id}`}>
                <span aria-hidden="true">{ICONA[p.id]}</span> {NOME[p.id]()}
              </h3>
              <button className="collegamento" onClick={() => cambiaImpostazioni(PAGINA[p.id])}>
                {t('Pagina completa')}
              </button>
            </div>
            {modifica && (
              <div className="azioni spazio-comandi">
                <button
                  disabled={i === 0}
                  aria-label={t('Sposta su: {nome}', { nome: NOME[p.id]() })}
                  onClick={() => cambia(sposta(d, p.id, -1), t('{nome} spostato in posizione {n}.', { nome: NOME[p.id](), n: i }))}
                >
                  ↑
                </button>
                <button
                  disabled={i === d.pannelli.length - 1}
                  aria-label={t('Sposta giù: {nome}', { nome: NOME[p.id]() })}
                  onClick={() => cambia(sposta(d, p.id, 1), t('{nome} spostato in posizione {n}.', { nome: NOME[p.id](), n: i + 2 }))}
                >
                  ↓
                </button>
                {dispositivo === 'computer' && (
                  <button onClick={() => cambia(cambiaLarghezza(d, p.id), t('Larghezza di {nome} cambiata.', { nome: NOME[p.id]() }))}>
                    {p.larghezza === 'larga' ? t('Più stretto') : t('Più largo')}
                  </button>
                )}
                <button onClick={() => cambia(togli(d, p.id), t('{nome} tolto.', { nome: NOME[p.id]() }))}>{t('Togli')}</button>
              </div>
            )}
            <Contenuto id={p.id} characterId={characterId} saldo={saldo} aggiornato={aggiornato} />
          </article>
        ))}
      </div>
    </section>
  )
}

function Contenuto({ id, characterId, saldo, aggiornato }: { id: IdPannello } & Props) {
  switch (id) {
    case 'capitale':
      return (
        <>
          <div className="isk">{saldo === null ? '…' : formattaIsk(saldo)}</div>
          <p className="tenue piccolo">
            {aggiornato
              ? t('Portafoglio del personaggio, letto alle {ora}. Merce e lotti nella pagina completa.', { ora: ora(aggiornato) })
              : t('Portafoglio del personaggio: lettura in corso.')}
          </p>
        </>
      )
    case 'ordini':
      return <RiepilogoOrdini incorporato />
    case 'occasioni':
      return <Occasioni />
    case 'preferiti':
      return <Preferiti />
    case 'mining':
      return <Mining characterId={characterId} />
    case 'lavori':
      return <Lavori />
  }
}

function Occasioni() {
  const ultime = useUltimeOccasioni()
  const { inLinea } = useInLinea()
  const [aperto] = useState(() => Date.now()) // quando hai aperto Inizio
  if (!ultime) return <p className="tenue piccolo">{t('Nessuna ricerca in questa visita: aprila dalla pagina completa.')}</p>
  const vecchie = !inLinea || aperto - ultime.quando > RICERCA.aggiornaOgniMinuti * 2 * 60_000
  const prime = [...ultime.elenco].sort((a, b) => b.p.atteso - a.p.atteso).slice(0, 3)
  return (
    <>
      {prime.length === 0 && <p className="tenue piccolo">{t('L’ultima ricerca non ha trovato occasioni.')}</p>}
      <ul className="mappa-elenco piccolo">
        {prime.map(({ o, p }) => (
          <li key={o.typeId}>
            <b>{o.nome}</b> · {t('{isk} al giorno (atteso)', { isk: formattaIsk(p.atteso) })}
          </li>
        ))}
      </ul>
      <p className={`piccolo ${vecchie ? 'negativo' : 'tenue'}`}>
        {vecchie
          ? t('⚠ Quotazioni delle {ora}: vecchie, non sono occasioni nuove. Ricontrolla prima di comprare.', { ora: ora(ultime.quando) })
          : t('Dall’ultima ricerca, alle {ora}.', { ora: ora(ultime.quando) })}
      </p>
    </>
  )
}

function Preferiti() {
  const { ids } = usePreferiti()
  const [nomi, setNomi] = useState<Map<number, string>>(new Map())
  useEffect(() => {
    let vivo = true
    if (ids.length) nomiOggetti(ids.slice(0, 8)).then((n) => vivo && setNomi(n)).catch(() => {})
    return () => {
      vivo = false
    }
  }, [ids])
  if (!ids.length) return <p className="tenue piccolo">{t('Nessun preferito salvato in questo browser.')}</p>
  return (
    <>
      <ul className="mappa-elenco piccolo">
        {ids.slice(0, 8).map((id) => (
          <li key={id}>{nomi.get(id) ?? t('Oggetto {id}', { id })}</li>
        ))}
      </ul>
      <p className="tenue piccolo">
        {ids.length > 8 ? t('{n} preferiti in tutto: prezzi e margini nella pagina completa.', { n: ids.length }) : t('Prezzi e margini nella pagina completa.')}
      </p>
    </>
  )
}

function Mining({ characterId }: { characterId: number }) {
  const ultimo = useUltimoMining()
  const imp = useImpostazioni()
  const [inCorso, setInCorso] = useState(false)
  const [errore, setErrore] = useState<string | null>(null)
  const leggiOra = async () => {
    setInCorso(true)
    setErrore(null)
    try {
      const skill = await caricaSkill(characterId).catch(() => null)
      pubblicaMining(
        await caricaMining(characterId, HUB[imp.hubIndice] ?? HUB[0], skill, 'subito', imp.resaBaseRaffinazione, imp.tassaRaffinazione),
      )
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setInCorso(false)
    }
  }
  if (!ultimo)
    return (
      <>
        <p className="tenue piccolo">{t('Il mining non è ancora stato letto in questa visita.')}</p>
        <button onClick={leggiOra} disabled={inCorso}>
          {inCorso ? t('Leggo…') : t('Leggi il mining')}
        </button>
        {errore && (
          <div className="errore" role="alert">
            {errore}
          </div>
        )}
      </>
    )
  if (!ultimo.dati) return <p className="tenue piccolo">{t('Serve il permesso di leggere il mining: rifai il login.')}</p>
  return (
    <>
      <p>
        {t('{m3} m³ negli ultimi 30 giorni', { m3: formattaNumero(Math.round(ultimo.dati.m3)) })}
        <br />
        <span className="piccolo">{t('Valore con la strada migliore: {isk}', { isk: formattaIsk(ultimo.dati.migliore) })}</span>
      </p>
      <p className="tenue piccolo">{t('Letto alle {ora}; prezzi di vendita immediata.', { ora: ora(ultimo.ora) })}</p>
    </>
  )
}

function Lavori() {
  const ultimi = useUltimiLavori()
  if (!ultimi) return <p className="tenue piccolo">{t('Lettura dei lavori in corso…')}</p>
  if (!ultimi.dati) return <p className="tenue piccolo">{t('Serve il permesso di leggere i lavori di industria: rifai il login.')}</p>
  const lavori = ultimi.dati.lavori
  const letti = ultimi.ora.getTime() // i conti sono al momento della lettura
  const prossimo = [...lavori].filter((l) => !l.inPausa && l.fine > letti).sort((a, b) => a.fine - b.fine)[0]
  const pronti = lavori.filter((l) => l.fine <= letti).length
  return (
    <>
      <p>
        {lavori.length === 0 ? t('Nessun lavoro in corso.') : t('{n} lavori; pronti da ritirare: {p}.', { n: lavori.length, p: pronti })}
        {prossimo && (
          <>
            <br />
            <span className="piccolo">
              {t('Il prossimo finisce alle {ora}: {nome}.', {
                ora: new Date(prossimo.fine).toLocaleString(locale, { weekday: 'short', hour: '2-digit', minute: '2-digit' }),
                nome: prossimo.nome,
              })}
            </span>
          </>
        )}
      </p>
      <p className="tenue piccolo">{t('Letti alle {ora}.', { ora: ora(ultimi.ora) })}</p>
    </>
  )
}
