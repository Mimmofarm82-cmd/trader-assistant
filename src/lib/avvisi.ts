// Suono e notifica di Windows quando un ordine viene superato.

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

/** Notifica di Windows. Persistente: resta sullo schermo finché non la chiudi (dove il sistema lo permette). */
export function notifica(titolo: string, testo: string, persistente?: { tag: string }): void {
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(
        titolo,
        persistente
          ? { body: testo, tag: persistente.tag, requireInteraction: true }
          : { body: testo, tag: 'trader-assistant-superato' },
      )
    }
  } catch {
    /* notifiche non disponibili */
  }
}
