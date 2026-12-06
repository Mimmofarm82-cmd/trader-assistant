import { useState } from 'react'
import { nascondi, rimetti, rimettiTutte, useCoseDaFare, useCoseNascoste, type Cosa } from './lib/daFare'
import { cambiaImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'
import { apriECopia, copiaQuantita } from './lib/copia'

const PRIORITA: Record<Cosa['priorita'], () => string> = {
  1: () => t('Adesso'),
  2: () => t('Oggi'),
  3: () => t('Quando puoi'),
}

/**
 * Tutto quello che aspetta un tuo clic nel gioco, in un posto solo e in ordine di importanza.
 * Si aggiorna da solo: ogni parte del programma ci mette le sue cose.
 */
export default function CosaFareAdesso() {
  const cose = useCoseDaFare()
  const nascoste = useCoseNascoste()
  const [vediNascoste, setVediNascoste] = useState(false)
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
      {nascoste.length > 0 && (
        <div className="cosa-nascoste">
          <button aria-expanded={vediNascoste} onClick={() => setVediNascoste((v) => !v)}>
            {vediNascoste
              ? t('Chiudi le cose messe in «Non ora»')
              : nascoste.length === 1
                ? t('1 cosa messa in «Non ora»: mostrala')
                : t('{n} cose messe in «Non ora»: mostrale', { n: nascoste.length })}
          </button>
          {vediNascoste && (
            <>
              <p className="tenue piccolo">
                {t('Le hai tolte perché adesso non conviene farle. Restano qui finché non le rimetti, o finché spariscono da sole (per esempio quando l’ordine si chiude).')}
              </p>
              <ul className="cosa-nascoste-elenco">
                {nascoste.map((c) => (
                  <li key={c.id}>
                    <span>
                      <span aria-hidden="true">{c.icona}</span> {c.titolo}
                    </span>
                    <button onClick={() => rimetti(c.id)}>↩ {t('Rimetti in lista')}</button>
                  </li>
                ))}
              </ul>
              {nascoste.length > 1 && <button onClick={rimettiTutte}>↩ {t('Rimettile tutte')}</button>}
            </>
          )}
        </div>
      )}
    </section>
  )
}

function Voce({ c }: { c: Cosa }) {
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const avvisa = (testo: string) => {
    setMessaggio(testo)
    setTimeout(() => setMessaggio(null), 7000)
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
          <button onClick={() => nascondi(c.id)} title={t('Toglie questa cosa dalla lista senza farla: per esempio quando adesso non conviene. La ritrovi in fondo, tra le cose in «Non ora».')}>
            ✕ {t('Non ora')}
          </button>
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
