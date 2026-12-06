// Suono e notifiche (Windows, telefono, app installata) quando succede qualcosa ai tuoi ordini.
// Le notifiche passano dal service worker: è l'unico modo che funziona su Android, su iPhone
// (con l'app installata) e nell'app installata sul computer; se manca uso quella semplice.
import { t } from './lingua'

let contesto: AudioContext | null = null

// I browser tengono l'audio spento finché non tocchi la pagina: al primo clic o tasto lo preparo,
// così i suoni che arrivano dopo (anche con il programma in secondo piano) si sentono.
function sblocca() {
  try {
    contesto ??= new AudioContext()
    if (contesto.state === 'suspended') contesto.resume().catch(() => {})
  } catch {
    /* audio non disponibile */
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', sblocca, { capture: true, passive: true })
  window.addEventListener('keydown', sblocca, { capture: true })
}

type Nota = { freq: number; dopo: number; durata: number; forma: OscillatorType; volume: number }

/** Suona le note generate dal browser: nessun file audio esterno. */
function suona(note: Nota[]): void {
  try {
    contesto ??= new AudioContext()
    const c = contesto
    if (c.state === 'suspended') c.resume().catch(() => {})
    for (const n of note) {
      const o = c.createOscillator()
      const g = c.createGain()
      o.type = n.forma
      o.frequency.value = n.freq
      const t = c.currentTime + 0.02 + n.dopo
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(n.volume, t + 0.015)
      g.gain.exponentialRampToValueAtTime(0.0001, t + n.durata)
      o.connect(g).connect(c.destination)
      o.start(t)
      o.stop(t + n.durata + 0.01)
    }
  } catch {
    /* audio non disponibile */
  }
}

/** Avviso generico: due note brevi. */
export function suonaAvviso(): void {
  suona([
    { freq: 880, dopo: 0, durata: 0.16, forma: 'sine', volume: 0.25 },
    { freq: 1175, dopo: 0.18, durata: 0.16, forma: 'sine', volume: 0.25 },
  ])
}

// Cassa: lo scatto metallico del cassetto («ka») e la campanella («ching»), tutto generato dal
// browser. La campanella ha armonici non interi, come un vero campanello di metallo.

/** Scatto breve: rumore filtrato che si spegne in pochi centesimi di secondo. */
function scatto(c: AudioContext, quando: number, frequenza: number, volume: number, durata = 0.05): void {
  const n = Math.ceil(c.sampleRate * durata)
  const buffer = c.createBuffer(1, n, c.sampleRate)
  const d = buffer.getChannelData(0)
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 4)
  const sorgente = c.createBufferSource()
  sorgente.buffer = buffer
  const filtro = c.createBiquadFilter()
  filtro.type = 'bandpass'
  filtro.frequency.value = frequenza
  filtro.Q.value = 1.5
  const g = c.createGain()
  g.gain.value = volume
  sorgente.connect(filtro).connect(g).connect(c.destination)
  sorgente.start(quando)
}

/** Campanella metallica: fondamentale e armonici di campana che si spengono piano. */
function campanella(c: AudioContext, quando: number, base: number, volume: number, durata: number): void {
  const parziali: [number, number][] = [
    [1, 1],
    [2.76, 0.5],
    [5.4, 0.25],
    [8.93, 0.12],
  ]
  for (const [rapporto, peso] of parziali) {
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = 'sine'
    o.frequency.value = base * rapporto
    const fine = durata / (1 + rapporto / 3) // gli armonici alti muoiono prima
    g.gain.setValueAtTime(0.0001, quando)
    g.gain.exponentialRampToValueAtTime(volume * peso, quando + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, quando + fine)
    o.connect(g).connect(c.destination)
    o.start(quando)
    o.stop(quando + fine + 0.02)
  }
}

function cassa(monete: boolean, base: number): void {
  try {
    contesto ??= new AudioContext()
    const c = contesto
    if (c.state === 'suspended') c.resume().catch(() => {})
    const t = c.currentTime + 0.03
    // «ka»: tasto e cassetto che si apre
    scatto(c, t, 1800, 0.9, 0.04)
    scatto(c, t + 0.05, 700, 0.7, 0.09)
    // «ching»: due colpi di campanella
    campanella(c, t + 0.1, base, 0.22, 1.1)
    campanella(c, t + 0.1, base * 1.5, 0.12, 0.9)
    // monete che cadono nel cassetto
    if (monete)
      [0.35, 0.43, 0.48, 0.56, 0.6, 0.7].forEach((dopo, k) => {
        campanella(c, t + dopo, 2600 + ((k * 733) % 1500), 0.05, 0.18)
        scatto(c, t + dopo, 5000, 0.15, 0.015)
      })
  } catch {
    /* audio non disponibile */
  }
}

/** Vendita: suono di cassa con le monete che entrano. */
export function suonaVendita(): void {
  cassa(true, 2093)
}

/** Acquisto: suono di cassa, campanella un po' più bassa e senza monete. */
export function suonaAcquisto(): void {
  cassa(false, 1568)
}

export async function attivaNotifiche(): Promise<boolean> {
  if (!('Notification' in window)) return false
  if (Notification.permission === 'granted') return true
  if (Notification.permission === 'denied') return false
  return (await Notification.requestPermission()) === 'granted'
}

const suIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
const installata = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

/** Perché le notifiche non sono attive, detto in modo semplice (null se sono attive). */
export function percheNoNotifiche(): string | null {
  if (!('Notification' in window))
    return suIphone() && !installata()
      ? t('Su iPhone le notifiche funzionano solo con l’app installata: in Safari tocca Condividi → «Aggiungi alla schermata Home», poi apri il programma da lì.')
      : t('Questo browser non può mostrare notifiche: prova con Chrome, Edge o Firefox.')
  if (Notification.permission === 'denied')
    return t('Hai bloccato le notifiche per questo sito: riattivale dal lucchetto accanto all’indirizzo (sul telefono: impostazioni del browser → Siti → Notifiche).')
  if (Notification.permission !== 'granted') return t('Il browser non ha dato il permesso per le notifiche.')
  return null
}

/**
 * Notifica sul computer o sul telefono. Persistente: resta finché non la chiudi (dove il sistema lo permette).
 * Toccandola si apre il programma.
 */
export function notifica(titolo: string, testo: string, persistente?: { tag: string }, dove?: string): void {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  const opzioni: NotificationOptions & { vibrate?: number[] } = {
    body: testo,
    data: { dove: dove ?? null }, // la pagina da aprire toccando la notifica (#/ordini/ordini…)
    tag: persistente?.tag ?? 'trader-assistant-superato',
    requireInteraction: !!persistente,
    icon: '/icona-192.png',
    badge: '/icona-192.png',
    vibrate: [200, 100, 200],
  }
  const semplice = () => {
    try {
      const n = new Notification(titolo, opzioni)
      n.onclick = () => {
        window.focus()
        if (dove) window.location.hash = dove
        n.close()
      }
    } catch {
      /* notifiche non disponibili */
    }
  }
  if (!('serviceWorker' in navigator)) return semplice()
  navigator.serviceWorker
    .getRegistration()
    .then((reg) => (reg ? reg.showNotification(titolo, opzioni) : semplice()))
    .catch(semplice)
}

/** Numero sull'icona dell'app installata (computer e telefono); 0 lo toglie. */
export function numeroSullIcona(n: number): void {
  const nav = navigator as { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
  try {
    ;(n > 0 ? nav.setAppBadge?.(n) : nav.clearAppBadge?.())?.catch(() => {})
  } catch {
    /* non disponibile */
  }
}
