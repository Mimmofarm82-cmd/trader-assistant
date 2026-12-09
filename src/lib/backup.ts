// Backup e ripristino: storico, impostazioni, previsioni e risultati in un file JSON.
// Regole:
// - solo le chiavi elencate qui sotto: niente sessione, token, dati del login (PKCE) né Client ID;
// - prima di toccare qualcosa il file viene controllato tutto: se una parte è rotta non cambia niente;
// - «Unisci» aggiunge solo quello che manca (dedup per ID); «Sostituisci» rimette i dati del file;
// - i dati di un altro personaggio non finiscono mai su quello attivo: restano parcheggiati per lui
//   e si vedono quando entra con il suo login EVE;
// - ogni ripristino restituisce i valori di prima, per poterlo annullare.
// Funzioni pure su una «memoria» come localStorage, così si provano con node --test.
// Dati personali che vanno nel backup: lo storico e i risultati, non lo stato passeggero degli ordini
import { archivioValido } from './strategie.ts'
import { archivioSpazioValido } from './spazioLavoro.ts'
import { aggiungiIntervallo, coperturaValida } from './letturaStorico.ts'

export const PERSONALI = [
  'ta.transazioni', 'ta.registro', 'ta.patrimonio', 'ta.traguardi', 'ta.usi', 'ta.previsioni', 'ta.modifiche', 'ta.visita',
  'ta.origini', 'ta.osservazioni', 'ta.riempimenti', 'ta.copertura',
  'ta.lavori-industria', // lavori di industria salvati per il consuntivo (CCP li tiene solo ~90 giorni)
] as const

export const FORMATO = 'trader-assistant-backup'
export const SCHEMA = 1
export const DIMENSIONE_MASSIMA = 25 * 1024 * 1024 // 25 MB
// ta.piano-industria: il piano di produzione seguito, uno per personaggio (la chiave dice di chi è)
export const COMUNI = ['ta.impostazioni', 'ta.preferiti', 'ta.nascosti', 'ta.strategie', 'ta.spazio-lavoro', 'ta.piano-industria'] as const
const SESSIONE = 'ta.sessione'
const PREFISSO = 'ta.pg.'
const MASSIMO_PERSONAGGI = 50
const MASSIMO_RECORD = 200_000

export interface Memoria {
  getItem(k: string): string | null
  setItem(k: string, v: string): void
  removeItem(k: string): void
  key(i: number): string | null
  readonly length: number
}

export interface PersonaggioBackup {
  id: number
  nome: string
  dati: Record<string, unknown>
}

export interface FileBackup {
  formato: typeof FORMATO
  schema: number
  app: string
  creato: string
  personaggi: PersonaggioBackup[]
  comuni: Record<string, unknown>
}

export type ErroreBackup =
  | { codice: 'troppo-grande' }
  | { codice: 'non-json' }
  | { codice: 'formato' }
  | { codice: 'versione-nuova'; schema: number }
  | { codice: 'struttura'; dove: string }

// ---------- lettura sicura ----------

const json = (s: string | null): unknown => {
  if (s === null) return undefined
  try {
    return JSON.parse(s)
  } catch {
    return undefined
  }
}

interface Parcheggio {
  nome: string
  sessione: string | null
  dati: Record<string, string>
}

function attivo(mem: Memoria): { id: number; nome: string } | null {
  const s = json(mem.getItem(SESSIONE)) as { characterId?: unknown; characterName?: unknown } | undefined
  return s && typeof s.characterId === 'number' ? { id: s.characterId, nome: String(s.characterName ?? '') } : null
}

function parcheggio(mem: Memoria, id: number): Parcheggio | null {
  const p = json(mem.getItem(PREFISSO + id)) as Parcheggio | undefined
  return p && typeof p === 'object' && p.dati && typeof p.dati === 'object' ? p : null
}

function parcheggiati(mem: Memoria): number[] {
  const ids: number[] = []
  for (let i = 0; i < mem.length; i++) {
    const k = mem.key(i)
    if (k?.startsWith(PREFISSO) && /^\d+$/.test(k.slice(PREFISSO.length))) ids.push(Number(k.slice(PREFISSO.length)))
  }
  return ids.sort((a, b) => a - b)
}

