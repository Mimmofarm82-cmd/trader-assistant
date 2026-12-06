// Suono e notifiche (Windows, telefono, app installata) quando succede qualcosa ai tuoi ordini.
// Le notifiche passano dal service worker: è l'unico modo che funziona su Android, su iPhone
// (con l'app installata) e nell'app installata sul computer; se manca uso quella semplice.
import { t } from './lingua'

let contesto: AudioContext | null = null

/** Due note brevi, generate dal browser: nessun file audio esterno. */
export function suonaAvviso(): void {
  try {
    contesto ??= new AudioContext()
    const c = contesto
    ;[880, 1175].forEach((freq, i) => {
      const o = c.createOscillator()
      const g = c.createGain()
      o.type = 'sine'
      o.frequency.value = freq
      const t = c.currentTime + i * 0.18
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16)
      o.connect(g).connect(c.destination)
      o.start(t)
      o.stop(t + 0.17)
    })
  } catch {
    /* audio non disponibile */
  }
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
