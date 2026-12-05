import { formattaBreve as breve } from './lib/esi'
import { t } from './lib/lingua'
import type { GiornoStorico } from './lib/rischi'

const L = 300 // larghezza del disegno
const A = 84 // altezza
const MARGINE = 4

/** Mini-grafico di 30 giorni: prezzo medio (linea), volume (barre), i tuoi prezzi (tratteggio). */
export default function Grafico({
  storia,
  acquisto,
  vendita,
  variazione7,
  grande = false,
}: {
  storia: GiornoStorico[]
  acquisto: number
  vendita: number
  variazione7: number
  grande?: boolean
}) {
  if (storia.length < 2) return null

  const prezzi = [...storia.map((g) => g.media), acquisto, vendita]
  const min = Math.min(...prezzi)
  const max = Math.max(...prezzi)
  const y = (p: number) => MARGINE + (A - 2 * MARGINE) * (1 - (p - min) / (max - min || 1))
  const x = (i: number) => MARGINE + ((L - 2 * MARGINE) * i) / (storia.length - 1)
  const vMax = Math.max(...storia.map((g) => g.volume)) || 1
  const larghezzaBarra = Math.max(1, (L - 2 * MARGINE) / storia.length - 2)

  const linea = storia.map((g, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(g.media).toFixed(1)}`).join(' ')
  const tendenza = variazione7 > 0.05 ? 'in-salita' : variazione7 < -0.05 ? 'in-calo' : 'stabile'
  const testoTendenza = { 'in-salita': t('in salita'), 'in-calo': t('in calo'), stabile: t('stabile') }[tendenza]
  const freccia = variazione7 > 0.05 ? '↗' : variazione7 < -0.05 ? '↘' : '→'
  const descrizione = t('Prezzo medio negli ultimi {giorni} giorni tra {min} e {max} ISK, {tendenza}.', {
    giorni: storia.length,
    min: breve(Math.min(...storia.map((g) => g.media))),
    max: breve(Math.max(...storia.map((g) => g.media))),
    tendenza: testoTendenza,
  })

  return (
    <figure className={grande ? 'grafico grande' : 'grafico'}>
      <svg viewBox={`0 0 ${L} ${A}`} role="img" aria-label={descrizione} preserveAspectRatio="none">
        {storia.map((g, i) => {
          const h = ((A - 2 * MARGINE) * 0.35 * g.volume) / vMax
          return (
            <rect
              key={g.data}
              x={x(i) - larghezzaBarra / 2}
              y={A - MARGINE - h}
              width={larghezzaBarra}
              height={h}
              className="g-volume"
            />
          )
        })}
        <line x1={0} x2={L} y1={y(vendita)} y2={y(vendita)} className="g-vendita" />
        <line x1={0} x2={L} y1={y(acquisto)} y2={y(acquisto)} className="g-acquisto" />
        <path d={linea} className="g-linea" />
      </svg>
      <figcaption className="piccolo">
        <span className={`tendenza ${tendenza}`}>
          {freccia} {testoTendenza}
        </span>
        <span className="legenda">
          <i className="l-linea" /> {t('media giornaliera')}
        </span>
        <span className="legenda">
          <i className="l-vendita" /> {t('tua vendita')}
        </span>
        <span className="legenda">
          <i className="l-acquisto" /> {t('tuo acquisto')}
        </span>
        <span className="legenda">
          <i className="l-volume" /> {t('volume')}
        </span>
      </figcaption>
    </figure>
  )
}