// ---------- esportazione ----------

export function creaBackup(mem: Memoria, app: string, ora = new Date()): FileBackup {
  const personaggi: PersonaggioBackup[] = []
  const a = attivo(mem)
  if (a) {
    const dati: Record<string, unknown> = {}
    for (const k of PERSONALI) {
      const v = json(mem.getItem(k))
      if (v !== undefined) dati[k] = v
    }
    personaggi.push({ id: a.id, nome: a.nome, dati })
  }
  for (const id of parcheggiati(mem)) {
    if (id === a?.id) continue
    const p = parcheggio(mem, id)
    if (!p) continue
    const dati: Record<string, unknown> = {}
    for (const k of PERSONALI) {
      const v = json(p.dati[k] ?? null)
      if (v !== undefined) dati[k] = v
    }
    personaggi.push({ id, nome: String(p.nome ?? ''), dati }) // la sessione resta fuori
  }
  const comuni: Record<string, unknown> = {}
  for (const k of COMUNI) {
    const v = json(mem.getItem(k))
    if (v !== undefined) comuni[k] = v
  }
  return { formato: FORMATO, schema: SCHEMA, app, creato: ora.toISOString(), personaggi, comuni }
}

/** Ultimo controllo prima di scaricare: nel testo non deve esserci niente che somigli a un accesso. */
export function contieneSegreti(testo: string): boolean {
  return /access_token|refresh_token|code_verifier|"sessione"|client_id|clientId|VITE_/i.test(testo)
}

// ---------- controllo del file ----------

const isOggetto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const intero = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v)
const numero = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
const testo = (v: unknown) => typeof v === 'string' && v.length <= 200

const elenco = (controllo: (x: Record<string, unknown>) => boolean) => (v: unknown) =>
  Array.isArray(v) && v.length <= MASSIMO_RECORD && v.every((x) => isOggetto(x) && controllo(x))

/** I piani di produzione seguiti: personaggio → piano (versione 1), e il piano è proprio di quel personaggio. */
const pianiValidi = (v: unknown) =>
  isOggetto(v) &&
  Object.keys(v).length <= MASSIMO_PERSONAGGI &&
  Object.entries(v).every(
    ([k, p]) =>
      /^\d+$/.test(k) &&
      isOggetto(p) &&
      p.versione === 1 &&
      intero(p.characterId) &&
      String(p.characterId) === k &&
      numero(p.creato) &&
      numero(p.cassa) &&
      elenco((l) => intero(l.prodotto) && intero(l.blueprint) && intero(l.run) && elenco((x) => numero(x.inizio) && numero(x.fine) && intero(x.run))(l.lavori))(p.lotti),
  )

/** Che forma devono avere i dati di ogni chiave ammessa. */
const CONTROLLI: Record<string, (v: unknown) => boolean> = {
  'ta.transazioni': elenco(
    (x) =>
      intero(x.transaction_id) && testo(x.date) && intero(x.type_id) && intero(x.quantity) &&
      numero(x.unit_price) && typeof x.is_buy === 'boolean',
  ),
  'ta.registro': elenco(
    (x) => intero(x.id) && testo(x.date) && testo(x.ref_type) && (x.amount === undefined || numero(x.amount)),
  ),
  'ta.previsioni': elenco((x) => numero(x.quando) && intero(x.typeId)),
  'ta.patrimonio': elenco((x) => numero(x.t) && numero(x.isk)),
  'ta.traguardi': isOggetto,
  'ta.usi': isOggetto,
  'ta.modifiche': isOggetto,
  'ta.visita': (v) => v === null || isOggetto(v),
  'ta.osservazioni': (v) =>
    isOggetto(v) && Object.keys(v).length <= MASSIMO_RECORD &&
    Object.values(v).every((o) => isOggetto(o) && intero(o.id) && intero(o.typeId) && numero(o.inizio) && numero(o.ultimaVista)),
  'ta.riempimenti': elenco((x) => numero(x.quando) && intero(x.typeId) && numero(x.pezzi)),
  'ta.origini': (v) =>
    isOggetto(v) && Object.entries(v).every(([k, o]) => /^\d+$/.test(k) && ['estratto', 'prodotto', 'dono'].includes(o as string)),
  'ta.copertura': (v) => coperturaValida(v) !== null, // periodi letti per intero, nessun dato economico
  'ta.impostazioni': isOggetto,
  'ta.preferiti': (v) => isOggetto(v) && Array.isArray(v.ids) && v.ids.every(intero),
  'ta.nascosti': (v) => Array.isArray(v) && v.every(intero),
  'ta.strategie': archivioValido, // regole come dati, controllate una per una: niente codice
  'ta.spazio-lavoro': (v) => archivioSpazioValido(v) !== null, // solo l'aspetto di Inizio, nessun dato economico
  'ta.piano-industria': pianiValidi,
  'ta.lavori-industria': elenco(
    (x) =>
      intero(x.id) && intero(x.attivita) && intero(x.blueprintTipo) && intero(x.run) && testo(x.inizio) && testo(x.stato) &&
      (x.me === null || intero(x.me)) && (x.costo === null || numero(x.costo)),
  ),
}

