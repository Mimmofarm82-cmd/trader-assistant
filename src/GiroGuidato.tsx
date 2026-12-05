import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { GRUPPI } from './Inizio'
import { cambiaImpostazioni, type Gruppo } from './lib/impostazioni'
import { t } from './lib/lingua'

const CHIAVE = 'ta.giro' // «fatto» quando il giro è finito o saltato
const EVENTO = 'ta-giro'

/** Fa ripartire il giro (pulsante nella pagina Inizio) */
export const avviaGiro = () => window.dispatchEvent(new Event(EVENTO))

interface Tappa {
  bersaglio?: string // valore di data-giro dell'elemento da indicare
  gruppo?: Gruppo // menù da aprire mentre lo spiego
  titolo: () => string
  testo: () => string[]
}

const DENTRO: Partial<Record<Gruppo, () => string>> = {
  commercio: () => t('Dentro: Occasioni in stazione, Tra due hub, Preferiti e Calcolatore prezzi.'),
  ordini: () => t('Dentro: Ordini e Contratti. Il numero rosso sul menù dice quanti ordini sono da sistemare.'),
  industria: () => t('Dentro: Cosa costruire, Calcolatore produzione e Lavori in corso.'),
  mining: () => t('Dentro: Cosa minare, Il mio mining e Cosa farne.'),
  risultati: () => t('Dentro: Profitti, Statistiche e Traguardi.'),
  personaggio: () => t('Dentro: Profilo e skill, Piano skill e Magazzino.'),
}

function tappe(): Tappa[] {
  return [
    {
      titolo: () => t('Benvenuto in Trader Assistant!'),
      testo: () => [
        t('Ti mostro in un minuto come è organizzato il programma: un menù per ogni attività, con le schede dentro.'),
        t('Puoi saltare il giro quando vuoi e rifarlo dalla pagina Inizio.'),
      ],
    },
    ...GRUPPI.filter((g) => g.id !== 'inizio').map(
      (g): Tappa => ({
        bersaglio: g.id,
        gruppo: g.id,
        titolo: () => `${g.icona} ${t(g.etichetta)}`,
        testo: () => [g.descrizione(), DENTRO[g.id]?.() ?? ''].filter(Boolean),
      }),
    ),
    {
      bersaglio: 'aiuto',
      titolo: () => t('Il pulsante «?»'),
      testo: () => [t('In ogni scheda questo pulsante spiega cosa vedi, come leggere i numeri e cosa fare dopo.')],
    },
    {
      bersaglio: 'inizio',
      gruppo: 'inizio',
      titolo: () => `🏠 ${t('Inizio')}`,
      testo: () => [
        t('In cima trovi «Cosa fare adesso»: il programma controlla tutto da solo e qui ti prepara prezzi e quantità. Sotto ci sono le guide passo passo e il glossario.'),
        t('Buon trading! Comprare e vendere lo fai sempre tu nel gioco: io ti aiuto con i conti.'),
      ],
    },
  ]
}

// L'elemento indicato, solo se è visibile
function trova(bersaglio?: string): HTMLElement | null {
  if (!bersaglio) return null
  const tutti = document.querySelectorAll<HTMLElement>(`[data-giro="${bersaglio}"]`)
  return [...tutti].find((el) => el.getClientRects().length > 0) ?? null
}

interface Riquadro {
  top: number
  left: number
  width: number
  height: number
}

export default function GiroGuidato() {
  const [passo, setPasso] = useState<number | null>(() => {
    try {
      return localStorage.getItem(CHIAVE) ? null : 0
    } catch {
      return null
    }
  })
  const [buco, setBuco] = useState<Riquadro | null>(null)
  const avanti = useRef<HTMLButtonElement>(null)
  const elenco = useMemo(tappe, []) // i testi si leggono al momento: valgono anche se cambi lingua
  const tappa = passo === null ? null : elenco[passo]

  const chiudi = useCallback(() => {
    setPasso(null)
    try {
      localStorage.setItem(CHIAVE, 'fatto')
    } catch {
      /* memoria non disponibile */
    }
  }, [])

  useEffect(() => {
    const riparti = () => setPasso(0)
    window.addEventListener(EVENTO, riparti)
    return () => window.removeEventListener(EVENTO, riparti)
  }, [])

  // Apre il menù della tappa e porta in vista l'elemento indicato
  useEffect(() => {
    if (!tappa) return
    if (tappa.gruppo) cambiaImpostazioni({ gruppo: tappa.gruppo })
    const id = requestAnimationFrame(() => {
      const el = trova(tappa.bersaglio)
      el?.scrollIntoView({ block: 'center', inline: 'center' })
      avanti.current?.focus()
    })
    return () => cancelAnimationFrame(id)
  }, [tappa])

  // Il riquadro illuminato segue l'elemento anche se la pagina scorre
  useLayoutEffect(() => {
    if (!tappa) return
    const misura = () => {
      const el = trova(tappa.bersaglio)
      const r = el?.getBoundingClientRect()
      setBuco(r && r.width > 0 ? { top: r.top - 6, left: r.left - 6, width: r.width + 12, height: r.height + 12 } : null)
    }
    misura()
    const id = window.setInterval(misura, 250) // per le animazioni di scorrimento
    window.addEventListener('resize', misura)
    window.addEventListener('scroll', misura, true)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('resize', misura)
      window.removeEventListener('scroll', misura, true)
    }
  }, [tappa])

  useEffect(() => {
    if (passo === null) return
    const tasto = (e: KeyboardEvent) => {
      if (e.key === 'Escape') chiudi()
    }
    window.addEventListener('keydown', tasto)
    return () => window.removeEventListener('keydown', tasto)
  }, [passo, chiudi])

  if (passo === null || !tappa) return null
  const ultimo = passo === elenco.length - 1

  // Il fumetto sta sotto l'elemento, o sopra se sotto non c'è posto
  const larghezza = Math.min(360, window.innerWidth - 24)
  const stile: React.CSSProperties = { width: larghezza }
  if (buco) {
    stile.left = Math.max(12, Math.min(buco.left, window.innerWidth - larghezza - 12))
    if (buco.top + buco.height + 230 < window.innerHeight) stile.top = buco.top + buco.height + 10
    else stile.bottom = window.innerHeight - buco.top + 10
  } else {
    stile.left = (window.innerWidth - larghezza) / 2
    stile.top = Math.max(24, window.innerHeight / 2 - 140)
  }

  return (
    <div className="giro">
      <div className="giro-fondo" onClick={(e) => e.stopPropagation()} />
      <div
        className="giro-buco"
        style={buco ?? { top: '50%', left: '50%', width: 0, height: 0 }}
        aria-hidden="true"
      />
      <div className="giro-fumetto pannello" style={stile} role="dialog" aria-modal="true" aria-labelledby="giro-titolo">
        <p className="piccolo tenue">{t('Passo {n} di {tot}', { n: passo + 1, tot: elenco.length })}</p>
        <h3 id="giro-titolo">{tappa.titolo()}</h3>
        {tappa.testo().map((r) => (
          <p key={r} className="piccolo">
            {r}
          </p>
        ))}
        <div className="azioni">
          {passo > 0 && <button onClick={() => setPasso(passo - 1)}>{t('Indietro')}</button>}
          <button ref={avanti} className="primario" onClick={() => (ultimo ? chiudi() : setPasso(passo + 1))}>
            {ultimo ? t('Fine') : t('Avanti')}
          </button>
          {!ultimo && (
            <button className="nascondi" onClick={chiudi}>
              {t('Salta il giro')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
