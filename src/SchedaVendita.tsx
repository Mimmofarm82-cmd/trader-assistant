// Scheda dell'ordine di vendita: gli stessi dati della finestra «Sell Items» del gioco
// (quantità, prezzo, totale, confronto con la media, commissione, tassa, incasso, durata,
// ordini liberi), già calcolati. Si possono cambiare quantità e prezzo: i conti si rifanno.
// Mettere l'ordine lo fai tu nel gioco.
import { useEffect, useState } from 'react'
import { useMieiOrdini } from './lib/mieiOrdini'
import { caricaSkill, ordiniMassimi } from './lib/skill'
import { apriECopia, copiaQuantita } from './lib/copia'
import { formattaIsk } from './lib/esi'
import { mediaSettimana } from './lib/erroriPrezzo'
import { locale, t } from './lib/lingua'
import { prezzoSotto, prezzoValido } from './lib/prezzi'
import type { Tasse } from './lib/tasse'

// Prezzo da mostrare nel campo: con la virgola in italiano, senza separatore delle migliaia
const nelCampo = (n: number) => n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })

const percento = (n: number) =>
  (n * 100).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%'

export interface DatiVendita {
  typeId: number
  nome: string
  luogo: string
  regioneId: number
  pezzi: number
  prezzoConsigliato: number | null // appena sotto il venditore più economico
  prezzoAcquisto: number | null // quanto l'hai pagato, per pezzo (null se non lo so)
}

/** Ordini di mercato liberi: quanti ne permettono le skill meno quelli aperti adesso. */
export function useOrdiniLiberi(characterId: number): { liberi: number; massimi: number } | null {
  const aperti = useMieiOrdini()?.ordini.length ?? null
  const [massimi, setMassimi] = useState<number | null>(null)
  useEffect(() => {
    caricaSkill(characterId)
      .then((s) => setMassimi(ordiniMassimi(s)))
      .catch(() => setMassimi(null))
  }, [characterId])
  return massimi !== null && aperti !== null ? { liberi: Math.max(0, massimi - aperti), massimi } : null
}

