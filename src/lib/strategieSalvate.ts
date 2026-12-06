// Le strategie salvate in questo browser (comuni a tutti i personaggi, nel backup).
import { useEffect, useState } from 'react'
import { archivioValido, type ArchivioStrategie, type Strategia } from './strategie'
import { segnalaScrittura } from './spazio'

const CHIAVE = 'ta.strategie'
const VUOTO: ArchivioStrategie = { attiva: null, elenco: [] }

function leggi(): ArchivioStrategie {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE) ?? 'null')
    return archivioValido(v) ? (v as ArchivioStrategie) : VUOTO // un archivio rovinato non viene applicato
  } catch {
    return VUOTO
  }
}

let attuale = leggi()
const ascoltatori = new Set<() => void>()

function salva(a: ArchivioStrategie) {
  attuale = a
  try {
    localStorage.setItem(CHIAVE, JSON.stringify(a))
  } catch (e) {
    segnalaScrittura(CHIAVE, e) // resta in uso fino alla chiusura
  }
  ascoltatori.forEach((f) => f())
}

export const leggiStrategie = () => attuale
export const strategiaAttiva = (): Strategia | null => attuale.elenco.find((s) => s.id === attuale.attiva) ?? null

export function salvaStrategia(s: Strategia) {
  const elenco = attuale.elenco.some((x) => x.id === s.id) ? attuale.elenco.map((x) => (x.id === s.id ? s : x)) : [...attuale.elenco, s]
  salva({ ...attuale, elenco })
}
export const togliStrategia = (id: string) =>
  salva({ attiva: attuale.attiva === id ? null : attuale.attiva, elenco: attuale.elenco.filter((x) => x.id !== id) })
export const attivaStrategia = (id: string | null) => salva({ ...attuale, attiva: id })

export function useStrategie(): ArchivioStrategie {
  const [v, setV] = useState(attuale)
  useEffect(() => {
    const f = () => setV(attuale)
    ascoltatori.add(f)
    // un ripristino del backup può aver cambiato la memoria
    window.addEventListener('storage', ricarica)
    return () => {
      ascoltatori.delete(f)
      window.removeEventListener('storage', ricarica)
    }
  }, [])
  return v
}

function ricarica() {
  attuale = leggi()
  ascoltatori.forEach((f) => f())
}
