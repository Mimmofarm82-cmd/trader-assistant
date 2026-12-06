// «Modifica oppure aspetta?» sulla scheda di un ordine superato: confronta il costo della modifica
// con il vantaggio AGGIUNTIVO stimato (soldi liberi prima), non con tutto il profitto del lotto.
// Non modifica niente: la modifica la fai tu nel gioco.
import { useEffect, useMemo, useState } from 'react'
import { LOGICA_TRADING, MODIFICA_TRADING } from './config'
import { modificaOAspetta } from './lib/capitale'
import { formattaIsk, formattaNumero } from './lib/esi'
import { locale, t } from './lib/lingua'
import { costoReinserimento } from './lib/logicaTrading'
import { costruisciLotti } from './lib/lotti'
import type { OrdineAnalizzato } from './lib/mercato'
import { prezzoSotto } from './lib/prezzi'
import { transazioniSalvate } from './lib/profitti'
import { tasseDelPersonaggio, type Tasse } from './lib/tasse'
import { testoTempo } from './lib/velocita'

const tasseCache = new Map<string, Promise<Tasse>>()
function tassePer(characterId: number, luogo: number): Promise<Tasse> {
  const k = `${characterId}:${luogo}`
  let p = tasseCache.get(k)
  if (!p) {
    p = tasseDelPersonaggio(characterId, luogo)
    tasseCache.set(k, p)
    p.catch(() => tasseCache.delete(k))
  }
  return p
}

// Costo medio dei pezzi ancora da vendere, per oggetto (lotti FIFO), ricalcolato solo se lo storico cambia
let costiCache: { n: number; costi: Map<number, number> } | null = null
function costiResidui(): Map<number, number> {
  const tr = transazioniSalvate()
  if (costiCache && costiCache.n === tr.length) return costiCache.costi
  const somma = new Map<number, { isk: number; pz: number }>()
  for (const l of costruisciLotti(tr, []).lotti)
    if (l.origine === 'trading' && l.quantitaResidua > 0 && l.costoResiduo !== null) {
      const s = somma.get(l.typeId) ?? { isk: 0, pz: 0 }
      s.isk += l.costoResiduo
      s.pz += l.quantitaResidua
      somma.set(l.typeId, s)
    }
  const costi = new Map([...somma].map(([id, s]) => [id, s.isk / s.pz]))
  costiCache = { n: tr.length, costi }
  return costi
}

const percento = (n: number) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(n)

