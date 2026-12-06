// Strategie personali senza codice (T7): regole fatte di campi consentiti, operatori e valori, in
// gruppi «tutte» (E) o «almeno una» (O), al massimo un gruppo dentro l'altro. Si salvano come dati
// JSON con formato e versione: niente JavaScript, niente eval, niente plugin. Una strategia filtra
// SOLO occasioni che hanno già passato i controlli obbligatori (dati, capitale, costi): non può
// aggirarli, e un dato mancante fa fallire la condizione, mai passare. Funzioni pure.

export const FORMATO_STRATEGIA = 'trader-assistant-strategia'
export const VERSIONE_STRATEGIA = 1

export type Campo =
  | 'categoria'
  | 'margine' // % netto sul costo
  | 'volume' // pezzi scambiati al giorno nella regione
  | 'capitale' // ISK per un giro
  | 'durata' // giorni per comprare e rivendere
  | 'profitto' // ISK al giorno, profitto atteso
  | 'cambi' // cambi di prezzo al giorno stimati (tempo richiesto)
  | 'affidabilita' // dei dati sui tuoi ordini: bassa, media, alta
  | 'rischio' // basso, medio, alto

export type Operatore = '>=' | '<=' | '=' | '!='

export interface Condizione {
  campo: Campo
  op: Operatore
  valore: number | string
}

export interface Gruppo {
  tipo: 'tutte' | 'almeno-una'
  regole: (Condizione | Gruppo)[]
}

export interface Strategia {
  id: string
  nome: string
  gruppo: Gruppo
}

export const CAMPI: Record<Campo, { tipo: 'numero' | 'testo' | 'livello'; min?: number; max?: number; livelli?: readonly string[] }> = {
  categoria: { tipo: 'testo' },
  margine: { tipo: 'numero', min: -100, max: 10_000 },
  volume: { tipo: 'numero', min: 0 },
  capitale: { tipo: 'numero', min: 0 },
  durata: { tipo: 'numero', min: 0, max: 365 },
  profitto: { tipo: 'numero' },
  cambi: { tipo: 'numero', min: 0, max: 1000 },
  affidabilita: { tipo: 'livello', livelli: ['bassa', 'media', 'alta'] },
  rischio: { tipo: 'livello', livelli: ['basso', 'medio', 'alto'] },
}

export const OPERATORI_PER_TIPO: Record<'numero' | 'testo' | 'livello', Operatore[]> = {
  numero: ['>=', '<='],
  testo: ['=', '!='],
  livello: ['>=', '<=', '=', '!='],
}

export type Valori = Partial<Record<Campo, number | string | null>>

export const eCondizione = (r: Condizione | Gruppo): r is Condizione => 'campo' in r

export type ErroreStrategia =
  | { codice: 'nome' }
  | { codice: 'struttura' }
  | { codice: 'troppo-profondo' }
  | { codice: 'vuoto' }
  | { codice: 'campo'; campo: string }
  | { codice: 'operatore'; campo: Campo; op: string }
  | { codice: 'valore'; campo: Campo }
  | { codice: 'impossibile'; campo: Campo }

const MASSIMO_REGOLE = 30
const isOggetto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Controlla una strategia (anche importata): restituisce la lista degli errori, vuota se va bene. */
export function validaStrategia(v: unknown): ErroreStrategia[] {
  const errori: ErroreStrategia[] = []
  if (!isOggetto(v) || typeof v.id !== 'string' || !isOggetto(v.gruppo)) return [{ codice: 'struttura' }]
  if (typeof v.nome !== 'string' || !v.nome.trim() || v.nome.length > 60) errori.push({ codice: 'nome' })
  let regole = 0
  const gruppo = (g: Record<string, unknown>, profondita: number) => {
    if ((g.tipo !== 'tutte' && g.tipo !== 'almeno-una') || !Array.isArray(g.regole)) return errori.push({ codice: 'struttura' })
    if (profondita > 2) return errori.push({ codice: 'troppo-profondo' })
    if (g.regole.length === 0) errori.push({ codice: 'vuoto' })
    const limiti = new Map<Campo, { min: number; max: number }>()
    for (const r of g.regole) {
      if (++regole > MASSIMO_REGOLE || !isOggetto(r)) return errori.push({ codice: 'struttura' })
      if ('regole' in r) {
        gruppo(r, profondita + 1)
        continue
      }
      const campo = r.campo as Campo
      const def = CAMPI[campo]
      if (typeof r.campo !== 'string' || !def) {
        errori.push({ codice: 'campo', campo: String(r.campo) })
        continue
      }
      if (!OPERATORI_PER_TIPO[def.tipo].includes(r.op as Operatore)) {
        errori.push({ codice: 'operatore', campo, op: String(r.op) })
        continue
      }
      const ok =
        def.tipo === 'numero'
          ? typeof r.valore === 'number' && Number.isFinite(r.valore) && (def.min === undefined || r.valore >= def.min) && (def.max === undefined || r.valore <= def.max)
          : def.tipo === 'livello'
            ? typeof r.valore === 'string' && def.livelli!.includes(r.valore)
            : typeof r.valore === 'string' && r.valore.trim().length > 0 && r.valore.length <= 100
      if (!ok) {
        errori.push({ codice: 'valore', campo })
        continue
      }
      // Combinazioni impossibili in un gruppo «tutte»: margine ≥ 20 e margine ≤ 10
      if (g.tipo === 'tutte' && def.tipo === 'numero') {
        const l = limiti.get(campo) ?? { min: -Infinity, max: Infinity }
        if (r.op === '>=') l.min = Math.max(l.min, r.valore as number)
        if (r.op === '<=') l.max = Math.min(l.max, r.valore as number)
        limiti.set(campo, l)
        if (l.min > l.max) errori.push({ codice: 'impossibile', campo })
      }
    }
  }
  gruppo(v.gruppo, 1)
  return errori
}

