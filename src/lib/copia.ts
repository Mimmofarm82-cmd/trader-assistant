// «Apri e copia»: il programma apre la finestra giusta nel gioco e copia prezzo o quantità.
// Incollare e confermare lo fai tu.
import { t } from './lingua'
import { apriNelGioco, testoFinestraInviata } from './mercato'
import { testoPerIlGioco } from './prezzi'

/** Apre il mercato dell'oggetto nel gioco e copia il prezzo: a te resta incollarlo e confermare. */
export async function apriECopia(typeId: number, prezzo: number): Promise<string> {
  let copiato = true
  try {
    await navigator.clipboard.writeText(testoPerIlGioco(prezzo))
  } catch {
    copiato = false
  }
  let finestra = testoFinestraInviata()
  try {
    await apriNelGioco(typeId)
  } catch (e) {
    finestra = (e as Error).message
  }
  return `${copiato ? t('Prezzo copiato: incollalo con Ctrl+V.') : t('Non riesco a copiare: scrivi il prezzo a mano.')} ${finestra}`
}

/** Copia un testo negli appunti: true se ci è riuscito. */
export async function copiaTesto(testo: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(testo)
    return true
  } catch {
    return false
  }
}

export async function copiaQuantita(n: number): Promise<string> {
  try {
    await navigator.clipboard.writeText(String(n))
    return t('Quantità copiata: incollala nel campo Quantity con Ctrl+V')
  } catch {
    return t('Non riesco a copiare: scrivi la quantità a mano')
  }
}

