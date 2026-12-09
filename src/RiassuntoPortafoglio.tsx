// In Inizio, sotto il saldo: quanto hai guadagnato, quanto hai da vendere e quanto da comprare.
// Profitto dallo storico salvato (si ricalcola a ogni lettura), ordini dall'ultimo controllo di
// «I miei ordini»: nessuna richiesta in più a CCP oltre a quelle che il programma fa già.
import { useEffect, useMemo, useState } from 'react'
import { formattaIsk, formattaNumero } from './lib/esi'
import { cambiaImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'
import { riassunto, useMieiOrdini } from './lib/mieiOrdini'
import { costruisciLotti } from './lib/lotti'
import { leggiOrigini } from './lib/origini'
import { aggiornaStorico, storicoPerConti } from './lib/profitti'
import { useRevisione } from './lib/revisione'
import { profittoPeriodo } from './lib/riassuntoProfitto'

const PERIODI = [
  { giorni: 1, nome: () => t('24 ore') },
  { giorni: 7, nome: () => t('7 giorni') },
  { giorni: 30, nome: () => t('30 giorni') },
]

export default function RiassuntoPortafoglio({ characterId }: { characterId: number }) {
  const rev = useRevisione()
  const ultimi = useMieiOrdini()
  const [periodo, setPeriodo] = useState(0)

  // Lo storico di solito lo legge già il controllo degli ordini; se non è ancora stato letto lo chiedo
  // io (la lettura è condivisa e messa in cache per un minuto)
  useEffect(() => {
    if (rev.storico === null) aggiornaStorico(characterId).catch(() => undefined)
  }, [characterId, rev.storico])

  const profitti = useMemo(() => {
    const { transazioni: tr, registro: reg } = storicoPerConti(characterId)
    // Stesso registro FIFO della pagina Profitti, calcolato una volta per i tre periodi
    const c = costruisciLotti(tr, reg, leggiOrigini())
    const ora = Date.now()
    return PERIODI.map((p) => profittoPeriodo(tr, reg, new Date(ora - p.giorni * 86_400_000).toISOString(), c))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev.storico, characterId])

  const p = profitti[periodo]
  const incompleto = rev.storicoCompleto === false
  const vendita = ultimi ? riassunto(ultimi.ordini, false) : null
  const acquisto = ultimi ? riassunto(ultimi.ordini, true) : null
  const segno = (n: number) => (n > 0 ? 'positivo' : n < 0 ? 'negativo' : '')

  return (
    <div className="riassunto-portafoglio">
      <div className="riassunto-voce">
        <div className="etichetta">
          <span aria-hidden="true">💰</span> {t('Profitto netto')}
          {incompleto && <em className="da-correggere"> · {t('incompleto')}</em>}
        </div>
        <div className={`riassunto-valore ${segno(p.netto)}`}>
          {rev.storico === null && p.vendite === 0 ? '…' : (p.netto > 0 ? '+' : '') + formattaIsk(p.netto)}
        </div>
        <div className="riassunto-periodi" role="group" aria-label={t('Periodo')}>
          {PERIODI.map((x, i) => (
            <button key={x.giorni} className={i === periodo ? 'attiva' : ''} aria-pressed={i === periodo} onClick={() => setPeriodo(i)}>
              {x.nome()}
            </button>
          ))}
        </div>
        <div className="tenue piccolo">
          {p.vendite === 0
            ? t('Nessuna vendita nel periodo')
            : p.vendite === 1
              ? t('1 vendita')
              : t('{n} vendite', { n: formattaNumero(p.vendite) })}
          {p.senzaCosto > 0 && ' · ' + t('{n} con pezzi senza prezzo d’acquisto: quei pezzi non sono contati', { n: p.senzaCosto })}
          {' · '}
          <button className="collegamento" onClick={() => cambiaImpostazioni({ gruppo: 'risultati', schedaRisultati: 'profitti' })}>
            {t('Dettagli')}
          </button>
        </div>
      </div>

      {[
        { r: vendita, acq: false, icona: '📤', titolo: t('Da vendere'), pezzi: (r: NonNullable<typeof vendita>) => r.pezziTotali - r.pezziFatti },
        { r: acquisto, acq: true, icona: '📥', titolo: t('Da acquistare'), pezzi: (r: NonNullable<typeof vendita>) => r.pezziTotali - r.pezziFatti },
      ].map(({ r, acq, icona, titolo, pezzi }) => (
        <button
          key={titolo}
          className={`riassunto-voce riassunto-ordini ${acq ? 'lato-acquisto' : 'lato-vendita'}`}
          onClick={() => cambiaImpostazioni({ gruppo: 'ordini', schedaOrdini: 'ordini', filtroOrdini: acq ? 'acquisto' : 'vendita' })}
        >
          <span className="etichetta">
            <span aria-hidden="true">{icona}</span> {titolo}
          </span>
          <span className="riassunto-valore isk-colore">{r ? formattaIsk(r.isk) : '…'}</span>
          <span className="tenue piccolo">
            {!r
              ? t('Carico i tuoi ordini…')
              : r.quanti === 0
                ? acq
                  ? t('Nessun ordine d’acquisto aperto')
                  : t('Nessun ordine di vendita aperto')
                : t('{pezzi} pezzi in {ordini}', {
                    pezzi: formattaNumero(pezzi(r)),
                    ordini: r.quanti === 1 ? t('1 ordine') : t('{n} ordini', { n: r.quanti }),
                  })}
          </span>
        </button>
      ))}
    </div>
  )
}
