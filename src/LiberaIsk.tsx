// «Come liberare questi ISK?»: per la merce ferma di un oggetto in una stazione confronta mantenere
// il prezzo, cambiarlo, vendere tutto subito o solo una parte. Solo conti: vendere lo fai tu nel gioco.
import { useEffect, useMemo, useState } from 'react'
import { LOGICA_TRADING, SCENARI_TRADING } from './config'
import { chiaveCalibrazione, fattoreCalibrato } from './lib/apprendimento'
import { formattaIsk, formattaNumero } from './lib/esi'
import { locale, t } from './lib/lingua'
import { alternativeLiberare, type Alternativa } from './lib/liberare'
import { luogo as luogoDi, type RisultatoLiquidazione } from './lib/liquidazione'
import { apriNelGioco, migliorVenditaAltrui, testoFinestraInviata } from './lib/mercato'
import { leggiCalibrazioni } from './lib/osservazioni'
import { prezzoAlTick, prezzoSotto, prezzoValido as prezzoAccettato, testoPerIlGioco } from './lib/prezzi'
import { prezzoDiPareggio } from './lib/soglie'
import { scambiDi, testoTempo, type Scambi } from './lib/velocita'

export interface OrdineMioBreve {
  order_id: number
  type_id: number
  location_id: number
  price: number
  volume_remain: number
  is_buy_order?: boolean
}

interface Props {
  typeId: number
  luogo: number
  pezzi: number
  costo: number
  nome: string
  r: RisultatoLiquidazione
  tasse: { vendita: number; broker: number }
  miei: OrdineMioBreve[]
}

