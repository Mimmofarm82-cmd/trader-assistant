// Passaggio graduale da localStorage a IndexedDB, che ha molto più spazio.
// 1. Copia di sicurezza: tutti i dati del programma (mai la sessione) copiati in IndexedDB e riletti
//    per verificare che siano uguali. localStorage resta la fonte: non cancello niente.
// 2. Personaggi parcheggiati: sono i dati più grandi e servono solo al cambio di personaggio. Li sposto
//    in IndexedDB solo dopo la tua conferma, e solo se la copia è verificata; per riprenderne uno rifai
//    il login (la sessione non viene copiata).
// Ogni passo si può controllare e annullare: dalla copia si può rimettere ogni chiave in localStorage.
import { cancellaArchivio, leggiArchivio, scriviArchivio } from './archivio'
import { personaggioAttivo, type Memoria } from './backup'
import { unisciPerId } from './letturaStorico'
import { byteDi, daCopiare, impronta, PREFISSO_PARCHEGGIO, senzaSessione } from './spazio'
import { leggiStoricoArchiviato, REGOLE_STORICO, type TipoStorico } from './storicoEsteso'

const COPIA = 'copia-locale'
const SPOSTATO = 'pg:' // + id del personaggio

export interface CopiaLocale {
  quando: string
  voci: Record<string, string>
  impronte: Record<string, string>
}

export interface EsitoCopia {
  quando: string
  chiavi: number
  byte: number
  verificata: boolean
  diverse: string[]
}

function chiaviLocali(): string[] {
  const k: string[] = []
  for (let i = 0; i < localStorage.length; i++) k.push(localStorage.key(i)!)
  return k
}

/** Quanto occupa ogni dato del programma in localStorage, dal più grande. */
export function misuraLocale(): { chiave: string; byte: number }[] {
  return chiaviLocali()
    .filter((k) => k.startsWith('ta.'))
    .map((k) => ({ chiave: k, byte: byteDi(k, localStorage.getItem(k) ?? '') }))
    .sort((a, b) => b.byte - a.byte)
}

/** Spazio usato e disponibile secondo il browser (tutto il sito, IndexedDB compreso). null se non lo dice. */
export async function stimaSpazio(): Promise<{ usato: number; quota: number } | null> {
  try {
    const s = await navigator.storage?.estimate?.()
    return s && s.quota ? { usato: s.usage ?? 0, quota: s.quota } : null
  } catch {
    return null
  }
}

/** Copia tutto in IndexedDB e la rilegge: verificata solo se ogni impronta coincide. */
export async function copiaDiSicurezza(): Promise<EsitoCopia> {
  const voci: Record<string, string> = {}
  for (const k of daCopiare(chiaviLocali())) {
    const v = localStorage.getItem(k)
    if (v === null) continue
    voci[k] = k.startsWith(PREFISSO_PARCHEGGIO) ? (senzaSessione(v) ?? v) : v
  }
  const impronte = Object.fromEntries(Object.entries(voci).map(([k, v]) => [k, impronta(v)]))
  const copia: CopiaLocale = { quando: new Date().toISOString(), voci, impronte }
  await scriviArchivio(COPIA, copia)
  const riletta = await leggiArchivio<CopiaLocale>(COPIA)
  const diverse = Object.keys(impronte).filter((k) => !riletta || impronta(riletta.voci[k] ?? '') !== impronte[k])
  return {
    quando: copia.quando,
    chiavi: Object.keys(voci).length,
    byte: Object.entries(voci).reduce((s, [k, v]) => s + byteDi(k, v), 0),
    verificata: !!riletta && diverse.length === 0,
    diverse,
  }
}

export const leggiCopia = () => leggiArchivio<CopiaLocale>(COPIA)

/** Rimette una chiave dalla copia in localStorage. Errore se la copia non c'è o non torna. */
export async function ripristinaDallaCopia(chiave: string): Promise<void> {
  const c = await leggiCopia()
  const v = c?.voci[chiave]
  if (v === undefined || impronta(v) !== c!.impronte[chiave]) throw new Error('copia')
  localStorage.setItem(chiave, v)
}

// ---------- personaggi parcheggiati ----------

export interface Parcheggiato {
  id: number
  nome: string
  byte: number
}

function nomeDi(v: string): string {
  try {
    return String((JSON.parse(v) as { nome?: unknown }).nome ?? '')
  } catch {
    return ''
  }
}

/** I personaggi parcheggiati ancora in localStorage. */
export function parcheggiatiLocali(): Parcheggiato[] {
  return chiaviLocali()
    .filter((k) => k.startsWith(PREFISSO_PARCHEGGIO))
    .map((k) => {
      const v = localStorage.getItem(k) ?? ''
      return { id: Number(k.slice(PREFISSO_PARCHEGGIO.length)), nome: nomeDi(v), byte: byteDi(k, v) }
    })
    .filter((p) => Number.isInteger(p.id) && p.id > 0)
}

/**
 * Sposta un personaggio parcheggiato in IndexedDB: copia senza sessione, rilettura, confronto delle
 * impronte e SOLO ALLORA cancellazione da localStorage. Da chiamare dopo la conferma della persona.
 */
export async function spostaParcheggiato(id: number): Promise<void> {
  const k = PREFISSO_PARCHEGGIO + id
  const v = localStorage.getItem(k)
  if (v === null) return
  const pulito = senzaSessione(v)
  if (pulito === null) throw new Error('illeggibile')
  await scriviArchivio(SPOSTATO + id, pulito)
  const riletto = await leggiArchivio<string>(SPOSTATO + id)
  if (riletto === undefined || impronta(riletto) !== impronta(pulito)) throw new Error('verifica')
  localStorage.removeItem(k)
}

