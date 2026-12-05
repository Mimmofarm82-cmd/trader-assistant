import { useEffect, useRef } from 'react'

/**
 * Riempie un campo con un valore proposto una volta sola, appena il dato serve (per esempio il saldo).
 * Dopo il campo è tuo: se lo svuoti per scrivere un altro numero, non lo riempio di nuovo.
 */
export function useRiempiUnaVolta(pronto: boolean, riempi: () => void): void {
  const fatto = useRef(false)
  useEffect(() => {
    if (pronto && !fatto.current) {
      fatto.current = true
      riempi()
    }
  })
}
