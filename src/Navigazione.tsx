// Menù del programma: barra a sinistra sul computer, barra in basso sul telefono (con «Altro»),
// pagine di ogni menù e indirizzi (#/trading/radar) tenuti in pari con le impostazioni,
// così Indietro e Avanti del browser funzionano e un indirizzo si può salvare nei preferiti.
import { useEffect, useRef, useState } from 'react'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'
import { MENU, voceDiPagina, vociMenu } from './lib/menu'
import {
  aperturaVoce,
  casaDi,
  contaVoce,
  inBassoDi,
  leggiPercorso,
  modalitaDa,
  pagineVicine,
  percorso,
  posizioneDa,
  versoModalita,
  versoPosizione,
  voceDi,
  type Gruppo,
  type IdVoce,
  type Modalita,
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
  const casa = casaDi(modalitaDa(imp as unknown as Record<string, unknown>)) // Inizio, o Oggi con i menù dell'industria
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
      t('L’indirizzo «{indirizzo}» non corrisponde a nessuna pagina: forse il menù è cambiato. Ti ho portato a {pagina}.', {
        indirizzo: decodeURIComponent(hash),
        pagina: MENU[casa.gruppo].etichetta(),
      }),
    )
    window.history.replaceState(null, '', percorso(casa))
    vai(casa)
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
    } else if (qui !== percorso(casa)) setAvviso(null)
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

const testoBadge = (id: string, n: number) =>
  id === 'inizio' || id === 'oggi'
    ? t('{n} cose da fare adesso', { n })
    : id === 'ordini' || id === 'vendite'
      ? t('{n} da sistemare', { n })
      : t('{n} nuovi', { n })

const chiave = (p: Posizione) => (p.pagina ? `${p.gruppo}/${p.pagina}` : p.gruppo)

/** Dove sei, con la modalità dei menù e la voce che contiene la pagina. */
function useDove() {
  const imp = useImpostazioni() as unknown as Record<string, unknown>
  const pos = posizioneDa(imp)
  const modalita = modalitaDa(imp)
  return { imp, pos, modalita, voce: voceDi(modalita, pos)?.id ?? null }
}

/** Il pulsante per passare ai menù dell'altra modalità (barra a sinistra, «Altro» e Impostazioni). */
export function CambiaModalita({ dopo }: { dopo?: () => void }) {
  const { pos, modalita } = useDove()
  const altra: Modalita = modalita === 'industria' ? 'trading' : 'industria'
  return (
    <button
      type="button"
      className="cambia-modalita"
      onClick={() => {
        cambiaImpostazioni(versoModalita(altra, pos))
        dopo?.()
      }}
    >
      <span aria-hidden="true">{altra === 'industria' ? '🏭' : '💹'}</span>{' '}
      {altra === 'industria' ? t('Passa ai menù dell’industria') : t('Passa ai menù del trading')}
    </button>
  )
}

/** Barra a sinistra (solo computer). */
export function MenuLaterale({ contatori }: { contatori: Contatori }) {
  const { imp, modalita, voce } = useDove()
  return (
    <nav className="menu-laterale" aria-label={t('Menù principale')}>
      <ul>
        {vociMenu(modalita).map(({ voce: v, menu }) => {
          const n = contaVoce(v, contatori)
          return (
            <li key={v.id}>
              <a href={percorso(aperturaVoce(v, imp))} data-giro={v.id} aria-current={voce === v.id ? 'page' : undefined}>
                <span className="icona-menu" aria-hidden="true">
                  {menu.icona}
                </span>
                <span className="voce-testo">{menu.etichetta()}</span>
                <Badge n={n} etichetta={testoBadge(v.id, n)} />
              </a>
            </li>
          )
        })}
      </ul>
      <CambiaModalita />
    </nav>
  )
}

