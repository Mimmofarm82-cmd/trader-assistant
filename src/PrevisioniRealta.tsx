import { useEffect, useState } from 'react'
import { formattaData, formattaIsk } from './lib/esi'
import { caricaConfronto, type Confronto } from './lib/confronto'
import { locale, t } from './lib/lingua'

const percentuale = (n: number) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(n)

function giudizio(q: number): { testo: string; classe: string } {
  if (q >= 1.3) return { testo: t('Le stime sono prudenti: guadagni più del previsto.'), classe: 'positivo' }
  if (q >= 0.8) return { testo: t('Le stime sono affidabili.'), classe: 'positivo' }
  if (q >= 0.5) return { testo: t('Le stime sono un po’ ottimiste: conta su circa {q} del profitto atteso.', { q: percentuale(q) }), classe: '' }
  if (q > 0) return { testo: t('Le stime sono troppo ottimiste: conta su circa {q} del profitto atteso.', { q: percentuale(q) }), classe: 'negativo' }
  return { testo: t('Finora su queste occasioni non hai guadagnato: controlla i prezzi più spesso e scegli lo stile Prudente.'), classe: 'negativo' }
}

export default function PrevisioniRealta({ characterId, attiva }: { characterId: number; attiva: boolean }) {
  const [c, setC] = useState<Confronto | null>(null)
  const [errore, setErrore] = useState<string | null>(null)

  useEffect(() => {
    if (attiva) caricaConfronto(characterId).then(setC).catch((e: Error) => setErrore(e.message))
  }, [characterId, attiva])

  const g = c?.quota !== null && c?.quota !== undefined ? giudizio(c.quota) : null
  return (
    <div className="pannello blocco">
      <h3>{t('Previsioni contro realtà')}</h3>
      <p className="tenue piccolo">
        {t(
          'Ogni volta che copi il prezzo d’acquisto di un’occasione, il programma ricorda il profitto atteso. Qui lo confronto con quanto hai guadagnato davvero con quell’oggetto nei 7 giorni dopo, tasse e commissioni stimate tolte.',
        )}
      </p>
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {!c && !errore && <p className="tenue">{t('Calcolo…')}</p>}
      {c && c.righe.length === 0 && (
        <p className="tenue">{t('Ancora nessuna previsione: copia il prezzo d’acquisto di un’occasione nella scheda «Occasioni in stazione» e compra.')}</p>
      )}
      {c && c.righe.length > 0 && (
        <>
          {c.confrontate > 0 && g ? (
            <>
              <div className="riepilogo">
                <div className="riquadro">
                  <div className="etichetta">{t('Previsto')}</div>
                  <div className="valore">{formattaIsk(c.previsto)}</div>
                </div>
                <div className="riquadro">
                  <div className="etichetta">{t('Guadagnato davvero')}</div>
                  <div className={`valore ${c.reale >= 0 ? 'positivo' : 'negativo'}`}>{formattaIsk(c.reale)}</div>
                </div>
                <div className="riquadro">
                  <div className="etichetta">{t('Realtà su previsto')}</div>
                  <div className="valore">{percentuale(c.quota!)}</div>
                </div>
              </div>
              <p className={g.classe}>
                <b>{g.testo}</b>{' '}
                <span className="tenue piccolo">{t('Su {n} occasioni confrontate.', { n: c.confrontate })}</span>
              </p>
              {c.confrontate < 5 && <p className="tenue piccolo">{t('Sono ancora poche: il giudizio diventa affidabile dopo una decina.')}</p>}
            </>
          ) : (
            <p className="tenue">{t('Nessuna occasione ancora da confrontare: serve almeno un giorno dopo l’acquisto.')}</p>
          )}
          <ul className="elenco coda-skill">
            {c.righe.slice(0, 15).map((r) => (
              <li key={`${r.p.typeId}:${r.p.quando}`}>
                <span>
                  {r.p.nome} <span className="tenue piccolo">{formattaData(new Date(r.p.quando).toISOString())}</span>
                </span>
                <span className="piccolo">
                  {r.esito === 'confrontata' ? (
                    <>
                      {t('previsto {p}', { p: formattaIsk(r.previsto) })} ·{' '}
                      <span className={r.reale >= 0 ? 'positivo' : 'negativo'}>{t('reale {r}', { r: formattaIsk(r.reale) })}</span>
                    </>
                  ) : r.esito === 'in corso' ? (
                    <span className="tenue">{t('in corso')}</span>
                  ) : (
                    <span className="tenue">{t('non comprato')}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
