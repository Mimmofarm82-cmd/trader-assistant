import { useState } from 'react'
import { haPermesso } from './lib/eveAuth'
import { t } from './lib/lingua'
import { impostaRotta, PERMESSO_ROTTA } from './lib/mercato'

/** Pulsante che imposta la rotta nel gioco; il messaggio dice com'è andata. */
export default function Rotta({ destinazione, nome }: { destinazione: number; nome: string }) {
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const vai = async () => {
    if (!haPermesso(PERMESSO_ROTTA)) {
      setMessaggio(t('Per impostare la rotta esci e rifai il login una volta: il programma chiede un permesso nuovo.'))
      return
    }
    try {
      await impostaRotta(destinazione)
      setMessaggio(t('Rotta impostata nel gioco fino a {nome}.', { nome }))
    } catch {
      setMessaggio(t('Non riesco a impostarla: il gioco è acceso con questo personaggio?'))
    }
  }
  return (
    <span className="rotta-pulsante">
      <button onClick={vai}>🧭 {t('Rotta per {nome}', { nome })}</button>
      {messaggio && (
        <span className="piccolo" role="status">
          {messaggio}
        </span>
      )}
    </span>
  )
}