/** Aggiorna un file di una versione vecchia al formato attuale (oggi c'è solo la versione 1). */
function migraFile(f: Record<string, unknown>): Record<string, unknown> {
  return f
}

export function leggiBackup(testoFile: string): { ok: true; file: FileBackup; ignorate: string[] } | { ok: false; errore: ErroreBackup } {
  if (testoFile.length > DIMENSIONE_MASSIMA) return { ok: false, errore: { codice: 'troppo-grande' } }
  let grezzo: unknown
  try {
    grezzo = JSON.parse(testoFile)
  } catch {
    return { ok: false, errore: { codice: 'non-json' } }
  }
  if (!isOggetto(grezzo) || grezzo.formato !== FORMATO || !intero(grezzo.schema))
    return { ok: false, errore: { codice: 'formato' } }
  if ((grezzo.schema as number) > SCHEMA) return { ok: false, errore: { codice: 'versione-nuova', schema: grezzo.schema as number } }
  const f = migraFile(grezzo)
  if (!Array.isArray(f.personaggi) || f.personaggi.length > MASSIMO_PERSONAGGI || !isOggetto(f.comuni ?? {}))
    return { ok: false, errore: { codice: 'struttura', dove: 'personaggi' } }

  const ignorate = new Set<string>()
  const personaggi: PersonaggioBackup[] = []
  const visti = new Set<number>()
  for (const p of f.personaggi as unknown[]) {
    if (!isOggetto(p) || !intero(p.id) || (p.id as number) <= 0 || !isOggetto(p.dati) || visti.has(p.id as number))
      return { ok: false, errore: { codice: 'struttura', dove: 'personaggi' } }
    visti.add(p.id as number)
    const dati: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(p.dati)) {
      if (!(PERSONALI as readonly string[]).includes(k)) {
        ignorate.add(k)
        continue
      }
      if (!CONTROLLI[k](v)) return { ok: false, errore: { codice: 'struttura', dove: k } }
      dati[k] = v
    }
    personaggi.push({ id: p.id as number, nome: String(p.nome ?? '').trim().slice(0, 100), dati })
  }
  const comuni: Record<string, unknown> = {}
  for (const [k, v] of Object.entries((f.comuni ?? {}) as Record<string, unknown>)) {
    if (!(COMUNI as readonly string[]).includes(k)) {
      ignorate.add(k)
      continue
    }
    if (!CONTROLLI[k](v)) return { ok: false, errore: { codice: 'struttura', dove: k } }
    comuni[k] = v
  }
  return {
    ok: true,
    file: {
      formato: FORMATO,
      schema: SCHEMA,
      app: testo(f.app) ? (f.app as string) : '',
      creato: testo(f.creato) ? (f.creato as string) : '',
      personaggi,
      comuni,
    },
    ignorate: [...ignorate].sort(),
  }
}

// ---------- unione ----------

