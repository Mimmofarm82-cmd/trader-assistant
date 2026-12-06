// «Il mio spazio di lavoro» (Inizio): quali pannelli vedere, in che ordine e quanto larghi.
// Una disposizione per personaggio, separata fra computer e telefono. Solo l'aspetto della pagina:
// nessun dato economico. Funzioni pure: si provano con node --test.

export const PANNELLI = ['capitale', 'ordini', 'occasioni', 'preferiti', 'mining', 'lavori'] as const
export type IdPannello = (typeof PANNELLI)[number]
export type Larghezza = 'normale' | 'larga'
export type Dispositivo = 'computer' | 'telefono'
export const PRESET = ['trading', 'mining', 'industria'] as const
export type Preset = (typeof PRESET)[number]

export interface Pannello {
  id: IdPannello
  larghezza: Larghezza
}

export interface Disposizione {
  preset: Preset // da quale disposizione iniziale è partita (per «Torna all'inizio»)
  pannelli: Pannello[]
}

export interface ArchivioSpazio {
  versione: 1
  personaggi: Record<string, Partial<Record<Dispositivo, Disposizione>>>
}

export const FORMATO_SPAZIO = 1

const p = (id: IdPannello, larghezza: Larghezza = 'normale'): Pannello => ({ id, larghezza })

/** Disposizioni iniziali. Sul telefono i pannelli stanno in colonna: tutti normali. */
export function iniziale(preset: Preset, dispositivo: Dispositivo): Disposizione {
  const base: Record<Preset, Pannello[]> = {
    trading: [p('capitale'), p('ordini', 'larga'), p('occasioni', 'larga'), p('preferiti')],
    mining: [p('mining', 'larga'), p('capitale'), p('lavori')],
    industria: [p('lavori', 'larga'), p('capitale'), p('mining')],
  }
  const pannelli = base[preset].map((x) => (dispositivo === 'telefono' ? { ...x, larghezza: 'normale' as const } : x))
  return { preset, pannelli }
}

export const ARCHIVIO_VUOTO: ArchivioSpazio = { versione: 1, personaggi: {} }

/** La disposizione salvata, o quella iniziale «Trading». */
export function disposizioneDi(a: ArchivioSpazio, personaggio: number, d: Dispositivo): Disposizione {
  return a.personaggi[String(personaggio)]?.[d] ?? iniziale('trading', d)
}

export function conDisposizione(a: ArchivioSpazio, personaggio: number, d: Dispositivo, nuova: Disposizione): ArchivioSpazio {
  const k = String(personaggio)
  return { ...a, personaggi: { ...a.personaggi, [k]: { ...a.personaggi[k], [d]: nuova } } }
}

/** Sposta un pannello di un posto (verso −1 = su, +1 = giù). Ai bordi non cambia niente. */
export function sposta(d: Disposizione, id: IdPannello, verso: -1 | 1): Disposizione {
  const i = d.pannelli.findIndex((x) => x.id === id)
  const j = i + verso
  if (i < 0 || j < 0 || j >= d.pannelli.length) return d
  const pannelli = [...d.pannelli]
  ;[pannelli[i], pannelli[j]] = [pannelli[j], pannelli[i]]
  return { ...d, pannelli }
}

export function togli(d: Disposizione, id: IdPannello): Disposizione {
  return { ...d, pannelli: d.pannelli.filter((x) => x.id !== id) }
}

export function aggiungi(d: Disposizione, id: IdPannello): Disposizione {
  return d.pannelli.some((x) => x.id === id) ? d : { ...d, pannelli: [...d.pannelli, p(id)] }
}

export function cambiaLarghezza(d: Disposizione, id: IdPannello): Disposizione {
  return {
    ...d,
    pannelli: d.pannelli.map((x) => (x.id === id ? { ...x, larghezza: x.larghezza === 'larga' ? 'normale' : 'larga' } : x)),
  }
}

export const mancanti = (d: Disposizione): IdPannello[] => PANNELLI.filter((id) => !d.pannelli.some((x) => x.id === id))

function disposizioneValida(x: unknown): Disposizione | null {
  if (!x || typeof x !== 'object') return null
  const v = x as { preset?: unknown; pannelli?: unknown }
  if (!PRESET.includes(v.preset as Preset) || !Array.isArray(v.pannelli)) return null
  const visti = new Set<string>()
  const pannelli: Pannello[] = []
  for (const q of v.pannelli) {
    const id = (q as { id?: unknown })?.id
    const larghezza = (q as { larghezza?: unknown })?.larghezza
    if (!PANNELLI.includes(id as IdPannello) || visti.has(id as string)) continue // sconosciuti e doppioni scartati
    visti.add(id as string)
    pannelli.push({ id: id as IdPannello, larghezza: larghezza === 'larga' ? 'larga' : 'normale' })
  }
  return { preset: v.preset as Preset, pannelli }
}

/** Legge un archivio (da localStorage o da un backup) tenendo solo quello che riconosce. null se non è valido. */
export function archivioSpazioValido(x: unknown): ArchivioSpazio | null {
  if (!x || typeof x !== 'object') return null
  const v = x as { versione?: unknown; personaggi?: unknown }
  if (v.versione !== FORMATO_SPAZIO || !v.personaggi || typeof v.personaggi !== 'object' || Array.isArray(v.personaggi)) return null
  const personaggi: ArchivioSpazio['personaggi'] = {}
  for (const [k, disp] of Object.entries(v.personaggi as Record<string, unknown>)) {
    if (!/^\d+$/.test(k) || !disp || typeof disp !== 'object') continue
    const uno: Partial<Record<Dispositivo, Disposizione>> = {}
    for (const d of ['computer', 'telefono'] as const) {
      const ok = disposizioneValida((disp as Record<string, unknown>)[d])
      if (ok) uno[d] = ok
    }
    if (Object.keys(uno).length) personaggi[k] = uno
  }
  return { versione: 1, personaggi }
}