export default function LiberaIsk({ typeId, luogo, pezzi, costo, nome, r, tasse, miei }: Props) {
  const [mercato, setMercato] = useState<{
    migliorVendita: number | null
    scambi: Scambi | null
  } | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const ordine = miei.find((o) => !o.is_buy_order && o.type_id === typeId && o.location_id === luogo) ?? null

  useEffect(() => {
    let vivo = true
    luogoDi(luogo)
      .then(async (l) => {
        const [migliorVendita, scambi] = await Promise.all([
          migliorVenditaAltrui(l.regione, luogo, typeId, new Set(miei.map((o) => o.order_id))),
          scambiDi(l.regione, typeId),
        ])
        if (vivo) setMercato({ migliorVendita, scambi })
      })
      .catch((e: Error) => vivo && setErrore(e.message))
    return () => {
      vivo = false
    }
  }, [luogo, typeId, miei])

  const tutto = r.righe.find((x) => x.typeId === typeId && x.luogo === luogo)
  // Proposta iniziale: metà di quello che i compratori prendono adesso, così si vede la differenza con «tutto»
  const iniziale = Math.max(1, Math.floor(Math.min(pezzi, tutto && tutto.vendibili > 0 ? tutto.vendibili : pezzi) / 2))
  const [testoPezzi, setTestoPezzi] = useState(String(iniziale))
  const [testoPrezzo, setTestoPrezzo] = useState<string | null>(null) // null = proposta automatica
  // Un tick sotto il miglior venditore, con gli scatti del gioco (4 cifre significative): 10.000 → 9.999
  const prezzoProposto = mercato?.migliorVendita ? prezzoSotto(mercato.migliorVendita) : null
  const prezzoTesto =
    testoPrezzo ??
    (prezzoProposto !== null ? new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 2 }).format(prezzoProposto) : '')

  const pezziParte = Number(testoPezzi.trim().replace(/[.,\s]/g, ''))
  const pezziValidi = Number.isInteger(pezziParte) && pezziParte >= 1 && pezziParte < pezzi
  const prezzoNuovo = Number(prezzoTesto.replace(',', '.'))
  // Prima dei conti: il prezzo deve essere uno che il gioco accetta. Niente arrotondamenti nascosti
  const prezzoValido = prezzoTesto === '' || (Number.isFinite(prezzoNuovo) && prezzoAccettato(prezzoNuovo))
  const fuoriScatto = prezzoTesto !== '' && Number.isFinite(prezzoNuovo) && prezzoNuovo >= 0.01 && !prezzoAccettato(prezzoNuovo)

  const pareggio = prezzoDiPareggio(costo, pezzi, tasse.vendita)
  // Qui si vende: conta solo quello che ho imparato dalle tue vendite, non dagli acquisti
  const cal = leggiCalibrazioni().get(chiaveCalibrazione(typeId, luogo, false))
  const fattore = fattoreCalibrato(cal)

  const alternative: Alternativa[] | null = useMemo(() => {
    if (!tutto || !mercato) return null
    const parte = pezziValidi ? r.rifai([{ typeId, luogo, pezzi: pezziParte }])[0] : undefined
    const q = (s: keyof typeof SCENARI_TRADING) =>
      Math.min(1, SCENARI_TRADING[s].quotaStazione * SCENARI_TRADING[s].quotaPersonale * fattore)
    return alternativeLiberare({
      pezzi,
      costo,
      ordine: ordine ? { prezzo: ordine.price, rimanenti: ordine.volume_remain } : null,
      migliorVendita: mercato.migliorVendita,
      migliorAcquisto: tutto.tranche[0]?.prezzo ?? null,
      prezzoNuovo: prezzoValido && prezzoTesto !== '' ? prezzoNuovo : 0,
      tutto,
      parte: parte ?? { ...tutto, pezzi: 0 },
      broker: tasse.broker,
      tassaVendita: tasse.vendita,
      scontoReinserimento: LOGICA_TRADING.scontoReinserimento,
      commissioneMinima: LOGICA_TRADING.commissioneMinima,
      scambiGiorno: mercato.scambi ? mercato.scambi.venditeGiorno * (1 - mercato.scambi.quotaAcquisti) : null,
      quote: { bassa: q('prudente'), alta: q('ottimistico') },
    })
  }, [
    tutto,
    mercato,
    pezziValidi,
    pezziParte,
    r,
    typeId,
    luogo,
    fattore,
    pezzi,
    costo,
    ordine,
    prezzoValido,
    prezzoTesto,
    prezzoNuovo,
    tasse,
  ])

  const titolo = (a: Alternativa) =>
    ({
      mantieni: t('Mantieni il prezzo ({p})', {
        p: formattaIsk(a.prezzo ?? 0),
      }),
      metti: t('Metti in vendita al prezzo più basso ({p})', {
        p: formattaIsk(a.prezzo ?? 0),
      }),
      abbassa: ordine
        ? t('Cambia il prezzo a {p}', { p: formattaIsk(a.prezzo ?? 0) })
        : t('Metti in vendita a {p}', { p: formattaIsk(a.prezzo ?? 0) }),
      subito: t('Vendi tutto subito ai compratori'),
      parte: t('Vendi subito solo {n} pz', { n: formattaNumero(a.pezzi) }),
    })[a.id]

  const tempo = (a: Alternativa) => {
    if (a.giorni === null) return a.pezzi > 0 ? t('subito') : '—'
    if (!Number.isFinite(a.giorni.min)) return t('non stimabile (mancano gli scambi)')
    if (!Number.isFinite(a.giorni.max))
      return t('{min} o mai, se resti superato', {
        min: testoTempo(a.giorni.min),
      })
    return `${testoTempo(a.giorni.min)} – ${testoTempo(a.giorni.max)}`
  }
  const segno = (n: number) => (n >= 0 ? 'positivo' : 'negativo')

  return (
    <div className="libera-isk">
      <h4>{t('Come liberare gli ISK fermi in {nome}', { nome })}</h4>
      <p className="tenue piccolo">
        {t('{pezzi} pz che ti sono costati {costo}.', {
          pezzi: formattaNumero(pezzi),
          costo: formattaIsk(costo),
        })}{' '}
        {ordine
          ? t('Hai già un ordine di vendita a {p} per {n} pz: la sua commissione è già pagata e non la conto di nuovo.', {
              p: formattaIsk(ordine.price),
              n: formattaNumero(ordine.volume_remain),
            })
          : t('Non hai un ordine di vendita per questo oggetto qui.')}{' '}
        {pareggio !== null &&
          t('Prezzo di pareggio: {p} (sotto, vendendo tutto vai in perdita sul costo dei lotti, tassa compresa).', { p: formattaIsk(pareggio) })}
      </p>
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {!mercato && !errore && <p className="tenue">{t('Calcolo…')}</p>}

      <div className="campi-libera">
        <label>
          <span className={`etichetta ${prezzoValido ? '' : 'da-correggere'}`}>
            {t('Nuovo prezzo di vendita (ISK)')} {!prezzoValido && <em>{t('da correggere')}</em>}
          </span>
          <input
            inputMode="decimal"
            value={prezzoTesto}
            onChange={(e) => setTestoPrezzo(e.target.value)}
            aria-invalid={!prezzoValido || undefined}
          />
          {fuoriScatto && (
            <span className="piccolo negativo">
              {t('Il gioco accetta al massimo 4 cifre significative: per esempio {giu} o {su}.', {
                giu: formattaIsk(prezzoAlTick(prezzoNuovo, 'giu')),
                su: formattaIsk(prezzoAlTick(prezzoNuovo, 'su')),
              })}
            </span>
          )}
        </label>
        {pezzi > 1 && (
          <label>
            <span className={`etichetta ${pezziValidi ? '' : 'da-correggere'}`}>
              {t('Pezzi da vendere subito (da 1 a {max})', {
                max: formattaNumero(Math.max(1, pezzi - 1)),
              })}{' '}
              {!pezziValidi && <em>{t('da correggere')}</em>}
            </span>
            <input
              inputMode="numeric"
              value={testoPezzi}
              onChange={(e) => setTestoPezzi(e.target.value)}
              aria-invalid={!pezziValidi || undefined}
            />
          </label>
        )}
      </div>

      {alternative && (
        <div className="tabella-scorre">
          <table className="tabella-minerale">
            <thead>
              <tr>
                <th scope="col">{t('Scelta')}</th>
                <th scope="col">{t('Pezzi venduti')}</th>
                <th scope="col">{t('Incasso netto')}</th>
                <th scope="col">{t('Costi ulteriori')}</th>
                <th scope="col">{t('Utile o perdita')}</th>
                <th scope="col">{t('ISK liberi subito')}</th>
                <th scope="col">{t('Tempo stimato')}</th>
                <th scope="col">{t('Restano')}</th>
              </tr>
            </thead>
            <tbody>
              {alternative.map((a) => (
                <tr key={a.id}>
                  <th scope="row">
                    {titolo(a)}
                    {a.superato && <div className="negativo piccolo">{t('c’è chi vende a meno')}</div>}
                    {a.incrocia && a.giorni !== null && (
                      <div className="tenue piccolo">
                        {t('a questo prezzo vendi subito ai compratori: guarda «Vendi tutto subito»')}
                      </div>
                    )}
                  </th>
                  <td>{formattaNumero(a.pezzi)}</td>
                  <td>{formattaIsk(a.incassoNetto)}</td>
                  <td>{formattaIsk(a.costiUlteriori)}</td>
                  <td className={segno(a.utile)}>{formattaIsk(a.utile)}</td>
                  <td>{formattaIsk(a.iskSubito)}</td>
                  <td>{tempo(a)}</td>
                  <td>
                    {a.restano.pezzi > 0
                      ? t('{n} pz (costo {c})', {
                          n: formattaNumero(a.restano.pezzi),
                          c: formattaIsk(a.restano.costo),
                        })
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ul className="piccolo voci-conto tenue">
        <li>
          {t(
            'Utile o perdita = incasso netto − costo dei pezzi venduti (lotti FIFO) − costi ulteriori. Le commissioni già pagate restano nel risultato passato.',
          )}
        </li>
        <li>
          {t(
            'Con un ordine in attesa gli ISK tornano solo quando qualcuno compra: non li conto come disponibili adesso. Solo vendendo ai compratori li riavrai subito.',
          )}
        </li>
        <li>
          {cal && fattore !== 1
            ? t('Tempi: dallo scenario ottimistico al prudente, tarati sui tuoi ordini (×{f}). Sono stime, non promesse.', {
                f: formattaNumero(Math.round(fattore * 100) / 100),
              })
            : t('Tempi: dallo scenario ottimistico al prudente, ipotesi provvisorie. Sono stime, non promesse.')}{' '}
          {t('Il costo di modifica è prudente (commissione intera sul nuovo prezzo, sconto {s}).', {
            s: formattaNumero(LOGICA_TRADING.scontoReinserimento),
          })}
        </li>
      </ul>
      <div className="azioni">
        <button
          onClick={() =>
            apriNelGioco(typeId)
              .then(() => setMessaggio(testoFinestraInviata()))
              .catch((e: Error) => setMessaggio(e.message))
          }
        >
          {t('Apri nel gioco')}
        </button>
        {prezzoValido && prezzoTesto !== '' && (
          <button
            onClick={() =>
              navigator.clipboard
                .writeText(testoPerIlGioco(prezzoNuovo))
                .then(() => setMessaggio(t('Prezzo {p} copiato: incollalo nel gioco.', { p: testoPerIlGioco(prezzoNuovo) })))
                .catch(() => setMessaggio(t('Non riesco a copiare: scrivi {p} nel gioco.', { p: testoPerIlGioco(prezzoNuovo) })))
            }
          >
            {t('Copia il prezzo')}
          </button>
        )}
      </div>
      {messaggio && (
        <p className="piccolo" role="status">
          {messaggio}
        </p>
      )}
    </div>
  )
}