export interface ContoChiave {
  chiave: string
  nelFile: number // record nel file
  nuovi: number // aggiunti o cambiati
  uguali: number // già presenti identici
  conflitti: number // stesso ID ma contenuto diverso: con «Unisci» resta quello di questo browser
}

type Id = (x: Record<string, unknown>) => string
const ID: Record<string, { id: Id; ordina: (a: Record<string, unknown>, b: Record<string, unknown>) => number }> = {
  'ta.transazioni': { id: (x) => String(x.transaction_id), ordina: (a, b) => String(b.date).localeCompare(String(a.date)) },
  'ta.registro': { id: (x) => String(x.id), ordina: (a, b) => String(b.date).localeCompare(String(a.date)) },
  'ta.previsioni': { id: (x) => `${x.quando}-${x.typeId}`, ordina: (a, b) => (b.quando as number) - (a.quando as number) },
  'ta.patrimonio': { id: (x) => String(x.t), ordina: (a, b) => (a.t as number) - (b.t as number) },
  'ta.riempimenti': { id: (x) => `${x.ordineId}:${x.quando}:${x.pezzi}`, ordina: (a, b) => (a.quando as number) - (b.quando as number) },
  'ta.lavori-industria': { id: (x) => String(x.id), ordina: (a, b) => String(b.inizio).localeCompare(String(a.inizio)) },
}

function unisciChiave(
  chiave: string,
  attuale: unknown,
  daFile: unknown,
  modo: 'unisci' | 'sostituisci',
): { valore: unknown; conto: ContoChiave } {
  const conto: ContoChiave = { chiave, nelFile: 0, nuovi: 0, uguali: 0, conflitti: 0 }
  const regola = ID[chiave]
  if (regola && Array.isArray(daFile)) {
    const prima = Array.isArray(attuale) ? (attuale as Record<string, unknown>[]) : []
    const mappa = new Map(prima.map((x) => [regola.id(x), x]))
    const dalFile = new Map((daFile as Record<string, unknown>[]).map((x) => [regola.id(x), x]))
    conto.nelFile = dalFile.size
    for (const [k, x] of dalFile) {
      const c = mappa.get(k)
      if (c === undefined) conto.nuovi++
      else if (JSON.stringify(c) === JSON.stringify(x)) conto.uguali++
      else conto.conflitti++
    }
    if (modo === 'sostituisci') return { valore: [...dalFile.values()].sort(regola.ordina), conto }
    if (conto.nuovi === 0) return { valore: attuale, conto } // niente da aggiungere: non tocco niente
    for (const [k, x] of dalFile) if (!mappa.has(k)) mappa.set(k, x)
    return { valore: [...mappa.values()].sort(regola.ordina), conto }
  }
  if (chiave === 'ta.nascosti' && Array.isArray(daFile)) {
    const prima = Array.isArray(attuale) ? (attuale as number[]) : []
    conto.nelFile = daFile.length
    conto.nuovi = daFile.filter((x) => !prima.includes(x)).length
    conto.uguali = daFile.length - conto.nuovi
    return { valore: modo === 'sostituisci' ? [...daFile] : [...new Set([...prima, ...daFile])], conto }
  }
  if (chiave === 'ta.preferiti' && isOggetto(daFile) && modo === 'unisci') {
    const prima = isOggetto(attuale) && Array.isArray(attuale.ids) ? attuale : { ids: [], soglia: daFile.soglia }
    const ids = daFile.ids as number[]
    conto.nelFile = ids.length
    conto.nuovi = ids.filter((x) => !(prima.ids as number[]).includes(x)).length
    conto.uguali = ids.length - conto.nuovi
    return { valore: { ...prima, ids: [...new Set([...(prima.ids as number[]), ...ids])] }, conto }
  }
  // Periodi letti per intero: con «Unisci» si sommano, perché insieme ai dati arrivano anche i loro periodi
  if (chiave === 'ta.copertura' && modo === 'unisci') {
    const f = coperturaValida(daFile)
    const c = coperturaValida(attuale)
    if (f && c) {
      conto.nelFile = 1
      const valore = {
        ...c,
        transazioni: f.transazioni.reduce(aggiungiIntervallo, c.transazioni),
        registro: f.registro.reduce(aggiungiIntervallo, c.registro),
      }
      if (JSON.stringify(valore) === JSON.stringify(c)) conto.uguali = 1
      else conto.nuovi = 1
      return { valore, conto }
    }
  }
  // Oggetti «chiave → valore» (traguardi, usi, origini, …): con «Unisci» si aggiungono le voci che mancano
  conto.nelFile = 1
  if (attuale === undefined) {
    conto.nuovi = 1
    return { valore: daFile, conto }
  }
  if (JSON.stringify(attuale) === JSON.stringify(daFile)) {
    conto.uguali = 1
    return { valore: attuale, conto }
  }
  if (modo === 'sostituisci') {
    conto.nuovi = 1
    return { valore: daFile, conto }
  }
  if (isOggetto(attuale) && isOggetto(daFile) && chiave !== 'ta.impostazioni' && chiave !== 'ta.visita') {
    const aggiunte = Object.keys(daFile).filter((k) => !(k in attuale))
    conto.nuovi = aggiunte.length ? 1 : 0
    conto.conflitti = aggiunte.length ? 0 : 1
    return { valore: { ...daFile, ...attuale }, conto }
  }
  conto.conflitti = 1
  return { valore: attuale, conto }
}

