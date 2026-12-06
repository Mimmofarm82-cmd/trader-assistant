// Login con l'account EVE (EVE SSO v2, flusso PKCE).
// Tutto avviene nel browser: nessuna Secret Key, nessun server nostro.

import { t } from './lingua'
import { riprendiDallArchivio } from './memoria'
import { dopoLogin, parcheggia } from './personaggi'

const CLIENT_ID = import.meta.env.VITE_EVE_CLIENT_ID as string
// Se non è indicato, è l'indirizzo del sito stesso + /callback: così la stessa
// versione funziona sia sul computer (localhost) sia online.
const CALLBACK_URL =
  (import.meta.env.VITE_EVE_CALLBACK_URL as string | undefined)?.trim() || `${window.location.origin}/callback`

const AUTHORIZE_URL = 'https://login.eveonline.com/v2/oauth/authorize'
const TOKEN_URL = 'https://login.eveonline.com/v2/oauth/token'
const REVOKE_URL = 'https://login.eveonline.com/v2/oauth/revoke'

// Solo lettura (più l'apertura di finestre nel client): nessun permesso
// permette di comprare o vendere, per scelta di CCP.
export const SCOPES = [
  'esi-markets.read_character_orders.v1',
  'esi-markets.structure_markets.v1',
  'esi-skills.read_skills.v1',
  'esi-wallet.read_character_wallet.v1',
  'esi-universe.read_structures.v1',
  'esi-ui.open_window.v1',
  'esi-characters.read_blueprints.v1',
  'esi-skills.read_skillqueue.v1',
  'esi-assets.read_assets.v1',
  'esi-characters.read_standings.v1',
  'esi-ui.write_waypoint.v1',
  'esi-industry.read_character_jobs.v1',
  'esi-contracts.read_character_contracts.v1',
  'esi-industry.read_character_mining.v1',
]

// Permessi in prova: un permesso nuovo si mette prima qui. Se CCP non lo accetta ancora e lo
// chiediamo a tutti, il login si blocca; così lo chiede solo chi apre il sito con ?prova-permessi
// (vale finché la scheda resta aperta). Quando la prova va bene, si sposta in SCOPES.
const PERMESSI_IN_PROVA: string[] = []
const CHIAVE_PROVA = 'ta.prova-permessi' // sessionStorage
try {
  if (new URLSearchParams(window.location.search).has('prova-permessi')) sessionStorage.setItem(CHIAVE_PROVA, '1')
} catch {
  /* memoria non disponibile */
}
const permessiDaChiedere = () => {
  try {
    return sessionStorage.getItem(CHIAVE_PROVA) ? [...SCOPES, ...PERMESSI_IN_PROVA] : SCOPES
  } catch {
    return SCOPES
  }
}

// Chiavi della memoria del browser
const CHIAVE_SESSIONE = 'ta.sessione' // localStorage: token del personaggio
const CHIAVE_PKCE = 'ta.pkce' // sessionStorage: dati temporanei del login

export interface Sessione {
  characterId: number
  characterName: string
  accessToken: string
  refreshToken: string
  scadenza: number // millisecondi epoch
}

interface RispostaToken {
  access_token: string
  expires_in: number
  refresh_token: string
}

export function clientIdPresente(): boolean {
  return typeof CLIENT_ID === 'string' && CLIENT_ID.trim().length > 0
}

// ---------- utilità ----------

function base64Url(bytes: Uint8Array): string {
  let s = ''
  bytes.forEach((b) => (s += String.fromCharCode(b)))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function casuale(lunghezza = 32): string {
  const b = new Uint8Array(lunghezza)
  crypto.getRandomValues(b)
  return base64Url(b)
}

async function sha256(testo: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(testo))
  return base64Url(new Uint8Array(h))
}

function leggiJwt(token: string): { sub: string; name: string; scp?: string | string[] } {
  const parte = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
  const json = decodeURIComponent(
    atob(parte)
      .split('')
      .map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))
      .join(''),
  )
  return JSON.parse(json)
}

function sessioneDaToken(t: RispostaToken): Sessione {
  const p = leggiJwt(t.access_token)
  // sub ha la forma "CHARACTER:EVE:123456789"
  const id = Number(p.sub.split(':')[2])
  return {
    characterId: id,
    characterName: p.name,
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    scadenza: Date.now() + t.expires_in * 1000,
  }
}