export default function ModificaOAspetta({ o, characterId }: { o: OrdineAnalizzato; characterId: number }) {
  const [tasse, setTasse] = useState<Tasse | null>(null)
  const [errore, setErrore] = useState(false)

  useEffect(() => {
    let vivo = true
    tassePer(characterId, o.luogoId)
      .then((x) => vivo && setTasse(x))
      .catch(() => vivo && setErrore(true))
    return () => {
      vivo = false
    }
  }, [characterId, o.luogoId])

  const esito = useMemo(() => {
    if (!tasse || o.prezzoConsigliato === null || o.rimanenti <= 0) return null
    let costo: number
    try {
      costo = costoReinserimento(
      o.prezzo,
      o.prezzoConsigliato,
      o.rimanenti,
      tasse.broker,
      LOGICA_TRADING.scontoReinserimento,
      LOGICA_TRADING.commissioneMinima,
      )
    } catch {
      return null
    }
    return modificaOAspetta({
      acquisto: o.acquisto,
      prezzo: o.prezzo,
      nuovoPrezzo: o.prezzoConsigliato,
      rimanenti: o.rimanenti,
      costoModifica: costo,
      giorniAttesa: o.riempimentoGiorni,
      giorniDopo: o.riempimentoDopoModifica,
      prezzoSubito: o.prezzoSubito,
      tassaVendita: tasse.vendita,
      costoUnitario: o.acquisto ? null : (costiResidui().get(o.typeId) ?? null),
      venditaPrevista: o.acquisto && o.prezzoSubito !== null ? prezzoSotto(o.prezzoSubito) : null,
      rendimentoGiornaliero: MODIFICA_TRADING.rendimentoGiornaliero,
      margineSicurezza: MODIFICA_TRADING.margineSicurezza,
    })
  }, [tasse, o])

  if (o.prezzoConsigliato === null) return null
  if (errore) return <p className="tenue piccolo">{t('Modifica oppure aspetta: non riesco a leggere le tue tasse, riprova più tardi.')}</p>
  if (!esito) return null

  const titolo =
    esito.decisione === 'modifica'
      ? t('Conviene modificare')
      : esito.decisione === 'aspetta'
        ? t('Meglio aspettare')
        : t('Modifica oppure aspetta: dati insufficienti')

  return (
    <details className={`modifica-aspetta ${esito.decisione}`}>
      <summary className="piccolo">
        {esito.decisione === 'modifica' ? '✏️' : esito.decisione === 'aspetta' ? '⏳' : '❔'} <b>{titolo}</b>
        {esito.vantaggio !== null && (
          <>
            {' · '}
            {t('cambiare costa {costo}; il vantaggio aggiuntivo stimato è {vantaggio}', {
              costo: formattaIsk(esito.costo),
              vantaggio: formattaIsk(esito.vantaggio),
            })}
          </>
        )}
      </summary>
      <ul className="piccolo voci-conto">
        <li>
          {t('Nuovo prezzo valido: {prezzo} (un passo di prezzo del gioco oltre il concorrente).', { prezzo: formattaIsk(o.prezzoConsigliato) })}
        </li>
        <li>
          {t('Costo della modifica: {costo}, calcolato sui {n} pezzi rimasti con la tua commissione broker del {broker}.', {
            costo: formattaIsk(esito.costo),
            n: formattaNumero(o.rimanenti),
            broker: percento(tasse!.broker),
          })}
        </li>
        {o.acquisto && (
          <li>
            {t('ISK in più bloccati nell\'ordine (escrow): {isk}.', { isk: formattaIsk(esito.variazioneEscrow) })}
          </li>
        )}
        {esito.incrocia && (
          <li className="negativo">
            {o.acquisto
              ? t('A questo prezzo compreresti subito dai venditori in stazione: non resta un ordine in attesa.')
              : t('A questo prezzo venderesti subito ai compratori in stazione: non resta un ordine in attesa.')}
          </li>
        )}
        {esito.vantaggio !== null ? (
          <li>
            {t('Vantaggio aggiuntivo stimato: i soldi tornano liberi {giorni} prima ({prima} invece di {dopo}), valutati al rendimento ipotizzato del {resa} al giorno, meno quello che perdi sul prezzo ({perdita}).', {
              giorni: testoTempo(esito.giorniRisparmiati ?? 0),
              prima: testoTempo(o.riempimentoDopoModifica ?? 0),
              dopo: testoTempo(o.riempimentoGiorni ?? 0),
              resa: percento(MODIFICA_TRADING.rendimentoGiornaliero),
              perdita: formattaIsk(esito.perditaPrezzo),
            })}
          </li>
        ) : (
          <li>{t('Non ho abbastanza dati sulle vendite di questo oggetto per stimare quanto tempo faresti risparmiare.')}</li>
        )}
        <li>
          {esito.profittoResiduo !== null
            ? t('Profitto sui pezzi rimasti dopo la modifica e il suo costo: {isk}.', { isk: formattaIsk(esito.profittoResiduo) })
            : o.acquisto
              ? t('Profitto sui pezzi rimasti: non stimabile, nessun venditore in stazione.')
              : t('Profitto sui pezzi rimasti: costo d\'acquisto non noto.')}
        </li>
        <li className="tenue">
          {t('Il rendimento al giorno e il margine di sicurezza ({margine}×) sono valori provvisori. La modifica la fai tu nel gioco.', {
            margine: new Intl.NumberFormat(locale).format(MODIFICA_TRADING.margineSicurezza),
          })}
        </li>
      </ul>
    </details>
  )
}