// ---------- anteprima e ripristino ----------

export type Destinazione = 'attivo' | 'collegato' | 'nuovo'

export interface AnteprimaPersonaggio {
  id: number
  nome: string
  destinazione: Destinazione
  dal: string | null // prima e ultima compravendita nel file
  al: string | null
  chiavi: ContoChiave[]
}

export interface Ripristino {
  personaggi: AnteprimaPersonaggio[]
  comuni: ContoChiave[]
  scritture: Record<string, string | null> // chiave → nuovo valore (null = cancella)
}

export interface Scelte {
  modo: 'unisci' | 'sostituisci'
  personaggi: number[] // quali personaggi del file ripristinare
  comuni: boolean // anche impostazioni, preferiti e nascosti
}

export function preparaRipristino(mem: Memoria, file: FileBackup, scelte: Scelte): Ripristino {
  const a = attivo(mem)
  const scritture: Record<string, string | null> = {}
  const personaggi: AnteprimaPersonaggio[] = []

  for (const p of file.personaggi) {
    const esistente = p.id === a?.id ? null : parcheggio(mem, p.id)
    const destinazione: Destinazione = p.id === a?.id ? 'attivo' : esistente ? 'collegato' : 'nuovo'
    const leggiAttuale = (k: string) =>
      destinazione === 'attivo' ? json(mem.getItem(k)) : json(esistente?.dati[k] ?? null)
    const chiavi: ContoChiave[] = []
    const nuoviDati: Record<string, string> = {}
    for (const [k, v] of Object.entries(p.dati)) {
      const { valore, conto } = unisciChiave(k, leggiAttuale(k), v, scelte.modo)
      chiavi.push(conto)
      nuoviDati[k] = JSON.stringify(valore)
    }
    const tr = (p.dati['ta.transazioni'] as { date: string }[] | undefined) ?? []
    const date = tr.map((x) => x.date).sort()
    personaggi.push({
      id: p.id,
      nome: p.nome || (destinazione === 'attivo' ? a!.nome : esistente?.nome ?? ''),
      destinazione,
      dal: date[0] ?? null,
      al: date[date.length - 1] ?? null,
      chiavi,
    })
    if (!scelte.personaggi.includes(p.id)) continue
    if (destinazione === 'attivo') {
      for (const [k, v] of Object.entries(nuoviDati)) scritture[k] = v
    } else {
      // Parcheggiato per lui: lo ritrova quando entra con il suo login EVE. La sua sessione non cambia.
      const parch: Parcheggio = {
        nome: esistente?.nome || p.nome,
        sessione: esistente?.sessione ?? null,
        dati: { ...(esistente?.dati ?? {}), ...nuoviDati },
      }
      scritture[PREFISSO + p.id] = JSON.stringify(parch)
    }
  }

  const comuni: ContoChiave[] = []
  for (const [k, v] of Object.entries(file.comuni)) {
    const { valore, conto } = unisciChiave(k, json(mem.getItem(k)), v, scelte.modo)
    comuni.push(conto)
    if (scelte.comuni) scritture[k] = JSON.stringify(valore)
  }
  // Tolgo le scritture che non cambiano niente
  for (const [k, v] of Object.entries(scritture)) if (mem.getItem(k) === v) delete scritture[k]
  return { personaggi, comuni, scritture }
}

