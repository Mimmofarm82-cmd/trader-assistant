// Più personaggi nello stesso browser. Il personaggio attivo usa le chiavi di sempre
// (ta.sessione, ta.transazioni, …); gli altri hanno i loro dati «parcheggiati» in
// ta.pg.<id>. Cambiare personaggio = parcheggiare quello attivo, riprendere l'altro
// e ricaricare la pagina, così ogni parte del programma riparte con i dati giusti.
// Non importa eveAuth: lavora solo sulla memoria del browser.

const SESSIONE = 'ta.sessione'
// Dati che appartengono a un personaggio (impostazioni, preferiti e nascosti sono di tutti)
export const PERSONALI = [
  'ta.transazioni', 'ta.registro', 'ta.patrimonio', 'ta.traguardi', 'ta.usi', 'ta.previsioni', 'ta.modifiche', 'ta.visita',
  'ta.origini', 'ta.osservazioni', 'ta.copertura',
  // Dati degli ordini di un personaggio (riempimenti, popup, ordini fermi): prima erano in comune
  'ta.acquisti-aperti', 'ta.da-rivendere', 'ta.riempimenti', 'ta.riempimenti-visti', 'ta.popup-ordini', 'ta.vendite-aperte', 'ta.movimenti',
  'ta.da-fare-nascoste',
  'ta.eventi-ordini', // riempimenti già notificati: un evento produce un solo effetto
  'ta.lavori-industria', // lavori di industria salvati per il consuntivo
]
const PREFISSO = 'ta.pg.'

interface Parcheggio {
  nome: string
  sessione: string | null // null se è uscito: i dati restano per quando rientra
  dati: Record<string, string>
}

export interface Altro {
  id: number
  nome: string
}

function leggi(id: number): Parcheggio | null {
  try {
    const v = localStorage.getItem(PREFISSO + id)
    return v ? (JSON.parse(v) as Parcheggio) : null
  } catch {
    return null
  }
}

function attivo(): { id: number; nome: string } | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSIONE) ?? 'null')
    return s ? { id: s.characterId, nome: s.characterName } : null
  } catch {
    return null
  }
}

/** Sposta i dati del personaggio attivo nel suo parcheggio. Con tieniSessione = false è un'uscita. */
export function parcheggia(tieniSessione = true): void {
  const a = attivo()
  if (!a) return
  const dati: Record<string, string> = {}
  for (const k of PERSONALI) {
    const v = localStorage.getItem(k)
    if (v !== null) dati[k] = v
  }
  const p: Parcheggio = { nome: a.nome, sessione: tieniSessione ? localStorage.getItem(SESSIONE) : null, dati }
  localStorage.setItem(PREFISSO + a.id, JSON.stringify(p))
  for (const k of [...PERSONALI, SESSIONE]) localStorage.removeItem(k)
}

/** Rimette al loro posto i dati di un personaggio parcheggiato (anche la sessione, se c'è e se serve). */
export function riprendi(id: number, conSessione = true): boolean {
  const p = leggi(id)
  if (!p) return false
  for (const k of PERSONALI) {
    if (p.dati[k] !== undefined) localStorage.setItem(k, p.dati[k])
    else localStorage.removeItem(k)
  }
  if (conSessione && p.sessione) localStorage.setItem(SESSIONE, p.sessione)
  localStorage.removeItem(PREFISSO + id)
  return true
}

/** Gli altri personaggi collegati, pronti per il cambio. */
export function altriPersonaggi(): Altro[] {
  const elenco: Altro[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!
    if (!k.startsWith(PREFISSO)) continue
    const id = Number(k.slice(PREFISSO.length))
    const p = leggi(id)
    if (p?.sessione) elenco.push({ id, nome: p.nome })
  }
  return elenco.sort((a, b) => a.nome.localeCompare(b.nome))
}

/** Passa a un altro personaggio collegato e ricarica la pagina. */
export function cambiaPersonaggio(id: number): void {
  parcheggia()
  riprendi(id)
  window.location.replace('/')
}

/** Dopo un login: se quel personaggio aveva dati parcheggiati, li riprende (il token nuovo resta). */
export function dopoLogin(id: number): void {
  // Se prima c'erano dati senza sessione (es. login interrotto), non appartengono a nessuno: li lascio dove sono
  riprendi(id, false)
}
