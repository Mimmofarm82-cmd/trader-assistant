// Il saldo del portafoglio, aggiornato da solo.
// CCP rinnova il dato al massimo ogni 2 minuti: chiedo ogni 30 secondi, e il browser risponde
// dalla sua memoria finché il dato di CCP non è scaduto. Così il nuovo saldo arriva appena c'è,
// senza pesare sui server di CCP. Con la pagina nascosta mi fermo e riprendo appena torni.
import { useCallback, useEffect, useRef, useState } from 'react'
import { esiGet } from './esi'
import { segnaLettura } from './revisione'

const OGNI = 30_000
const MOSTRA_VARIAZIONE = 15_000 // per quanto resta visibile il «+X ISK» dopo un cambio

export interface Portafoglio {
  saldo: number | null
  errore: string | null
  aggiornato: Date | null
  variazione: number | null // l'ultimo cambio, visibile per qualche secondo
  aggiorna: () => void
}

export function usePortafoglio(characterId: number): Portafoglio {
  const [saldo, setSaldo] = useState<number | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [aggiornato, setAggiornato] = useState<Date | null>(null)
  const [variazione, setVariazione] = useState<number | null>(null)
  const ultimo = useRef<number | null>(null)
  const timer = useRef<number | undefined>(undefined)

  const aggiorna = useCallback(async () => {
    try {
      const nuovo = await esiGet<number>(`/characters/${characterId}/wallet`, true)
      if (ultimo.current !== null && Math.abs(nuovo - ultimo.current) >= 0.01) {
        setVariazione(nuovo - ultimo.current)
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setVariazione(null), MOSTRA_VARIAZIONE)
      }
      ultimo.current = nuovo
      setSaldo(nuovo)
      setAggiornato(new Date())
      segnaLettura('saldo')
      setErrore(null)
    } catch (e) {
      // Un controllo andato male non cancella il saldo che già vedi
      if (ultimo.current === null) setErrore((e as Error).message)
    }
  }, [characterId])

  useEffect(() => {
    ultimo.current = null
    aggiorna()
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') aggiorna()
    }, OGNI)
    const torna = () => {
      if (document.visibilityState === 'visible') aggiorna()
    }
    document.addEventListener('visibilitychange', torna)
    return () => {
      window.clearInterval(id)
      window.clearTimeout(timer.current)
      document.removeEventListener('visibilitychange', torna)
    }
  }, [aggiorna])

  return { saldo, errore, aggiornato, variazione, aggiorna }
}
