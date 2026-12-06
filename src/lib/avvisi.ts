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

/** Vendita: tre note che salgono, squillanti, come monete che cadono. */
export function suonaVendita(): void {
  suona([
    { freq: 1319, dopo: 0, durata: 0.12, forma: 'triangle', volume: 0.3 },
    { freq: 1568, dopo: 0.09, durata: 0.12, forma: 'triangle', volume: 0.3 },
    { freq: 2093, dopo: 0.18, durata: 0.35, forma: 'triangle', volume: 0.3 },
    { freq: 4186, dopo: 0.18, durata: 0.2, forma: 'sine', volume: 0.06 },
  ])
}

/** Acquisto: due note che scendono, più basse e morbide. */
export function suonaAcquisto(): void {
  suona([
    { freq: 784, dopo: 0, durata: 0.18, forma: 'sine', volume: 0.3 },
    { freq: 523, dopo: 0.16, durata: 0.3, forma: 'sine', volume: 0.3 },
  ])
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
