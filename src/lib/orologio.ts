import { useEffect, useState } from 'react'

/** Un orologio che batte ogni secondo, per i conti alla rovescia. */
export function useAdesso(): number {
  const [adesso, setAdesso] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setAdesso(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return adesso
}

/** 272000 ms → "4:32" */
export function mmss(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