/** Scrive tutto o niente. Restituisce i valori di prima, per annullare. */
export function applicaRipristino(mem: Memoria, scritture: Record<string, string | null>): Record<string, string | null> {
  const precedenti: Record<string, string | null> = {}
  for (const k of Object.keys(scritture)) {
    if (k === SESSIONE || !(k.startsWith(PREFISSO) || (PERSONALI as readonly string[]).includes(k) || (COMUNI as readonly string[]).includes(k)))
      throw new Error('chiave non ammessa: ' + k)
    precedenti[k] = mem.getItem(k)
  }
  try {
    for (const [k, v] of Object.entries(scritture)) {
      if (v === null) mem.removeItem(k)
      else mem.setItem(k, v)
    }
  } catch (e) {
    for (const [k, v] of Object.entries(precedenti)) {
      try {
        if (v === null) mem.removeItem(k)
        else mem.setItem(k, v)
      } catch {
        /* rimettiamo quello che si può */
      }
    }
    throw e
  }
  return precedenti
}

export const personaggioAttivo = (mem: Memoria) => attivo(mem)?.id ?? null

// ---------- storico oltre la finestra di localStorage ----------

const STORICI = { 'ta.transazioni': 'transazioni', 'ta.registro': 'registro' } as const
export interface Eccedenza {
  id: number // personaggio
  tipo: 'transazioni' | 'registro'
  voci: Record<string, unknown>[] // l'elenco intero: l'archivio lo unisce per ID
}

/**
 * Un backup può contenere più voci di quante localStorage ne tenga (le ultime `finestra`). Prima di
 * scrivere, gli elenchi lunghi si dividono: in localStorage la finestra più recente, l'elenco intero
 * va nell'archivio del personaggio (IndexedDB). Così il ripristino non perde dati oltre la finestra.
 */
export function dividiEccedenze(
  scritture: Record<string, string | null>,
  attivoId: number | null,
  finestra: number,
): { scritture: Record<string, string | null>; eccedenze: Eccedenza[] } {
  const fuori: Record<string, string | null> = { ...scritture }
  const eccedenze: Eccedenza[] = []
  const taglia = (id: number, k: keyof typeof STORICI, testo: string | null | undefined): string | null | undefined => {
    const v = typeof testo === 'string' ? json(testo) : undefined
    if (!Array.isArray(v) || v.length <= finestra) return testo
    eccedenze.push({ id, tipo: STORICI[k], voci: v as Record<string, unknown>[] })
    return JSON.stringify(v.slice(0, finestra)) // già ordinati dal più recente
  }
  for (const [k, testo] of Object.entries(scritture)) {
    if (k in STORICI && attivoId !== null) fuori[k] = taglia(attivoId, k as keyof typeof STORICI, testo) ?? null
    else if (k.startsWith(PREFISSO) && /^\d+$/.test(k.slice(PREFISSO.length)) && typeof testo === 'string') {
      const p = json(testo) as Parcheggio | undefined
      if (!p || typeof p !== 'object' || !p.dati || typeof p.dati !== 'object') continue
      const id = Number(k.slice(PREFISSO.length))
      const dati = { ...p.dati }
      for (const s of Object.keys(STORICI) as (keyof typeof STORICI)[]) {
        const t = taglia(id, s, dati[s])
        if (typeof t === 'string') dati[s] = t
      }
      fuori[k] = JSON.stringify({ ...p, dati })
    }
  }
  return { scritture: fuori, eccedenze }
}
