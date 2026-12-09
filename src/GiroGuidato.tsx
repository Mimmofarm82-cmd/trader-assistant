import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MENU, testoDentro } from './lib/menu'
import { aperturaVoce, casaDi, modalitaDa, posizioneDa, versoPosizione, voceDelMenu, vociDi, type Posizione, type Voce } from './lib/navigazione'
import { cambiaImpostazioni, leggiImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'

const CHIAVE = 'ta.giro' // «fatto» quando il giro è finito o saltato
const EVENTO = 'ta-giro'

/** Fa ripartire il giro (pulsante nella pagina Inizio) */
export const avviaGiro = () => window.dispatchEvent(new Event(EVENTO))

interface Tappa {
  bersaglio?: string // valore di data-giro dell'elemento da indicare
  dove?: Posizione // pagina da aprire mentre lo spiego
  titolo: () => string
  testo: () => string[]
}

function tappe(): Tappa[] {
  // Il giro segue i menù della modalità scelta (trading o industria)
  const imp = leggiImpostazioni() as unknown as Record<string, unknown>
  const m = modalitaDa(imp)
  const casa = casaDi(m)
  const voce = (v: Voce, dove: Posizione): Tappa => ({
    bersaglio: v.id,
    dove,
    titolo: () => `${MENU[v.id].icona} ${MENU[v.id].etichetta()}`,
    testo: () => [MENU[v.id].descrizione(), testoDentro(v)].filter(Boolean),
  })
  return [
    {
      titolo: () => t('Benvenuto in Trader Assistant!'),
      testo: () => [
        t('Ti mostro in un minuto come è organizzato il programma: un menù per ogni attività, con le schede dentro.'),
        t('Puoi saltare il giro quando vuoi e rifarlo dalla pagina Inizio.'),
      ],
    },
    ...vociDi(m)
      .filter((v) => v.id !== casa.gruppo)
      .map((v) => voce(v, aperturaVoce(v, imp))),
    ...(['personaggio', 'impostazioni'] as const).map((g) => voce(voceDelMenu(g), posizioneDa({ ...imp, gruppo: g }))),
    {
      bersaglio: 'aiuto',
      titolo: () => t('Il pulsante «?»'),
      testo: () => [t('In ogni scheda questo pulsante spiega cosa vedi, come leggere i numeri e cosa fare dopo.')],
    },
    m === 'industria'
      ? {
          bersaglio: 'oggi',
          dove: casa,
          titolo: () => `${MENU.oggi.icona} ${MENU.oggi.etichetta()}`,
          testo: () => [
            t('In «Oggi» trovi il piano che segui con le cose da fare nel gioco, i lavori pronti, cosa blocca la produzione e la cassa. Guide e glossario restano in Inizio.'),
            t('Buona produzione! Comprare, avviare, consegnare e vendere lo fai sempre tu nel gioco: io ti aiuto con i conti.'),
          ],
        }
      : {
          bersaglio: 'inizio',
          dove: casa,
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
  const inCorso = passo !== null
  // Le tappe si preparano a ogni partenza (seguono la modalità dei menù); i testi si leggono al momento
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const elenco = useMemo(tappe, [inCorso])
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
    if (tappa.dove) cambiaImpostazioni(versoPosizione(tappa.dove))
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
