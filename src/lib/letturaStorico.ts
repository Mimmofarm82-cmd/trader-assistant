// Lettura completa dello storico del portafoglio e periodi davvero coperti.
// - Registro (journal): a pagine (X-Pages). Tutte le pagine devono venire dalla stessa «fotografia»
//   di CCP (stesso Last-Modified e stesso numero di pagine); se una pagina manca o cambia, quello che
//   è arrivato si tiene ma la lettura è INCOMPLETA.
// - Transazioni: niente pagine; si va indietro con from_id finché non arriva niente di nuovo.
// - Copertura: gli intervalli di tempo letti per intero. Una lettura incompleta non aggiunge copertura,
//   così i buchi restano visibili invece di sembrare «nessuna tassa».
// Funzioni pure (la rete entra come funzione), provate con node --test.

export interface Pagina<T> {
  dati: T[]
  pagine: number
  versione: string | null // Last-Modified della risposta
}

export interface Lettura<T> {
  voci: T[]
  completa: boolean
  motivo?: 'pagina' | 'fotografia' | 'limite' // perché è incompleta
}

/** Legge tutte le pagine. Se fallisce la prima pagina l'errore passa al chiamante: non c'è niente da tenere. */
export async function tutteLePagine<T>(prendi: (pagina: number) => Promise<Pagina<T>>, id: (x: T) => number): Promise<Lettura<T>> {
  const prima = await prendi(1)
  const viste = new Map<number, T>()
  prima.dati.forEach((x) => viste.set(id(x), x))
  if (!Number.isSafeInteger(prima.pagine) || prima.pagine < 1 || prima.pagine > 10_000)
    return { voci: [...viste.values()], completa: false, motivo: 'pagina' }
  for (let p = 2; p <= prima.pagine; p++) {
    let pag: Pagina<T>
    try {
      pag = await prendi(p)
    } catch {
      return { voci: [...viste.values()], completa: false, motivo: 'pagina' }
    }
    pag.dati.forEach((x) => viste.set(id(x), x))
    if (pag.pagine !== prima.pagine || (pag.versione && prima.versione && pag.versione !== prima.versione))
      return { voci: [...viste.values()], completa: false, motivo: 'fotografia' }
  }
  return { voci: [...viste.values()], completa: true }
}

/**
 * Va indietro con from_id (l'ID più vecchio ricevuto) finché una risposta non porta niente di nuovo.
 * Non fa ipotesi su quante righe manda CCP per volta: costa al massimo una chiamata in più.
 */
export async function perIdDecrescente<T>(
  prendi: (fromId?: number) => Promise<T[]>,
  id: (x: T) => number,
  massimoChiamate = 20,
): Promise<Lettura<T>> {
  const viste = new Map<number, T>()
  let fromId: number | undefined
  for (let i = 0; i < massimoChiamate; i++) {
    let blocco: T[]
    try {
      blocco = await prendi(fromId)
    } catch (e) {
      if (i === 0) throw e
      return { voci: [...viste.values()], completa: false, motivo: 'pagina' }
    }
    let nuove = 0
    for (const x of blocco)
      if (!viste.has(id(x))) {
        viste.set(id(x), x)
        nuove++
      }
    if (nuove === 0) return { voci: [...viste.values()], completa: true }
    fromId = Math.min(...blocco.map(id))
  }
  return { voci: [...viste.values()], completa: false, motivo: 'limite' }
}

// ---------- copertura ----------

export interface Intervallo {
  da: string // ISO
  a: string
}

export interface CoperturaStorico {
  transazioni: Intervallo[]
  registro: Intervallo[]
  ultimaLettura?: { quando: string; transazioni: boolean; registro: boolean }
}

export const COPERTURA_VUOTA: CoperturaStorico = { transazioni: [], registro: [] }

/** Aggiunge un intervallo letto per intero e unisce quelli che si toccano. */
export function aggiungiIntervallo(elenco: Intervallo[], nuovo: Intervallo): Intervallo[] {
  const tutti = [...elenco, nuovo].filter((x) => x.da <= x.a).sort((a, b) => a.da.localeCompare(b.da))
  const fuori: Intervallo[] = []
  for (const x of tutti) {
    const ultimo = fuori[fuori.length - 1]
    if (ultimo && x.da <= ultimo.a) ultimo.a = x.a > ultimo.a ? x.a : ultimo.a
    else fuori.push({ ...x })
  }
  return fuori
}

/** La data è dentro un periodo letto per intero? */
export const coperta = (elenco: Intervallo[], data: string) => elenco.some((x) => x.da <= data && data <= x.a)

/** I buchi fra «da» e «a»: periodi in cui le voci di CCP potrebbero mancare. */
export function buchi(elenco: Intervallo[], da: string, a: string): Intervallo[] {
  const fuori: Intervallo[] = []
  let cursore = da
  for (const x of [...elenco].sort((p, q) => p.da.localeCompare(q.da))) {
    if (x.a < cursore) continue
    if (x.da > a) break
    if (x.da > cursore) fuori.push({ da: cursore, a: x.da })
    if (x.a > cursore) cursore = x.a
  }
  if (cursore < a) fuori.push({ da: cursore, a })
  return fuori
}

/**
 * Aggiorna la copertura dopo una lettura: una lettura completa copre gli ultimi «giorni» giorni
 * che CCP conserva, fino a «adesso». Una incompleta non aggiunge niente.
 */
export function registraLettura(
  c: CoperturaStorico,
  adesso: Date,
  giorni: number,
  esito: { transazioni: boolean; registro: boolean },
): CoperturaStorico {
  const intervallo = { da: new Date(adesso.getTime() - giorni * 86_400_000).toISOString(), a: adesso.toISOString() }
  return {
    transazioni: esito.transazioni ? aggiungiIntervallo(c.transazioni, intervallo) : c.transazioni,
    registro: esito.registro ? aggiungiIntervallo(c.registro, intervallo) : c.registro,
    ultimaLettura: { quando: adesso.toISOString(), ...esito },
  }
}

const isIntervallo = (x: unknown): x is Intervallo =>
  !!x && typeof x === 'object' && typeof (x as Intervallo).da === 'string' && typeof (x as Intervallo).a === 'string'

/** Copertura letta dalla memoria: se è rotta si riparte da vuota (cioè «non verificata»). */
export function coperturaValida(v: unknown): CoperturaStorico | null {
  if (!v || typeof v !== 'object') return null
  const c = v as Record<string, unknown>
  if (!Array.isArray(c.transazioni) || !Array.isArray(c.registro)) return null
  if (!c.transazioni.every(isIntervallo) || !c.registro.every(isIntervallo)) return null
  if (c.transazioni.length > 1000 || c.registro.length > 1000) return null
  return { transazioni: c.transazioni, registro: c.registro, ultimaLettura: c.ultimaLettura as CoperturaStorico['ultimaLettura'] }
}

// ---------- archivio crescente ----------

/** Unisce due elenchi per ID (a parità di ID vince `nuovi`) e li ordina dal più recente. */
export function unisciPerId<T>(vecchi: T[], nuovi: T[], id: (x: T) => number, data: (x: T) => string): T[] {
  const tutte = new Map<number, T>()
  vecchi.forEach((x) => tutte.set(id(x), x))
  nuovi.forEach((x) => tutte.set(id(x), x))
  return [...tutte.values()].sort((a, b) => data(b).localeCompare(data(a)) || id(b) - id(a))
}