/** Barra in basso (solo telefono): le quattro voci più usate e «Altro». */
export function BarraInBasso({ contatori }: { contatori: Contatori }) {
  const { imp, pos, modalita, voce } = useDove()
  const finestra = useRef<HTMLDialogElement>(null)
  const pulsante = useRef<HTMLButtonElement>(null)
  const inBasso = inBassoDi(modalita)
  const voci = vociMenu(modalita)
  const sotto = voci.filter((x) => inBasso.includes(x.voce.id))
  // In «Altro»: le altre voci, poi Personaggio e Impostazioni
  const altri: { id: IdVoce; dove: Posizione; n: number }[] = [
    ...voci.filter((x) => !inBasso.includes(x.voce.id)).map((x) => ({ id: x.voce.id, dove: aperturaVoce(x.voce, imp), n: contaVoce(x.voce, contatori) })),
    ...(['personaggio', 'impostazioni'] as const).map((g) => ({ id: g, dove: posizioneDa({ ...imp, gruppo: g }), n: 0 })),
  ]
  const attuale = voce ?? pos.gruppo
  const inAltro = altri.some((x) => x.id === attuale)
  const chiudi = () => finestra.current?.close()

  return (
    <>
      <nav className="barra-in-basso" aria-label={t('Menù principale')}>
        {sotto.map(({ voce: v, menu }) => {
          const n = contaVoce(v, contatori)
          return (
            <a key={v.id} href={percorso(aperturaVoce(v, imp))} data-giro={v.id} aria-current={voce === v.id ? 'page' : undefined}>
              <span className="icona-menu" aria-hidden="true">
                {menu.icona}
              </span>
              <span className="voce-testo">{menu.etichetta()}</span>
              <Badge n={n} etichetta={testoBadge(v.id, n)} />
            </a>
          )
        })}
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
          {altri.map((x) => (
            <li key={x.id}>
              <a href={percorso(x.dove)} data-giro={x.id} aria-current={attuale === x.id ? 'page' : undefined} onClick={chiudi}>
                <span className="icona-menu" aria-hidden="true">
                  {MENU[x.id].icona}
                </span>
                <span>
                  <strong>
                    {MENU[x.id].etichetta()} <Badge n={x.n} etichetta={testoBadge(x.id, x.n)} />
                  </strong>
                  <span className="piccolo tenue">{MENU[x.id].descrizione()}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
        <CambiaModalita dopo={chiudi} />
      </dialog>
    </>
  )
}

/** Le pagine della voce aperta: collegamenti sul computer, un elenco a tendina sul telefono. */
export function SottoMenu({ contatori }: { contatori: Contatori }) {
  const { pos, modalita, voce } = useDove()
  const pagine = pagineVicine(modalita, pos)
  if (pagine.length === 0) return null
  const etichetta = t('Pagine di {menu}', { menu: MENU[voce ?? pos.gruppo].etichetta() })
  const voci = pagine.flatMap((p) => {
    const v = voceDiPagina(p)
    return v ? [{ p, v, k: chiave(p), n: contatori[chiave(p) as keyof Contatori] }] : []
  })
  return (
    <>
      <nav className="sottomenu" aria-label={etichetta}>
        <ul>
          {voci.map(({ p, v, k, n }) => (
            <li key={k}>
              <a href={percorso(p)} aria-current={k === chiave(pos) ? 'page' : undefined}>
                <span className="icona-menu" aria-hidden="true">
                  {v.icona}
                </span>
                {v.etichetta()}
                <Badge n={n} etichetta={testoBadge(v.id, n ?? 0)} />
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <label className="sottomenu-tendina">
        <span className="etichetta">{etichetta}</span>
        <select
          value={chiave(pos)}
          onChange={(e) => {
            const scelta = voci.find((x) => x.k === e.target.value)
            if (scelta) vai(scelta.p)
          }}
        >
          {voci.map(({ v, k, n }) => (
            <option key={k} value={k}>
              {v.icona} {v.etichetta()}
              {n ? ` (${n})` : ''}
            </option>
          ))}
        </select>
      </label>
    </>
  )
}
