import { useEffect, useId, useState } from 'react'
import { ORDINE, type Hub } from './config'
import { esiGetTutte, formattaIsk, formattaNumero } from './lib/esi'
import { locale, t } from './lib/lingua'
import { apriNelGioco, testoFinestraInviata } from './lib/mercato'
import { prezzoValido, testoPerIlGioco } from './lib/prezzi'
import type { Tasse } from './lib/tasse'

// La finestra «Buy …» / «Sell …» del gioco, già compilata dal programma.
// Prezzo e quantità li puoi cambiare: il conto (commissione, tassa, totale) si rifà da solo.
// Nel gioco poi incolli e premi tu «Buy» o «Sell».

interface OrdineEsi {
  location_id: number
  system_id: number
  is_buy_order: boolean
  price: number
  volume_remain: number
  range: string
}

/** Il migliore che il tuo ordine incontrerebbe subito nella stazione. */
interface Controparte {
  prezzo: number
  pezzi: number
}

const DURATE: { giorni: number; nome: () => string }[] = [
  { giorni: 1, nome: () => t('1 giorno') },
  { giorni: 3, nome: () => t('3 giorni') },
  { giorni: 7, nome: () => t('1 settimana') },
  { giorni: 14, nome: () => t('2 settimane') },
  { giorni: 30, nome: () => t('1 mese') },
  { giorni: 90, nome: () => t('3 mesi') },
]
const NOME_GIOCO: Record<number, string> = { 1: '1 Day', 3: '3 Days', 7: '1 Week', 14: '2 Weeks', 30: '1 Month', 90: '3 Months' }

// Separatori della lingua scelta: in italiano 1.234,56, in inglese 1,234.56
const parti = new Intl.NumberFormat(locale).formatToParts(1234.5)
const MIGLIAIA = parti.find((x) => x.type === 'group')?.value ?? '.'
const DECIMALI = parti.find((x) => x.type === 'decimal')?.value ?? ','
/** Legge un numero scritto come nella tua lingua (accetta anche il punto come decimale, come nel gioco). */
function leggiNumero(s: string): number {
  let x = s.trim().replace(/\s/g, '')
  if (!x) return NaN
  if (x.includes(DECIMALI)) x = x.split(MIGLIAIA).join('').replace(DECIMALI, '.')
  else if (MIGLIAIA === '.' && /^\d{1,3}(\.\d{3})+$/.test(x)) x = x.split('.').join('') // 1.000 = mille
  else if (MIGLIAIA === ',') x = x.split(',').join('')
  return Number(x)
}
const leggi = leggiNumero
const leggiPrezzo = leggiNumero
const comeTesto = (n: number) => n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const pct = (x: number) => `${(Math.abs(x) * 100).toLocaleString(locale, { maximumFractionDigits: 2 })}%`

