// «Cosa renderebbe il trade adatto?»: soglie calcolate dal motore, una variabile alla volta.
import { LOGICA_TRADING } from './config'
import { formattaIsk, formattaNumero } from './lib/esi'
import { locale, t } from './lib/lingua'
import type { Occasione } from './lib/occasioni'
import { calcolaSoglie } from './lib/soglie'

const percento = (n: number) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(n)

export default function SoglieOccasione({ o, budget }: { o: Occasione; budget: number }) {
  const v = o.valutazioneTrading
  if (!v || !o.tariffeTrading || v.quantita < 1 || !(budget > 0) || !Number.isFinite(budget)) return null
  const p = o.motore?.parametriCosti ?? LOGICA_TRADING
  const flusso = o.motore?.massimo ?? Math.floor(Math.min(v.acquistiAlGiornoIpotizzati * p.giorniAcquistoMassimi, v.venditeAlGiornoIpotizzate * p.giorniVenditaMassimi))
  const s = calcolaSoglie({
    acquisto: o.prezzoAcquisto,
    vendita: o.prezzoVendita,
    quantita: v.quantita,
    tasse: o.tariffeTrading,
    p,
    budget,
    quantitaMassimaFlusso: flusso,
  })
  return (
    <details className="perche">
      <summary>{t('Soglie: fino a che prezzo conviene?')}</summary>
      <ul className="piccolo">
        <li>
          {s.acquistoMassimo !== null
            ? t('Compra al massimo a {prezzo}: oltre, il giro non dà il {margine} di margine anche con il ribasso di prova.', {
                prezzo: formattaIsk(s.acquistoMassimo),
                margine: percento(p.margineMinimo),
              })
            : t('Nessun prezzo di acquisto rende adatto il giro a questa vendita e quantità.')}
        </li>
        <li>
          {s.venditaMinima !== null
            ? t('Vendi almeno a {prezzo}: sotto, il margine non basta.', { prezzo: formattaIsk(s.venditaMinima) })
            : t('Nessun prezzo di vendita rende adatto il giro con questo acquisto.')}
        </li>
        <li>
          {s.quantitaMinima !== null
            ? t('Quantità da {min} a {max} pezzi: sotto il minimo le commissioni minime mangiano il margine; il massimo lo decide {limite}.', {
                min: formattaNumero(s.quantitaMinima),
                max: formattaNumero(s.quantitaMassima),
                limite: s.limiteQuantita === 'budget' ? t('il budget') : t('lo scenario dei volumi'),
              })
            : t('Con questi prezzi nessuna quantità rispetta il margine.')}
        </li>
      </ul>
      <p className="tenue piccolo">
        {t('Ogni soglia cambia una cosa sola: restano uguali quantità ({q} pz), tasse, modifiche previste e ipotesi. Prezzi arrotondati ai tick del gioco e ricontrollati. Un prezzo conveniente non vuol dire che qualcuno lo accetti.', {
          q: formattaNumero(v.quantita),
        })}
      </p>
    </details>
  )
}
