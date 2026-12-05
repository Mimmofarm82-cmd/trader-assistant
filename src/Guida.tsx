import { useState } from 'react'
import { GUIDE, type DatiGuida, type IdGuida } from './lib/guide'
import { cambiaImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'

// Passi fatti: valgono per il browser, non per il personaggio
export function leggiFatti(chiave: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(chiave) ?? '[]')
  } catch {
    return []
  }
}

export default function Guida({ id = 'trading', onCambia }: { id?: IdGuida; onCambia?: () => void }) {
  const g = GUIDE.find((x) => x.id === id) ?? GUIDE[0]
  // La chiave cambia la guida: ogni guida ricomincia dai suoi passi
  return <Passi key={g.id} g={g} onCambia={onCambia} />
}

function Passi({ g, onCambia }: { g: DatiGuida; onCambia?: () => void }) {
  const [fatti, setFatti] = useState<string[]>(() => leggiFatti(g.chiave))
  const salva = (nuovi: string[]) => {
    setFatti(nuovi)
    onCambia?.()
    try {
      localStorage.setItem(g.chiave, JSON.stringify(nuovi))
    } catch {
      /* memoria non disponibile */
    }
  }
  const segna = (id: string, fatto: boolean) => salva(fatto ? [...new Set([...fatti, id])] : fatti.filter((x) => x !== id))
  const quanti = g.passi.filter((p) => fatti.includes(p.id)).length
  const prossimo = g.passi.find((p) => !fatti.includes(p.id))

  return (
    <section className="guida">
      <h2>{g.titolo()}</h2>
      <p className="tenue piccolo">{g.intro()}</p>
      <div className="avanzamento-attivita">
        <div
          className="barra sottile"
          role="progressbar"
          aria-label={t('Passi fatti')}
          aria-valuenow={quanti}
          aria-valuemin={0}
          aria-valuemax={g.passi.length}
        >
          <div className="barra-piena" style={{ width: `${(quanti / g.passi.length) * 100}%` }} />
        </div>
        <p className="piccolo">
          {quanti === g.passi.length ? '🎉 ' + g.finale() : t('Passi fatti: {fatti} su {tot}', { fatti: quanti, tot: g.passi.length })}
        </p>
      </div>

      <ol className="guida-passi">
        {g.passi.map((p, i) => {
          const fatto = fatti.includes(p.id)
          return (
            <li key={p.id} className={`pannello blocco ${fatto ? 'fatto' : ''} ${p === prossimo ? 'prossimo' : ''}`}>
              {p.parte && <div className="guida-parte">{p.parte()}</div>}
              <div className="piano-testa">
                <h3>
                  {i + 1}. {p.titolo()}
                </h3>
                {fatto ? (
                  <span className="stato-ok">✔ {t('Fatto')}</span>
                ) : p === prossimo ? (
                  <span>👉 {t('Il prossimo')}</span>
                ) : (
                  <span className="tenue">{t('Da fare')}</span>
                )}
              </div>
              {p.testo().map((r) => (
                <p key={r} className="piccolo">
                  {r}
                </p>
              ))}
              {p.nelGioco && (
                <div className="nel-gioco">
                  <div className="etichetta">🎮 {t('Nel gioco')}</div>
                  <ol>
                    {p.nelGioco().map((r) => (
                      <li key={r} className="piccolo">
                        {r}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              <div className="azioni">
                <label className="interruttore">
                  <input type="checkbox" checked={fatto} onChange={(e) => segna(p.id, e.target.checked)} />
                  {t('L’ho fatto')}
                </label>
                {p.vai && <button onClick={() => cambiaImpostazioni(p.vai!.dove)}>{p.vai.etichetta()}</button>}
              </div>
            </li>
          )
        })}
      </ol>

      <div className="pannello blocco">
        <h3>⚠ {t('Errori da evitare')}</h3>
        <ul className="guida-errori">
          {g.errori.map((e) => (
            <li key={e()} className="piccolo">
              {e()}
            </li>
          ))}
        </ul>
      </div>
      {quanti > 0 && (
        <button className="nascondi" onClick={() => salva([])}>
          {t('Ricomincia la guida')}
        </button>
      )}
    </section>
  )
}