export default function ModuloOrdine({
  lato,
  typeId,
  nome,
  hub,
  prezzo,
  quantita,
  tasse,
  media,
  onChiudi,
  onCopiaPrezzo,
}: {
  lato: 'acquisto' | 'vendita'
  typeId: number
  nome: string
  hub: Hub
  prezzo: number
  quantita: number
  tasse: Tasse
  media?: number // media regionale degli ultimi 30 giorni
  onChiudi: () => void
  onCopiaPrezzo?: () => void
}) {
  const id = useId()
  const acquisto = lato === 'acquisto'
  const [testoPrezzo, setTestoPrezzo] = useState(() => comeTesto(prezzo))
  const [testoQuantita, setTestoQuantita] = useState(() => String(quantita))
  const [giorni, setGiorni] = useState(ORDINE.durataGiorni)
  const [controparte, setControparte] = useState<Controparte | null | undefined>(undefined)
  const [concorrente, setConcorrente] = useState<number | null>(null)
  const [letto, setLetto] = useState<Date | null>(null)
  const [messaggio, setMessaggio] = useState<string | null>(null)

  const p = leggiPrezzo(testoPrezzo)
  const q = leggi(testoQuantita)
  const prezzoOk = testoPrezzo.trim() !== '' && p > 0 && prezzoValido(p)
  const quantitaOk = Number.isInteger(q) && q >= 1
  const lordo = prezzoOk && quantitaOk ? p * q : 0
  const commissione = lordo ? Math.max(ORDINE.commissioneMinima, lordo * tasse.broker) : 0
  const tassaVendita = acquisto ? 0 : lordo * tasse.vendita
  const totale = acquisto ? lordo + commissione : lordo - commissione - tassaVendita

  // Ordini veri di CCP in questa stazione, letti adesso
  useEffect(() => {
    let vivo = true
    esiGetTutte<OrdineEsi>(`/markets/${hub.regione}/orders?type_id=${typeId}&order_type=all`)
      .then((ordini) => {
        if (!vivo) return
        const vendite = ordini.filter((o) => !o.is_buy_order && o.location_id === hub.stazione)
        // Un ordine di acquisto ti compra se è in stazione, o copre il sistema o la regione
        const acquisti = ordini.filter(
          (o) =>
            o.is_buy_order &&
            (o.location_id === hub.stazione || o.range === 'region' || (o.system_id === hub.sistema && o.range !== 'station')),
        )
        const migliore = (elenco: OrdineEsi[], alto: boolean): Controparte | null => {
          if (!elenco.length) return null
          const prezzo = alto ? Math.max(...elenco.map((o) => o.price)) : Math.min(...elenco.map((o) => o.price))
          return { prezzo, pezzi: elenco.filter((o) => o.price === prezzo).reduce((a, o) => a + o.volume_remain, 0) }
        }
        // Per chi compra: il venditore più economico ti venderebbe subito; il concorrente è chi compra già.
        setControparte(acquisto ? migliore(vendite, false) : migliore(acquisti, true))
        const altri = acquisto ? acquisti.filter((o) => o.location_id === hub.stazione) : vendite
        setConcorrente(migliore(altri, acquisto)?.prezzo ?? null)
        setLetto(new Date())
      })
      .catch(() => vivo && setControparte(null))
    return () => {
      vivo = false
    }
  }, [typeId, hub, acquisto])

  // Con questo prezzo l'ordine si chiude subito con la controparte (e non resta in attesa)?
  const subito = controparte && prezzoOk ? (acquisto ? p >= controparte.prezzo : p <= controparte.prezzo) : false
  // Qualcuno ti è già davanti?
  const superato = concorrente !== null && prezzoOk ? (acquisto ? p <= concorrente : p >= concorrente) : false

  const avvisa = (testo: string) => {
    setMessaggio(testo)
    setTimeout(() => setMessaggio(null), 6000)
  }
  const copia = async (testo: string, ok: string) => {
    try {
      await navigator.clipboard.writeText(testo)
      avvisa(ok)
    } catch {
      avvisa(t('Non riesco a copiare: scrivilo a mano nel gioco'))
    }
  }

  return (
    <section className="modulo-ordine" aria-labelledby={`${id}-titolo`}>
      <div className="modulo-testa">
        <h4 id={`${id}-titolo`}>
          {acquisto ? t('Ordine di acquisto: {nome}', { nome }) : t('Ordine di vendita: {nome}', { nome })}
        </h4>
        <button className="modulo-chiudi" onClick={onChiudi} aria-label={t('Chiudi il modulo')}>
          ✕
        </button>
      </div>
      <p className="tenue piccolo">
        {acquisto
          ? t('È come la finestra «Buy» del gioco, già compilata. Cambia prezzo o quantità se vuoi: il conto si rifà da solo.')
          : t('È come la finestra «Sell» del gioco, già compilata. Cambia prezzo o quantità se vuoi: il conto si rifà da solo.')}
      </p>

      <dl className="modulo-righe">
        <dt>{t('Stazione')}</dt>
        <dd className="modulo-luogo">{hub.nomeStazione}</dd>

        <dt>
          <label htmlFor={`${id}-prezzo`} className={prezzoOk ? '' : 'da-correggere'}>
            {acquisto ? t('Prezzo offerto') : t('Prezzo di vendita')} {!prezzoOk && <em>{t('da correggere')}</em>}
          </label>
        </dt>
        <dd>
          <div className="modulo-campo">
            <input
              id={`${id}-prezzo`}
              inputMode="decimal"
              value={testoPrezzo}
              aria-invalid={!prezzoOk || undefined}
              aria-describedby={`${id}-prezzo-nota`}
              onChange={(e) => setTestoPrezzo(e.target.value)}
            />
            <button
              className="primario"
              disabled={!prezzoOk}
              onClick={() => {
                onCopiaPrezzo?.()
                copia(testoPerIlGioco(p), t('Prezzo copiato: incollalo nel campo del prezzo con Ctrl+V'))
              }}
            >
              {t('Copia')}
            </button>
          </div>
          <div id={`${id}-prezzo-nota`} className="piccolo">
            {!prezzoOk ? (
              <span className="negativo">
                {p > 0
                  ? t('Il gioco accetta al massimo 4 cifre significative: per esempio {esempio}.', { esempio: comeTesto(Number(p.toPrecision(4))) })
                  : t('Scrivi un prezzo maggiore di zero.')}
              </span>
            ) : (
              media !== undefined &&
              media > 0 && (
                <span className={(p > media) === acquisto ? 'negativo' : 'positivo'}>
                  {p > media
                    ? t('{pct} sopra la media della regione', { pct: pct(p / media - 1) })
                    : t('{pct} sotto la media della regione', { pct: pct(1 - p / media) })}
                </span>
              )
            )}
          </div>
        </dd>

        {media !== undefined && media > 0 && (
          <>
            <dt>{t('Media della regione')}</dt>
            <dd>
              {formattaIsk(media)} <span className="tenue piccolo">({t('ultimi 30 giorni')})</span>
            </dd>
          </>
        )}

        <dt>{acquisto ? t('Venditore più economico qui') : t('Compratore migliore qui')}</dt>
        <dd>
          {controparte === undefined ? (
            <span className="tenue">{t('Leggo gli ordini di CCP…')}</span>
          ) : controparte === null ? (
            <span className="tenue">{acquisto ? t('Nessuno vende in questa stazione.') : t('Nessuno compra in questa stazione.')}</span>
          ) : (
            <>
              {formattaIsk(controparte.prezzo)} ·{' '}
              {t('{n} pezzi in stazione', { n: formattaNumero(controparte.pezzi) })}
            </>
          )}
        </dd>

        {concorrente !== null && (
          <>
            <dt>{acquisto ? t('Miglior acquisto degli altri') : t('Miglior vendita degli altri')}</dt>
            <dd>{formattaIsk(concorrente)}</dd>
          </>
        )}

        <dt>
          <label htmlFor={`${id}-quantita`} className={quantitaOk ? '' : 'da-correggere'}>
            {t('Quantità')} {!quantitaOk && <em>{t('da correggere')}</em>}
          </label>
        </dt>
        <dd>
          <div className="modulo-campo">
            <input
              id={`${id}-quantita`}
              inputMode="numeric"
              value={testoQuantita}
              aria-invalid={!quantitaOk || undefined}
              onChange={(e) => setTestoQuantita(e.target.value)}
            />
            <button
              disabled={!quantitaOk}
              onClick={() => copia(String(q), t('Quantità copiata: incollala nel campo Quantity con Ctrl+V'))}
            >
              {t('Copia')}
            </button>
          </div>
          {acquisto && <div className="piccolo tenue">{t('Minimo: lascia 1.')}</div>}
        </dd>

        <dt>
          <label htmlFor={`${id}-durata`}>{t('Durata')}</label>
        </dt>
        <dd>
          <select id={`${id}-durata`} value={giorni} onChange={(e) => setGiorni(Number(e.target.value))}>
            {DURATE.map((d) => (
              <option key={d.giorni} value={d.giorni}>
                {d.nome()}
              </option>
            ))}
          </select>{' '}
          <span className="piccolo tenue">{t('nel gioco: «{scelta}»', { scelta: NOME_GIOCO[giorni] })}</span>
        </dd>

        {acquisto && (
          <>
            <dt>{t('Raggio')}</dt>
            <dd>
              {t('Stazione')} <span className="piccolo tenue">{t('nel gioco: «{scelta}»', { scelta: 'Station' })}</span>
            </dd>
          </>
        )}

        <dt>{t('Commissione broker')}</dt>
        <dd>
          {lordo ? formattaIsk(commissione) : '—'}{' '}
          {lordo > 0 && commissione === ORDINE.commissioneMinima ? (
            <span className="piccolo tenue">({t('minimo')})</span>
          ) : (
            <span className="piccolo tenue">({pct(tasse.broker)})</span>
          )}
        </dd>

        {!acquisto && (
          <>
            <dt>{t('Tassa di vendita')}</dt>
            <dd>
              {lordo ? formattaIsk(tassaVendita) : '—'} <span className="piccolo tenue">({pct(tasse.vendita)}, {t('quando vendi')})</span>
            </dd>
          </>
        )}

        <dt className="modulo-totale">{acquisto ? t('Totale da pagare') : t('Incasso netto')}</dt>
        <dd className="modulo-totale">{lordo ? formattaIsk(totale) : '—'}</dd>
      </dl>

      {subito && controparte && (
        <p className="modulo-avviso" role="alert">
          ⚠{' '}
          {acquisto
            ? t('Con questo prezzo compri subito dal venditore a {prezzo}: non metti un ordine in attesa e il margine sparisce. Abbassa il prezzo.', {
                prezzo: formattaIsk(controparte.prezzo),
              })
            : t('Con questo prezzo vendi subito al compratore a {prezzo}: non metti un ordine in attesa e incassi meno. Alza il prezzo.', {
                prezzo: formattaIsk(controparte.prezzo),
              })}
        </p>
      )}
      {!subito && superato && (
        <p className="modulo-avviso" role="status">
          ⚠{' '}
          {acquisto
            ? t('Un altro compra già a {prezzo} o più: il tuo ordine non sarà il primo.', { prezzo: formattaIsk(concorrente!) })
            : t('Un altro vende già a {prezzo} o meno: il tuo ordine non sarà il primo.', { prezzo: formattaIsk(concorrente!) })}
        </p>
      )}
      {letto && (
        <p className="piccolo tenue">
          🟢 {t('Ordini letti da CCP alle {ora}.', { ora: letto.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) })}
        </p>
      )}

      <details className="modulo-passi">
        <summary>{t('Come si fa nel gioco')}</summary>
        <ol className="piccolo">
          <li>{t('Premi «Apri nel gioco» qui sotto: si apre il mercato dell’oggetto.')}</li>
          <li>
            {acquisto
              ? t('Premi «Place Buy Order» e poi «Advanced» in basso, per vedere tutte le righe.')
              : t('Nell’inventario, tasto destro sull’oggetto → «Sell This Item», poi «Advanced» in basso.')}
          </li>
          <li>{t('Copia il prezzo qui e incollalo nel campo del prezzo con Ctrl+V. Fai lo stesso con la quantità.')}</li>
          <li>{t('Scegli la durata «{scelta}» e controlla che il totale sia uguale a quello qui.', { scelta: NOME_GIOCO[giorni] })}</li>
          <li>{acquisto ? t('Premi «Buy».') : t('Premi «Sell».')}</li>
        </ol>
      </details>

      <div className="azioni">
        <button
          onClick={async () => {
            try {
              await apriNelGioco(typeId)
              avvisa(testoFinestraInviata())
            } catch (e) {
              avvisa((e as Error).message)
            }
          }}
        >
          {t('Apri nel gioco')}
        </button>
      </div>
      {messaggio && (
        <p className="messaggio" role="status">
          {messaggio}
        </p>
      )}
    </section>
  )
}
