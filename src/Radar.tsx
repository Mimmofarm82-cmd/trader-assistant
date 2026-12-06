// «Radar del mercato»: cambiamenti insoliti per la merce che hai, i tuoi ordini e i preferiti.
// Si controlla quando apri la scheda o premi il pulsante: nessun timer in più.
import { useCallback, useEffect, useState } from 'react'
import { HUB, RADAR } from './config'
import { formattaData, formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { nomiOggetti } from './lib/esporta'
import { useImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'
import type { Segnale, TipoSegnale } from './lib/radar'
import { controllaRadar, type Perche, type RigaRadar } from './lib/radarMercato'

const NOMI: Record<TipoSegnale, () => string> = {
  'prezzo-alto': () => t('Prezzo insolitamente alto'),
  'prezzo-basso': () => t('Prezzo insolitamente basso'),
  'volume-alto': () => t('Scambi insolitamente alti'),
  'liquidita-ridotta': () => t('Liquidità ridotta'),
  'escursione-ampia': () => t('Prezzi del giorno molto distanti'),
  'spread-ampliato': () => t('Spread ampliato'),
  'piu-concorrenti': () => t('Più venditori del solito'),
  'meno-compratori': () => t('Meno compratori del solito'),
}

const PERCHE: Record<Perche, () => string> = {
  merce: () => t('merce che hai'),
  ordine: () => t('tuo ordine aperto'),
  preferito: () => t('preferito'),
}

const numero = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n)
const percento = (n: number) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(n)

function valore(s: Segnale): string {
  if (s.tipo === 'prezzo-alto' || s.tipo === 'prezzo-basso') return formattaIsk(s.valore)
  if (s.tipo === 'escursione-ampia' || s.tipo === 'spread-ampliato') return percento(s.valore)
  return formattaNumero(Math.round(s.valore))
}
const riferimento = (s: Segnale) => valore({ ...s, valore: s.riferimento })

function spiegazione(s: Segnale): string {
  return s.fonte === 'storico'
    ? t('Storico regionale del {giorno}: {v}, contro una mediana di {r} in {n} giorni con scambi ({da} – {a}).', {
        giorno: formattaData(s.quando),
        v: valore(s),
        r: riferimento(s),
        n: s.campioni,
        da: formattaData(s.da),
        a: formattaData(s.a),
      })
    : t('Book della stazione adesso: {v}, contro una mediana di {r} in {n} fotografie precedenti (dal {da}).', {
        v: valore(s),
        r: riferimento(s),
        n: s.campioni,
        da: new Date(s.da).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }),
      })
}

function nonValutabile(e: RigaRadar['storico']): string | null {
  if (e.valutabile) return null
  return e.motivo === 'errore'
    ? t('CCP non ha risposto: niente confronto, non è un movimento di mercato.')
    : e.motivo === 'dati-vecchi'
      ? t('Dati troppo vecchi: non valutabile.')
      : t('Pochi dati: non valutabile.')
}

export default function Radar({ attiva }: { attiva: boolean }) {
  const imp = useImpostazioni()
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  const [righe, setRighe] = useState<RigaRadar[] | null>(null)
  const [nomi, setNomi] = useState<Map<number, string>>(new Map())
  const [avanzamento, setAvanzamento] = useState<[number, number] | null>(null)
  const [ora, setOra] = useState<Date | null>(null)
  const [errore, setErrore] = useState<string | null>(null)

  const controlla = useCallback(async () => {
    setAvanzamento([0, 0])
    setErrore(null)
    try {
      const r = await controllaRadar(hub, (f, tot) => setAvanzamento([f, tot]))
      setRighe(r)
      setOra(new Date())
      if (r.length) setNomi(await nomiOggetti(r.map((x) => x.typeId)))
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setAvanzamento(null)
    }
  }, [hub])

  useEffect(() => {
    if (attiva && righe === null) controlla()
  }, [attiva, righe, controlla])

  const conSegnali = (r: RigaRadar) => (r.storico.valutabile ? r.storico.segnali.length : 0) + (r.book.valutabile ? r.book.segnali.length : 0)
  const ordinate = [...(righe ?? [])].sort((a, b) => conSegnali(b) - conSegnali(a))

  return (
    <section className="radar">
      <div className="ordini-testata">
        <h2>{t('Radar del mercato')}</h2>
        <button onClick={controlla} disabled={avanzamento !== null}>
          {avanzamento ? t('Controllo… {f}/{n}', { f: avanzamento[0], n: avanzamento[1] }) : t('Controlla adesso')}
        </button>
      </div>
      <p className="tenue piccolo">
        {t('Cambiamenti insoliti per la merce che hai, i tuoi ordini aperti e i preferiti a {hub} (al massimo {n} oggetti). Confronto lo storico regionale di CCP con i {g} giorni precedenti e il book della stazione con le fotografie che il programma ha salvato (al massimo una ogni {m} minuti). «Insolito» vuol dire solo diverso dal solito: non è una prova di truffa o manipolazione. Soglie provvisorie.', {
          hub: hub.nome,
          n: RADAR.oggettiMassimi,
          g: RADAR.giorniRiferimento,
          m: RADAR.intervalloFotoMs / 60_000,
        })}
      </p>
      <p className="tenue piccolo">
        {t('Gli errori di prezzo (un venditore molto sotto il mercato) li cerca già il controllo automatico: li trovi in Inizio, in «Cosa fare adesso».')}
      </p>
      {ora && (
        <p className="tenue piccolo">
          {t('Controllato alle {ora}.', { ora: ora.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) })}
        </p>
      )}
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {righe && righe.length === 0 && (
        <p className="tenue">{t('Niente da controllare: non hai merce, ordini aperti o preferiti salvati in questo browser.')}</p>
      )}
      <ul className="elenco">
        {ordinate.map((r) => {
          const segnali = [...(r.storico.valutabile ? r.storico.segnali : []), ...(r.book.valutabile ? r.book.segnali : [])]
          const nv = [nonValutabile(r.storico), nonValutabile(r.book)]
          return (
            <li key={r.typeId} className="ordine radar-riga">
              <img src={iconaOggetto(r.typeId)} alt="" width={40} height={40} />
              <div className="ordine-corpo">
                <strong className="nome">{nomi.get(r.typeId) ?? t('Oggetto {id}', { id: r.typeId })}</strong>
                <div className="tenue piccolo">
                  {PERCHE[r.perche]()}
                  {r.peso > 0 && ` · ${formattaIsk(r.peso)}`}
                </div>
                {segnali.length === 0 && !nv[0] && !nv[1] && <div className="piccolo">✓ {t('Nessun cambiamento insolito')}</div>}
                {segnali.map((s) => (
                  <div key={s.tipo} className="piccolo">
                    <b>⚠ {NOMI[s.tipo]()}</b>
                    {r.nuovi.some((x) => x.tipo === s.tipo) && <span className="etichetta-nuovo"> {t('nuovo')}</span>}{' '}
                    <span className="tenue">
                      {spiegazione(s)} {t('Scarto: {z} volte la dispersione abituale.', { z: numero(Math.abs(s.scarto)) })}
                    </span>
                  </div>
                ))}
                {nv[0] && (
                  <div className="tenue piccolo">
                    {t('Storico:')} {nv[0]}
                  </div>
                )}
                {nv[1] && (
                  <div className="tenue piccolo">
                    {t('Book della stazione:')} {nv[1]}
                  </div>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
