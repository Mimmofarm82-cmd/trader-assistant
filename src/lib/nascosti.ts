// Oggetti che hai scelto di non vedere più tra le occasioni (lista nera).
const CHIAVE = 'ta.nascosti' // localStorage

export function leggiNascosti(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE) ?? '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'number') : []
  } catch {
    return []
  }
}

export function salvaNascosti(ids: number[]): void {
  try {
    localStorage.setItem(CHIAVE, JSON.stringify(ids))
  } catch {
    /* memoria non disponibile: vale finché la pagina è aperta */
  }
}