export interface Spiegazione {
  condizione: Condizione
  ok: boolean
  mancante: boolean // il dato non c'è: la condizione non passa
  valore: number | string | null
}

function confronta(c: Condizione, x: number | string): boolean {
  const def = CAMPI[c.campo]
  if (def.tipo === 'livello') {
    const a = def.livelli!.indexOf(String(x)), b = def.livelli!.indexOf(String(c.valore))
    if (a < 0) return false
    return c.op === '>=' ? a >= b : c.op === '<=' ? a <= b : c.op === '=' ? a === b : a !== b
  }
  if (def.tipo === 'testo') {
    const uguale = String(x).trim().toLowerCase() === String(c.valore).trim().toLowerCase()
    return c.op === '=' ? uguale : !uguale
  }
  return c.op === '>=' ? Number(x) >= Number(c.valore) : Number(x) <= Number(c.valore)
}

/** Applica un gruppo: passa o no, e perché (ogni condizione con il valore trovato). */
export function applica(g: Gruppo, valori: Valori): { passa: boolean; spiegazioni: Spiegazione[] } {
  const spiegazioni: Spiegazione[] = []
  const esiti = g.regole.map((r) => {
    if (!eCondizione(r)) {
      const sotto = applica(r, valori)
      spiegazioni.push(...sotto.spiegazioni)
      return sotto.passa
    }
    const x = valori[r.campo]
    const mancante = x === null || x === undefined || (typeof x === 'number' && !Number.isFinite(x))
    const ok = !mancante && confronta(r, x as number | string)
    spiegazioni.push({ condizione: r, ok, mancante, valore: mancante ? null : (x as number | string) })
    return ok
  })
  const passa = g.regole.length > 0 && (g.tipo === 'tutte' ? esiti.every(Boolean) : esiti.some(Boolean))
  return { passa, spiegazioni }
}

/** File da esportare: dati con formato e versione, nient'altro. */
export function esportaStrategia(s: Strategia): string {
  return JSON.stringify({ formato: FORMATO_STRATEGIA, versione: VERSIONE_STRATEGIA, strategia: { nome: s.nome, gruppo: s.gruppo } }, null, 2)
}

export function importaStrategia(testo: string, nuovoId: string): { ok: true; strategia: Strategia } | { ok: false; errori: ErroreStrategia[] } {
  let v: unknown
  try {
    v = JSON.parse(testo)
  } catch {
    return { ok: false, errori: [{ codice: 'struttura' }] }
  }
  if (!isOggetto(v) || v.formato !== FORMATO_STRATEGIA || v.versione !== VERSIONE_STRATEGIA || !isOggetto(v.strategia))
    return { ok: false, errori: [{ codice: 'struttura' }] }
  // ricostruisco solo i campi noti: qualsiasi altra cosa nel file viene ignorata
  const pulisci = (g: unknown): unknown =>
    isOggetto(g) && Array.isArray(g.regole)
      ? { tipo: g.tipo, regole: g.regole.map((r) => (isOggetto(r) && 'regole' in r ? pulisci(r) : isOggetto(r) ? { campo: r.campo, op: r.op, valore: r.valore } : r)) }
      : g
  const s = { id: nuovoId, nome: v.strategia.nome, gruppo: pulisci(v.strategia.gruppo) }
  const errori = validaStrategia(s)
  return errori.length ? { ok: false, errori } : { ok: true, strategia: s as Strategia }
}

/** Il contenitore salvato: elenco e strategia attiva. */
export interface ArchivioStrategie {
  attiva: string | null
  elenco: Strategia[]
}

export function archivioValido(v: unknown): boolean {
  return (
    isOggetto(v) &&
    (v.attiva === null || typeof v.attiva === 'string') &&
    Array.isArray(v.elenco) &&
    v.elenco.length <= 100 &&
    v.elenco.every((s) => validaStrategia(s).length === 0)
  )
}