export default function SchedaVendita({
  d,
  tasse,
  ordiniLiberi,
}: {
  d: DatiVendita
  tasse?: Tasse
  ordiniLiberi: { liberi: number; massimi: number } | null
}) {
  const [quantita, setQuantita] = useState(String(d.pezzi))
  const [prezzo, setPrezzo] = useState(d.prezzoConsigliato === null ? '' : nelCampo(d.prezzoConsigliato))
  const [media, setMedia] = useState<number | null>(null)
  const [messaggio, setMessaggio] = useState<string | null>(null)

  // Il programma ha un prezzo nuovo (un concorrente si è mosso): lo propongo
  useEffect(() => {
    if (d.prezzoConsigliato !== null) setPrezzo(nelCampo(d.prezzoConsigliato))
  }, [d.prezzoConsigliato])
  useEffect(() => setQuantita(String(d.pezzi)), [d.pezzi])

  useEffect(() => {
    let attivo = true
    mediaSettimana(d.regioneId, d.typeId)
      .then((m) => attivo && setMedia(m))
      .catch(() => {})
    return () => {
      attivo = false
    }
  }, [d.regioneId, d.typeId])

  const avvisa = (testo: string) => {
    setMessaggio(testo)
    setTimeout(() => setMessaggio(null), 7000)
  }

  const q = Math.floor(Number(quantita.replace(',', '.')))
  const p = Number(prezzo.replace(',', '.'))
  const quantitaOk = q >= 1 && q <= d.pezzi
  const prezzoOk = prezzoValido(p)
  const pronta = quantitaOk && prezzoOk

  const totale = pronta ? q * p : 0
  const broker = tasse ? totale * tasse.broker : null
  const vendita = tasse ? totale * tasse.vendita : null
  const incasso = totale - (broker ?? 0) - (vendita ?? 0)
  const costo = d.prezzoAcquisto === null ? null : q * d.prezzoAcquisto
  const guadagno = costo === null ? null : incasso - costo
  const rispettoMedia = media && pronta ? p / media - 1 : null

  return (
    <div className="scheda-vendita" aria-label={t('Ordine di vendita')}>
      <div className="sv-titolo">
        📝 {t('Ordine di vendita')} · <span className="tenue">{d.luogo}</span>
      </div>

      <div className="sv-campi">
        <label className={quantitaOk ? '' : 'da-correggere'}>
          <span className="etichetta">{t('Quantità')}</span>
          <input
            inputMode="numeric"
            value={quantita}
            onChange={(e) => setQuantita(e.target.value)}
            aria-invalid={!quantitaOk}
          />
          {!quantitaOk && (
            <span className="piccolo negativo">
              {t('Da correggere: da 1 a {n} pezzi.', { n: d.pezzi.toLocaleString(locale) })}
            </span>
          )}
        </label>
        <label className={prezzoOk ? '' : 'da-correggere'}>
          <span className="etichetta">{t('Prezzo per pezzo (ISK)')}</span>
          <input
            inputMode="decimal"
            value={prezzo}
            onChange={(e) => setPrezzo(e.target.value)}
            aria-invalid={!prezzoOk}
            placeholder={t('Scegli tu il prezzo')}
          />
          {!prezzoOk && (
            <span className="piccolo negativo">
              {p > 0
                ? t('Da correggere: il gioco accetta al massimo 4 cifre significative, per esempio {prezzo}.', {
                    prezzo: prezzoSotto(p + 1e-9).toLocaleString(locale, { minimumFractionDigits: 2 }),
                  })
                : t('Da correggere: scrivi un prezzo.')}
            </span>
          )}
        </label>
      </div>

      {pronta && (
        <dl className="sv-conti">
          <dt>{t('Totale')}</dt>
          <dd>{formattaIsk(totale)}</dd>
          {rispettoMedia !== null && (
            <dd className={`sv-media piccolo ${rispettoMedia >= 0 ? 'positivo' : 'negativo'}`}>
              {rispettoMedia >= 0 ? '▲ +' : '▼ '}
              {percento(rispettoMedia)} {t('rispetto alla media di 7 giorni')}
            </dd>
          )}
          <dt>{tasse ? t('Commissione del broker ({p})', { p: percento(tasse.broker) }) : t('Commissione del broker')}</dt>
          <dd>{broker === null ? '…' : '−' + formattaIsk(broker)}</dd>
          <dt>{tasse ? t('Tassa di vendita ({p})', { p: percento(tasse.vendita) }) : t('Tassa di vendita')}</dt>
          <dd>{vendita === null ? '…' : '−' + formattaIsk(vendita)}</dd>
          <dt className="sv-forte">{t('Incasso')}</dt>
          <dd className="sv-forte positivo">{formattaIsk(incasso)}</dd>
          {costo !== null && guadagno !== null && (
            <>
              <dt>{t('Pagati all’acquisto')}</dt>
              <dd>−{formattaIsk(costo)}</dd>
              <dt className="sv-forte">{guadagno >= 0 ? t('Guadagno') : t('Perdita')}</dt>
              <dd className={`sv-forte ${guadagno >= 0 ? 'positivo' : 'negativo'}`}>{formattaIsk(Math.abs(guadagno))}</dd>
            </>
          )}
        </dl>
      )}

      <ul className="sv-note piccolo">
        <li>
          {t('Durata: scegli «3 Months». La commissione è la stessa per ogni durata e l’ordine resta più a lungo.')}
        </li>
        {ordiniLiberi && (
          <li className={ordiniLiberi.liberi > 0 ? '' : 'negativo'}>
            {ordiniLiberi.liberi > 0
              ? t('Ordini di mercato liberi: {liberi}/{massimi}.', ordiniLiberi)
              : t('Non hai ordini di mercato liberi ({liberi}/{massimi}): chiudine uno o allena Trade, Retail, Wholesale, Tycoon.', ordiniLiberi)}
          </li>
        )}
        {!tasse && <li className="tenue">{t('Leggo le tue tasse dalle skill…')}</li>}
      </ul>

      <div className="azioni">
        <button
          className="primario"
          disabled={!prezzoOk}
          onClick={async () => avvisa(await apriECopia(d.typeId, p))}
        >
          {t('Apri e copia prezzo')}
        </button>
        <button disabled={!quantitaOk} onClick={async () => avvisa(await copiaQuantita(q))}>
          {t('Copia quantità')}
        </button>
      </div>
      {messaggio && (
        <p className="messaggio" role="status">
          {messaggio}
        </p>
      )}
    </div>
  )
}