async function chiediToken(parametri: Record<string, string>): Promise<RispostaToken> {
  const r = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, ...parametri }),
  })
  if (!r.ok) throw new Error(t('Il login di CCP ha risposto {stato}', { stato: r.status }))
  return r.json()
}

// ---------- memoria ----------

export function leggiSessione(): Sessione | null {
  try {
    const s = localStorage.getItem(CHIAVE_SESSIONE)
    return s ? (JSON.parse(s) as Sessione) : null
  } catch {
    return null
  }
}

function salvaSessione(s: Sessione | null) {
  try {
    if (s) localStorage.setItem(CHIAVE_SESSIONE, JSON.stringify(s))
    else localStorage.removeItem(CHIAVE_SESSIONE)
  } catch {
    /* memoria non disponibile: la sessione dura finché la pagina è aperta */
  }
}

/** Il login salvato comprende questo permesso? (chi è entrato prima che lo aggiungessimo, no) */
export function haPermesso(scope: string): boolean {
  const s = leggiSessione()
  if (!s) return false
  try {
    const scp = leggiJwt(s.accessToken).scp
    return Array.isArray(scp) ? scp.includes(scope) : scp === scope
  } catch {
    return false
  }
}

// ---------- flusso di login ----------

export async function avviaLogin(): Promise<void> {
  const verifier = casuale(48)
  const state = casuale(16)
  sessionStorage.setItem(CHIAVE_PKCE, JSON.stringify({ verifier, state }))

  const url = new URL(AUTHORIZE_URL)
  url.search = new URLSearchParams({
    response_type: 'code',
    redirect_uri: CALLBACK_URL,
    client_id: CLIENT_ID,
    scope: permessiDaChiedere().join(' '),
    code_challenge: await sha256(verifier),
    code_challenge_method: 'S256',
    state,
  }).toString()
  window.location.assign(url.toString())
}

let callbackInCorso: Promise<Sessione> | null = null

// Chiamata sulla pagina /callback dopo il ritorno da CCP.
export function completaLogin(): Promise<Sessione> {
  // In sviluppo React esegue gli effetti due volte: il codice vale una volta sola.
  if (!callbackInCorso) callbackInCorso = scambiaCodice()
  return callbackInCorso
}

async function scambiaCodice(): Promise<Sessione> {
  const q = new URLSearchParams(window.location.search)
  const code = q.get('code')
  const state = q.get('state')
  const salvato = sessionStorage.getItem(CHIAVE_PKCE)
  sessionStorage.removeItem(CHIAVE_PKCE)

  if (!code || !salvato) throw new Error(t('Login non completato: riprova.'))
  const { verifier, state: atteso } = JSON.parse(salvato)
  if (state !== atteso) throw new Error(t('Login non valido (state diverso): riprova.'))

  const token = await chiediToken({
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
  })
  const s = sessioneDaToken(token)
  salvaSessione(s)
  // Se era stato spostato in IndexedDB, prima lo riporto qui
  await riprendiDallArchivio(s.characterId).catch(() => false)
  dopoLogin(s.characterId) // se il personaggio era già stato collegato, riprende il suo storico
  return s
}

let rinnovoInCorso: Promise<Sessione> | null = null

// Restituisce un token valido, rinnovandolo se scade entro un minuto.
export async function tokenValido(): Promise<Sessione> {
  const s = leggiSessione()
  if (!s) throw new Error(t('Non sei collegato.'))
  if (s.scadenza - Date.now() > 60_000) return s

  if (!rinnovoInCorso) {
    rinnovoInCorso = chiediToken({ grant_type: 'refresh_token', refresh_token: s.refreshToken })
      .then((t) => {
        const nuova = sessioneDaToken(t)
        salvaSessione(nuova)
        return nuova
      })
      .catch((e) => {
        parcheggia(false) // il suo storico resta da parte per quando rientra
        throw e
      })
      .finally(() => {
        rinnovoInCorso = null
      })
  }
  return rinnovoInCorso
}

export async function esci(): Promise<void> {
  const s = leggiSessione()
  // Lo storico del personaggio resta da parte: torna quando rifà il login
  parcheggia(false)
  if (s) {
    // Revoca il permesso presso CCP; se non riesce, la sessione locale è già cancellata.
    await fetch(REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        token_type_hint: 'refresh_token',
        token: s.refreshToken,
        client_id: CLIENT_ID,
      }),
    }).catch(() => {})
  }
}
