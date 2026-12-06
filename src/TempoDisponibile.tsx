// «Poco lavoro»: quanto tempo hai oggi, quando torni online, quanti oggetti segui e quanti
// cambi di prezzo accetti. Si salva solo quando il valore è valido; un errore segna il campo.
import { useState } from 'react'
import { TEMPO_TRADING } from './config'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'
import { oggettiOggi, type TempoDisponibile as Tempo, type Tolleranza } from './lib/tempoTrading'

const NOMI_TOLLERANZA: Record<Tolleranza, () => string> = {
  bassa: () => t('Pochi'),
  media: () => t('Normale'),
  alta: () => t('Molti'),
}

export default function TempoDisponibile() {
  const imp = useImpostazioni()
  const tempo = imp.tempoTrading
  const salva = (x: Partial<Tempo>) => cambiaImpostazioni({ tempoTrading: { ...tempo, ...x } })
  const n = oggettiOggi(tempo, TEMPO_TRADING)

  return (
    <div className="tempo-disponibile">
      <div className="campi-libera">
        <Campo
          etichetta={t('Quanto tempo hai oggi? (minuti)')}
          valore={tempo.minutiOggi}
          min={0}
          max={24 * 60}
          intero
          salva={(v) => salva({ minutiOggi: v })}
        />
        <Campo
          etichetta={t('Quando tornerai online? (fra quante ore)')}
          valore={tempo.oreFraAccessi}
          min={1}
          max={24 * 14}
          salva={(v) => salva({ oreFraAccessi: v })}
        />
        <Campo
          etichetta={t('Quanti oggetti vuoi seguire al massimo?')}
          valore={tempo.oggettiGestibili}
          min={1}
          max={500}
          intero
          salva={(v) => salva({ oggettiGestibili: v })}
        />
      </div>
      <span className="etichetta">{t('Quanti cambi di prezzo accetti per oggetto a ogni accesso?')}</span>
      <div className="segmenti" role="radiogroup" aria-label={t('Quanti cambi di prezzo accetti per oggetto a ogni accesso?')}>
        {(Object.keys(NOMI_TOLLERANZA) as Tolleranza[]).map((k) => (
          <button
            key={k}
            role="radio"
            aria-checked={tempo.tolleranza === k}
            className={tempo.tolleranza === k ? 'attiva' : ''}
            onClick={() => salva({ tolleranza: k })}
          >
            {NOMI_TOLLERANZA[k]()} ({new Intl.NumberFormat(locale).format(TEMPO_TRADING.tolleranza[k])})
          </button>
        ))}
      </div>
      <p className="tenue piccolo">
        {t('Gli ordini restano sul mercato anche quando sei offline: il tempo serve solo a sistemare i prezzi. Con {m} minuti oggi (circa {p} minuti per oggetto) e il tuo massimo, il piano usa {n} oggetti. Chi chiede più cambi di prezzo di quelli che riesci a fare scende in classifica. Valori provvisori.', {
          m: tempo.minutiOggi,
          p: TEMPO_TRADING.minutiPerOggetto,
          n,
        })}
      </p>
    </div>
  )
}

function Campo({
  etichetta,
  valore,
  min,
  max,
  intero = false,
  salva,
}: {
  etichetta: string
  valore: number
  min: number
  max: number
  intero?: boolean
  salva: (v: number) => void
}) {
  const [testo, setTesto] = useState(String(valore).replace('.', ','))
  const n = Number(testo.trim().replace(',', '.'))
  const ok = testo.trim() !== '' && Number.isFinite(n) && n >= min && n <= max && (!intero || Number.isInteger(n))
  return (
    <label>
      <span className={`etichetta ${ok ? '' : 'da-correggere'}`}>
        {etichetta} {!ok && <em>{t('da correggere')}</em>}
      </span>
      <input
        inputMode={intero ? 'numeric' : 'decimal'}
        value={testo}
        aria-invalid={!ok || undefined}
        onChange={(e) => {
          setTesto(e.target.value)
          const v = Number(e.target.value.trim().replace(',', '.'))
          if (e.target.value.trim() !== '' && Number.isFinite(v) && v >= min && v <= max && (!intero || Number.isInteger(v))) salva(v)
        }}
      />
      {!ok && (
        <span className="tenue piccolo">
          {t('Scrivi un numero da {min} a {max}.', { min, max })}
        </span>
      )}
    </label>
  )
}