/** Riporta in localStorage un personaggio spostato (resta senza sessione: per usarlo, rifai il login). */
export async function riportaParcheggiato(id: number): Promise<void> {
  const v = await leggiArchivio<string>(SPOSTATO + id)
  if (v === undefined) return
  localStorage.setItem(PREFISSO_PARCHEGGIO + id, v)
  await cancellaArchivio(SPOSTATO + id)
}

/** I personaggi spostati in IndexedDB. */
export async function parcheggiatiArchiviati(): Promise<Parcheggiato[]> {
  const elenco: Parcheggiato[] = []
  // Gli id spostati sono elencati in un piccolo indice
  const indice = (await leggiArchivio<number[]>('pg-indice')) ?? []
  for (const id of indice) {
    const v = await leggiArchivio<string>(SPOSTATO + id)
    if (v !== undefined) elenco.push({ id, nome: nomeDi(v), byte: byteDi(PREFISSO_PARCHEGGIO + id, v) })
  }
  return elenco
}

async function aggiornaIndice(aggiungi: number[], togli: number[]) {
  const prima = (await leggiArchivio<number[]>('pg-indice')) ?? []
  const dopo = [...new Set([...prima, ...aggiungi])].filter((x) => !togli.includes(x))
  await scriviArchivio('pg-indice', dopo)
}

/** Sposta i personaggi scelti, uno alla volta: chi non passa la verifica resta dov'era. */
export async function spostaParcheggiati(ids: number[]): Promise<{ spostati: number[]; falliti: number[] }> {
  const spostati: number[] = []
  const falliti: number[] = []
  for (const id of ids) {
    try {
      await spostaParcheggiato(id)
      spostati.push(id)
    } catch {
      falliti.push(id)
    }
  }
  await aggiornaIndice(spostati, [])
  return { spostati, falliti }
}

export async function riportaTutti(ids: number[]): Promise<void> {
  for (const id of ids) await riportaParcheggiato(id)
  await aggiornaIndice([], ids)
}

/**
 * Dopo un login: se il personaggio era stato spostato in IndexedDB e in localStorage non c'è, lo
 * riporta qui (così la ripresa normale ritrova i suoi dati). Restituisce true se l'ha riportato.
 */
export async function riprendiDallArchivio(id: number): Promise<boolean> {
  if (localStorage.getItem(PREFISSO_PARCHEGGIO + id) !== null) return false
  const v = await leggiArchivio<string>(SPOSTATO + id)
  if (v === undefined) return false
  localStorage.setItem(PREFISSO_PARCHEGGIO + id, v)
  await cancellaArchivio(SPOSTATO + id)
  await aggiornaIndice([], [id])
  return true
}

/** localStorage più i personaggi spostati, come se fossero ancora qui: per il backup completo. */
export async function memoriaCompleta(): Promise<Memoria> {
  const extra = new Map<string, string>()
  try {
    for (const p of await parcheggiatiArchiviati()) {
      const k = PREFISSO_PARCHEGGIO + p.id
      if (localStorage.getItem(k) === null) extra.set(k, (await leggiArchivio<string>(SPOSTATO + p.id))!)
    }
  } catch {
    /* IndexedDB non disponibile: il backup contiene solo localStorage */
  }
  // Storico completo: anche le compravendite e il registro oltre le 10.000 voci di localStorage
  try {
    const completo = async (tipo: TipoStorico, id: number, testo: string | null | undefined): Promise<string | null> => {
      const archivio = await leggiStoricoArchiviato<Record<string, unknown>>(tipo, id)
      if (!archivio?.length) return null
      let locali: Record<string, unknown>[] = []
      try {
        const v = JSON.parse(testo ?? '[]')
        if (Array.isArray(v)) locali = v
      } catch {
        /* finestra rotta: resta l'archivio */
      }
      const r = REGOLE_STORICO[tipo]
      return JSON.stringify(unisciPerId(archivio, locali, r.id, r.data))
    }
    const attivo = personaggioAttivo(localStorage)
    if (attivo !== null)
      for (const tipo of ['transazioni', 'registro'] as TipoStorico[]) {
        const k = REGOLE_STORICO[tipo].chiave
        const v = await completo(tipo, attivo, localStorage.getItem(k))
        if (v !== null) extra.set(k, v)
      }
    for (const k of [...chiaviLocali(), ...extra.keys()]) {
      if (!k.startsWith(PREFISSO_PARCHEGGIO) || !/^\d+$/.test(k.slice(PREFISSO_PARCHEGGIO.length))) continue
      const id = Number(k.slice(PREFISSO_PARCHEGGIO.length))
      if (id === attivo) continue
      const p = JSON.parse(extra.get(k) ?? localStorage.getItem(k) ?? 'null') as { dati?: Record<string, string> } | null
      if (!p?.dati || typeof p.dati !== 'object') continue
      let cambiato = false
      for (const tipo of ['transazioni', 'registro'] as TipoStorico[]) {
        const c = REGOLE_STORICO[tipo].chiave
        const v = await completo(tipo, id, p.dati[c])
        if (v !== null) {
          p.dati[c] = v
          cambiato = true
        }
      }
      if (cambiato) extra.set(k, JSON.stringify(p))
    }
  } catch {
    /* archivio non leggibile: il backup contiene la finestra di localStorage */
  }
  const chiavi = [...new Set([...chiaviLocali(), ...extra.keys()])]
  return {
    getItem: (k) => extra.get(k) ?? localStorage.getItem(k),
    setItem: () => {
      throw new Error('sola lettura')
    },
    removeItem: () => {
      throw new Error('sola lettura')
    },
    key: (i) => chiavi[i] ?? null,
    get length() {
      return chiavi.length
    },
  }
}
