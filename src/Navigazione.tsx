// Menù del programma: barra a sinistra sul computer, barra in basso sul telefono (con «Altro»),
// pagine di ogni menù e indirizzi (#/trading/radar) tenuti in pari con le impostazioni,
// così Indietro e Avanti del browser funzionano e un indirizzo si può salvare nei preferiti.
import { useEffect, useRef, useState } from 'react'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'
import { MENU, PAGINE_MENU } from './lib/menu'
import {
  IN_BASSO,
  leggiPercorso,
  percorso,
  posizioneDa,
  PRINCIPALI,
  versoPosizione,
  type Gruppo,
  type Posizione,
} from './lib/navigazione'

const vai = (p: Posizione) => cambiaImpostazioni(versoPosizione(p))

/**
 * Tiene l'indirizzo della pagina in pari con il menù aperto.
 * Restituisce un messaggio se l'indirizzo aperto non esiste più (e intanto apre Inizio).
 */
export function useIndirizzo(): [string | null, () => void] {
  const imp = useImpostazioni()
  const pos = posizioneDa(imp as unknown as Record<string, unknown>)
  const qui = percorso(pos)
  const [avviso, setAvviso] = useState<string | null>(null)
  const pronto = useRef<string | null>(null) // l'ultimo indirizzo già sistemato

  // Un indirizzo vecchio (#/mercato) diventa quello nuovo senza lasciare una voce in più
  const apri = (p: Posizione) => {
    if (percorso(p) !== window.location.hash) window.history.replaceState(null, '', percorso(p))
    vai(p)
  }

  const sconosciuto = (hash: string) => {
    setAvviso(
      t('L’indirizzo «{indirizzo}» non corrisponde a nessuna pagina: forse il menù è cambiato. Ti ho portato a Inizio.', {
        indirizzo: decodeURIComponent(hash),
      }),
    )
    window.history.replaceState(null, '', percorso({ gruppo: 'inizio', pagina: null }))
    vai({ gruppo: 'inizio', pagina: null })
  }

  // All'apertura l'indirizzo scritto vince sul menù ricordato; poi ogni cambio di menù
  // diventa una voce nella cronologia del browser
  useEffect(() => {
    const hash = window.location.hash
    const vuoto = !hash || hash === '#' || hash === '#/'
    if (pronto.current === qui) return // React può ripetere l'effetto: niente voci doppie
    const primo = pronto.current === null
    pronto.current = qui
    if (primo) {
      if (vuoto) window.history.replaceState(null, '', qui)
      else {
        const p = leggiPercorso(hash)
        if (p) apri(p)
        else sconosciuto(hash)
      }
      return
    }
    if (hash !== qui) {
      window.history.pushState(null, '', qui)
      setAvviso(null)
    } else if (qui !== percorso({ gruppo: 'inizio', pagina: null })) setAvviso(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qui])

  // Indietro, Avanti o un indirizzo scritto a mano
  useEffect(() => {
    const leggi = () => {
      const hash = window.location.hash
      if (!hash || hash === '#' || hash === '#/') return
      const p = leggiPercorso(hash)
      // Cambiando l'indirizzo il browser manda due eventi (popstate e hashchange): l'avviso di un
      // indirizzo sconosciuto non si toglie qui, ma quando apri un'altra pagina
      if (p) apri(p)
      else sconosciuto(hash)
    }
    window.addEventListener('popstate', leggi)
    window.addEventListener('hashchange', leggi)
    return () => {
      window.removeEventListener('popstate', leggi)
      window.removeEventListener('hashchange', leggi)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Una notifica toccata mentre il programma è già aperto: il service worker dice quale pagina aprire
  useEffect(() => {
    const sw = navigator.serviceWorker
    if (!sw) return
    const messaggio = (e: MessageEvent) => {
      const d = e.data as { tipo?: string; dove?: string } | null
      if (d?.tipo === 'ta-vai' && typeof d.dove === 'string' && /^#\/[a-z/]+$/.test(d.dove)) window.location.hash = d.dove
    }
    sw.addEventListener('message', messaggio)
    sw.startMessages()
    return () => sw.removeEventListener('message', messaggio)
  }, [])

  return [avviso, () => setAvviso(null)]
}

export type Contatori = Partial<Record<Gruppo | `${Gruppo}/${string}`, number>>

function Badge({ n, etichetta }: { n?: number; etichetta: string }) {
  if (!n) return null
  return (
    <span className="badge" aria-label={etichetta}>
      {n}
    </span>
  )
}

const testoBadge = (g: string, n: number) =>
  g === 'inizio'
    ? t('{n} cose da fare adesso', { n })
    : g === 'ordini'
      ? t('{n} da sistemare', { n })
      : t('{n} nuovi', { n })

/** Indirizzo da aprire per un menù: la pagina che avevi aperto l'ultima volta. */
function indirizzoMenu(g: Gruppo, imp: Record<string, unknown>) {
  return percorso(posizioneDa({ ...imp, gruppo: g }))
}

/** Barra a sinistra (solo computer). */
export function MenuLaterale({ contatori }: { contatori: Contatori }) {
  const imp = useImpostazioni() as unknown as Record<string, unknown>
  const { gruppo } = posizioneDa(imp)
  return (
    <nav className="menu-laterale" aria-label={t('Menù principale')}>
      <ul>
        {PRINCIPALI.map((g) => (
          <li key={g}>
            <a href={indirizzoMenu(g, imp)} data-giro={g} aria-current={gruppo === g ? 'page' : undefined}>
              <span className="icona-menu" aria-hidden="true">
                {MENU[g].icona}
              </span>
              <span className="voce-testo">{MENU[g].etichetta()}</span>
              <Badge n={contatori[g]} etichetta={testoBadge(g, contatori[g] ?? 0)} />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Barra in basso (solo telefono): i quattro menù più usati e «Altro». */
export function BarraInBasso({ contatori }: { contatori: Contatori }) {
  const imp = useImpostazioni() as unknown as Record<string, unknown>
  const { gruppo } = posizioneDa(imp)
  const finestra = useRef<HTMLDialogElement>(null)
  const pulsante = useRef<HTMLButtonElement>(null)
  const altri: Gruppo[] = [...PRINCIPALI.filter((g) => !IN_BASSO.includes(g)), 'personaggio', 'impostazioni']
  const inAltro = altri.includes(gruppo)
  const chiudi = () => finestra.current?.close()

  return (
    <>
      <nav className="barra-in-basso" aria-label={t('Menù principale')}>
        {IN_BASSO.map((g) => (
          <a key={g} href={indirizzoMenu(g, imp)} data-giro={g} aria-current={gruppo === g ? 'page' : undefined}>
            <span className="icona-menu" aria-hidden="true">
              {MENU[g].icona}
            </span>
            <span className="voce-testo">{MENU[g].etichetta()}</span>
            <Badge n={contatori[g]} etichetta={testoBadge(g, contatori[g] ?? 0)} />
          </a>
        ))}
        <button
          ref={pulsante}
          type="button"
          className={inAltro ? 'attiva' : ''}
          aria-haspopup="dialog"
          aria-current={inAltro ? 'page' : undefined}
          onClick={() => finestra.current?.showModal()}
        >
          <span className="icona-menu" aria-hidden="true">
            ☰
          </span>
          <span className="voce-testo">{t('Altro')}</span>
        </button>
      </nav>
      <dialog
        ref={finestra}
        className="finestra-altro"
        aria-labelledby="titolo-altro"
        onClose={() => pulsante.current?.focus()}
        onClick={(e) => {
          // Un clic fuori dal riquadro chiude
          if (e.target === finestra.current) chiudi()
        }}
      >
        <div className="finestra-altro-testa">
          <h2 id="titolo-altro">{t('Altri menù')}</h2>
          <button type="button" onClick={chiudi} aria-label={t('Chiudi')}>
            ✕
          </button>
        </div>
        <ul>
          {altri.map((g) => (
            <li key={g}>
              <a href={indirizzoMenu(g, imp)} data-giro={g} aria-current={gruppo === g ? 'page' : undefined} onClick={chiudi}>
                <span className="icona-menu" aria-hidden="true">
                  {MENU[g].icona}
                </span>
                <span>
                  <strong>{MENU[g].etichetta()}</strong>
                  <span className="piccolo tenue">{MENU[g].descrizione()}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </dialog>
    </>
  )
}

/** Le pagine del menù aperto: collegamenti sul computer, un elenco a tendina sul telefono. */
export function SottoMenu({ contatori }: { contatori: Contatori }) {
  const imp = useImpostazioni() as unknown as Record<string, unknown>
  const pos = posizioneDa(imp)
  const voci = PAGINE_MENU[pos.gruppo]
  if (voci.length === 0) return null
  const etichetta = t('Pagine di {menu}', { menu: MENU[pos.gruppo].etichetta() })
  return (
    <>
      <nav className="sottomenu" aria-label={etichetta}>
        <ul>
          {voci.map((v) => {
            const n = contatori[`${pos.gruppo}/${v.id}`]
            return (
              <li key={v.id}>
                <a href={percorso({ gruppo: pos.gruppo, pagina: v.id })} aria-current={pos.pagina === v.id ? 'page' : undefined}>
                  <span className="icona-menu" aria-hidden="true">
                    {v.icona}
                  </span>
                  {v.etichetta()}
                  <Badge n={n} etichetta={testoBadge(v.id, n ?? 0)} />
                </a>
              </li>
            )
          })}
        </ul>
      </nav>
      <label className="sottomenu-tendina">
        <span className="etichetta">{etichetta}</span>
        <select value={pos.pagina ?? ''} onChange={(e) => vai({ gruppo: pos.gruppo, pagina: e.target.value })}>
          {voci.map((v) => {
            const n = contatori[`${pos.gruppo}/${v.id}`]
            return (
              <option key={v.id} value={v.id}>
                {v.icona} {v.etichetta()}
                {n ? ` (${n})` : ''}
              </option>
            )
          })}
        </select>
      </label>
    </>
  )
}
