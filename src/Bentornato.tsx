import { useEffect, useState } from 'react'
import { formattaBreve as breve, formattaNumero } from './lib/esi'
import { cambiaImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'
import { caricaRiepilogo, type Riepilogo } from './lib/visita'

const CHIUSO = 'ta.bentornato-chiuso' // sessionStorage: riepilogo già letto in questa apertura
const tra = (ore: number) => (ore < 1 ? t('meno di un’ora') : Math.round(ore) === 1 ? t('1 ora') : t('{n} ore', { n: Math.round(ore) }))
const conSegno = (n: number) => (n > 0 ? '+' : '') + breve(n)

function daQuanto(ms: number): string {
  const ore = (Date.now() - ms) / 3_600_000
  if (ore < 24) return t('{n} ore fa', { n: Math.max(1, Math.round(ore)) })
  const giorni = Math.round(ore / 24)
  return giorni === 1 ? t('ieri') : t('{n} giorni fa', { n: giorni })
}

/** Riepilogo di cosa è successo dall'ultima visita; si chiude e non torna fino alla prossima apertura. */
export default function Bentornato({ characterId, daFare }: { characterId: number; daFare: number }) {
  const [r, setR] = useState<Riepilogo | null>(null)
  const [chiuso, setChiuso] = useState(false)

  useEffect(() => {
    caricaRiepilogo(characterId)
      .then((x) => {
        if (x && sessionStorage.getItem(CHIUSO) !== String(x.da)) setR(x)
      })
      .catch(() => {}) // è solo un riepilogo: se CCP non risponde non lo mostro
  }, [characterId])

  if (!r || chiuso) return null
  const niente = r.vendite === 0 && r.acquisti === 0 && r.chiusi === 0 && r.mossi === 0
  const chiudi = () => {
    sessionStorage.setItem(CHIUSO, String(r.da))
    setChiuso(true)
  }
  return (
    <section className="pannello bentornato" aria-labelledby="bentornato-titolo">
      <div className="ordini-testata">
        <h2 id="bentornato-titolo">
          👋 {t('Bentornato!')}{' '}
          <span className="tenue piccolo">
            {t('Dall’ultima visita ({quando}, {data})', {
              quando: daQuanto(r.da),
              data: new Date(r.da).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }),
            })}
          </span>
        </h2>
        <button onClick={chiudi}>{t('Chiudi')}</button>
      </div>

      {niente ? (
        <p className="tenue">{t('Nessuna vendita e nessun ordine mosso nel frattempo.')}</p>
      ) : (
        <div className="riepilogo">
          <div className="riquadro">
            <div className="etichetta">{t('Venduto')}</div>
            <div className="valore">{breve(r.incasso)} ISK</div>
            <div className="tenue piccolo">{t('{n} pezzi', { n: formattaNumero(r.vendite) })}</div>
          </div>
          <div className="riquadro">
            <div className="etichetta">{t('Guadagno sulle vendite')}</div>
            <div className={`valore ${r.guadagno >= 0 ? 'positivo' : 'negativo'}`}>{conSegno(r.guadagno)} ISK</div>
            <div className="tenue piccolo">{t('prima di tasse e commissioni')}</div>
          </div>
          <div className="riquadro">
            <div className="etichetta">{t('Portafoglio')}</div>
            <div className={`valore ${r.saldo >= 0 ? 'positivo' : 'negativo'}`}>{conSegno(r.saldo)} ISK</div>
            <div className="tenue piccolo">{t('comprato per {isk} ISK', { isk: breve(r.acquisti) })}</div>
          </div>
          <div className="riquadro">
            <div className="etichetta">{t('Ordini')}</div>
            <div className="valore">{formattaNumero(r.chiusi)}</div>
            <div className="tenue piccolo">{t('chiusi, {n} riempiti in parte', { n: r.mossi })}</div>
          </div>
        </div>
      )}

      <ul className="elenco bentornato-cose">
        {r.migliore && <li>🏆 {t('Il migliore: {nome}, {isk} ISK', { nome: r.migliore.nome, isk: conSegno(r.migliore.guadagno) })}</li>}
        {daFare > 0 && (
          <li>
            ⚠ {t('Ordini superati da sistemare: {n}.', { n: daFare })}{' '}
            <button
              className="collegamento"
              onClick={() => {
                cambiaImpostazioni({ gruppo: 'ordini', schedaOrdini: 'ordini' })
                chiudi()
              }}
            >
              {t('Vai agli ordini')}
            </button>
          </li>
        )}
        {r.inScadenza.map((s, i) => (
          <li key={i}>
            ⏳{' '}
            {s.acquisto
              ? t('L’ordine di acquisto di {nome} scade tra {tempo}.', { nome: s.nome, tempo: tra(s.ore) })
              : t('L’ordine di vendita di {nome} scade tra {tempo}.', { nome: s.nome, tempo: tra(s.ore) })}
          </li>
        ))}
      </ul>
    </section>
  )
}
