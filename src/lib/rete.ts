// Connessione: un solo ascoltatore per tutta la pagina, condiviso da chi lo usa.
import { useEffect, useState } from 'react'

let inLinea = typeof navigator === 'undefined' ? true : navigator.onLine
let daQuando = Date.now() // da quando è cambiato lo stato
const ascoltatori = new Set<() => void>()

function aggiorna() {
  if (navigator.onLine === inLinea) return
  inLinea = navigator.onLine
  daQuando = Date.now()
  ascoltatori.forEach((f) => f())
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', aggiorna)
  window.addEventListener('offline', aggiorna)
}

export const sonoInLinea = () => inLinea

/** true se il browser dice di avere la connessione; dal momento dell'ultimo cambio. */
export function useInLinea(): { inLinea: boolean; daQuando: number } {
  const [, forza] = useState(0)
  useEffect(() => {
    const f = () => forza((n) => n + 1)
    ascoltatori.add(f)
    return () => {
      ascoltatori.delete(f)
    }
  }, [])
  return { inLinea, daQuando }
}
