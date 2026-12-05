import { useState } from 'react'
import { useCoseDaFare, type Cosa } from './lib/daFare'
import { cambiaImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'
import { apriNelGioco } from './lib/mercato'
import { testoPerIlGioco } from './lib/prezzi'

const PRIORITA: Record<Cosa['priorita'], () => string> = {
  1: () => t('Adesso'),
  2: () => t('Oggi'),
  3: () => t('Quando puoi'),
}

/** Apre il mercato dell'oggetto nel gioco e copia il prezzo: a te resta incollarlo e confermare. */
async function apriECopia(typeId: number, prezzo: number): Promise<string> {
  let copiato = true
  try {
    await navigator.clipboard.writeText(testoPerIlGioco(prezzo))
  } catch {
    copiato = false
  }
  try {
    await apriNelGioco(typeId)
    return copiato
      ? t('Finestra aperta nel gioco e prezzo copiato: incollalo con Ctrl+V.')
      : t('Finestra aperta nel gioco. Non riesco a copiare: scrivi il prezzo a mano.')
  } catch {
    return copiato
      ? t('Prezzo copiato. Non riesco ad aprire la finestra: il gioco è acceso con questo personaggio?')
      : t('Non riesco né a copiare né ad aprire la finestra: scrivi il prezzo a mano.')
  }
}

async function copiaQuantita(n: number): Promise<string> {
  try {
    await navigator.clipboard.writeText(String(n))
    return t('Quantità copiata: incollala nel campo Quantity con Ctrl+V')
  } catch {
    return t('Non riesco a copiare: scrivi la quantità a mano')
  }
}

/**
 * Tutto quello che aspetta un tuo clic nel gioco, in un posto solo e in ordine di importanza.
 * Si aggiorna da solo: ogni parte del programma ci mette le sue cose.
 */
export default function CosaFareAdesso() {
  const cose = useCoseDaFare()
  return (
    <section className="pannello blocco cosa-fare" aria-labelledby="cosa-fare-titolo">
      <h2 id="cosa-fare-titolo">
        <span aria-hidden="true">✅</span> {t('Cosa fare adesso')}{' '}
        {cose.length > 0 && <span className="badge">{cose.length}</span>}
      </h2>
      <p className="tenue piccolo">
        {t('Il programma controlla da solo ordini, acquisti, lavori, contratti, magazzino e portafoglio, e prepara qui prezzi e quantità. Il clic nel gioco resta tuo.')}
      </p>
      {cose.length === 0 ? (
        <p className="stato-ok">✔ {t('Niente da fare in questo momento: tutto è a posto.')}</p>
      ) : (
        <ol className="cosa-fare-elenco">
          {cose.map((c) => (
            <Voce key={c.id} c={c} />
          ))}
        </ol>
      )}
    </section>
  )
}

function Voce({ c }: { c: Cosa }) {
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const avvisa = (testo: string) => {
    setMessaggio(testo)
    setTimeout(() => setMessaggio(null), 4000)
  }
  return (
    <li className={`cosa priorita-${c.priorita}`}>
      <span className="cosa-icona" aria-hidden="true">
        {c.icona}
      </span>
      <div className="cosa-corpo">
        <div className="piano-testa">
          <strong>{c.titolo}</strong>
          <span className={`cosa-quando quando-${c.priorita}`}>{PRIORITA[c.priorita]()}</span>
        </div>
        {c.dettaglio && <p className="piccolo">{c.dettaglio}</p>}
        {c.righe && (
          <ul className="cosa-righe">
            {c.righe.map((r) => (
              <li key={r.typeId}>
                <span className="piccolo">
                  <b>{r.nome}</b>: {r.testo}
                </span>
                <span className="azioni">
                  <button onClick={async () => avvisa(await apriECopia(r.typeId, r.prezzo))}>
                    {t('Apri e copia prezzo')}
                  </button>
                  <button onClick={async () => avvisa(await copiaQuantita(r.quantita))}>{t('Copia quantità')}</button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="azioni">
          {c.apri && (
            <button className="primario" onClick={async () => avvisa(await apriECopia(c.apri!.typeId, c.apri!.prezzo))}>
              {t('Apri e copia prezzo')}
            </button>
          )}
          {c.apri?.quantita !== undefined && (
            <button onClick={async () => avvisa(await copiaQuantita(c.apri!.quantita!))}>{t('Copia quantità')}</button>
          )}
          {c.vai && <button onClick={() => cambiaImpostazioni(c.vai!.dove)}>{c.vai.etichetta}</button>}
          {c.fatto && (
            <button className="ok" onClick={c.fatto}>
              ✔ {t('Fatto')}
            </button>
          )}
        </div>
        {messaggio && (
          <p className="messaggio" role="status">
            {messaggio}
          </p>
        )}
      </div>
    </li>
  )
}
