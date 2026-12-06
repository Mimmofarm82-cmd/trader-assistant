// «Cosa ho imparato dai tuoi ordini»: per oggetto e stazione, quanti ordini osservati, da quanto
// tempo, quanti pezzi si sono riempiti e come cambia la stima rispetto all'ipotesi.
import { useEffect, useState } from 'react'
import { APPRENDIMENTO } from './config'
import type { Calibrazione } from './lib/apprendimento'
import { formattaData, formattaNumero } from './lib/esi'
import { nomiOggetti } from './lib/esporta'
import { locale, t } from './lib/lingua'
import { leggiCalibrazioni, leggiOsservazioni } from './lib/osservazioni'

const numero = (n: number, cifre = 1) => new Intl.NumberFormat(locale, { maximumFractionDigits: cifre }).format(n)
const percento = (n: number) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(n)

export const nomeAffidabilita = (a: Calibrazione['affidabilita']) =>
  a === 'alta' ? t('alta') : a === 'media' ? t('media') : t('bassa')

export default function Apprendimento({ attiva }: { attiva: boolean }) {
  const [righe, setRighe] = useState<Calibrazione[] | null>(null)
  const [inAttesa, setInAttesa] = useState(0)
  const [nomi, setNomi] = useState<Map<number, string>>(new Map())

  useEffect(() => {
    if (!attiva) return
    const c = [...leggiCalibrazioni().values()].sort((a, b) => b.giorni - a.giorni)
    setRighe(c)
    setInAttesa(Object.values(leggiOsservazioni()).filter((o) => o.stato === 'in-attesa').length)
    if (c.length) nomiOggetti(c.map((x) => x.typeId)).then(setNomi).catch(() => undefined)
  }, [attiva])

  const a = APPRENDIMENTO
  return (
    <div className="pannello blocco apprendimento">
      <h3>{t('Cosa ho imparato dai tuoi ordini')}</h3>
      <p className="tenue piccolo">
        {t('A ogni controllo degli ordini ricordo quanti pezzi si sono riempiti e in quanto tempo, anche per gli ordini ancora aperti, annullati o scaduti. Con dati sufficienti correggo la quota personale delle occasioni future di quell\'oggetto in quella stazione; le previsioni già salvate non cambiano.')}
      </p>
      <ul className="piccolo voci-conto">
        <li>
          {t('Affidabilità alta: almeno {o} ordini e {g} giorni di esposizione. Media: almeno {o2} ordini e {g2} giorni. Con affidabilità bassa uso solo le ipotesi.', {
            o: a.alta.ordini,
            g: a.alta.giorni,
            o2: a.media.ordini,
            g2: a.media.giorni,
          })}
        </li>
        <li>
          {t('Peso dei tuoi dati = giorni / (giorni + {k}): con pochi giorni la stima resta vicina all\'ipotesi. La correzione resta fra ×{min} e ×{max}. Valori provvisori.', {
            k: a.giorniFiducia,
            min: numero(a.fattoreMinimo),
            max: numero(a.fattoreMassimo),
          })}
        </li>
        <li className="tenue">
          {t('Osservo solo mentre il programma è aperto: un ordine finito mentre eri via lo chiudo all\'ultima compravendita salvata, altrimenti quando me ne accorgo, quindi la stima resta prudente.')}
        </li>
        {inAttesa > 0 && <li>{t('{n} ordini spariti in attesa di conferma dallo storico di CCP: non li uso ancora.', { n: inAttesa })}</li>}
      </ul>
      {righe && righe.length === 0 && (
        <p className="tenue">{t('Ancora nessun ordine osservato: apri la scheda Ordini ogni tanto e i dati arriveranno.')}</p>
      )}
      {righe && righe.length > 0 && (
        <div className="tabella-scorre">
          <table className="tabella-minerale">
            <thead>
              <tr>
                <th scope="col">{t('Oggetto')}</th>
                <th scope="col">{t('Ordini (chiusi, annullati)')}</th>
                <th scope="col">{t('Giorni osservati')}</th>
                <th scope="col">{t('Pezzi riempiti al giorno')}</th>
                <th scope="col">{t('Quota tua: osservata / ipotesi')}</th>
                <th scope="col">{t('Correzione usata')}</th>
                <th scope="col">{t('Affidabilità')}</th>
                <th scope="col">{t('Ultima osservazione')}</th>
              </tr>
            </thead>
            <tbody>
              {righe.map((c) => (
                <tr key={`${c.typeId}:${c.luogoId}`}>
                  <th scope="row">{nomi.get(c.typeId) ?? t('Oggetto {id}', { id: c.typeId })}</th>
                  <td>
                    {formattaNumero(c.ordini)} ({formattaNumero(c.chiusi)}, {formattaNumero(c.annullati)})
                  </td>
                  <td>{numero(c.giorni)}</td>
                  <td>{numero(c.ritmo)}</td>
                  <td>
                    {c.quotaOsservata === null ? '—' : percento(c.quotaOsservata)} / {percento(c.quotaIpotesi)}
                  </td>
                  <td>{c.affidabilita === 'bassa' ? t('nessuna (pochi dati)') : '×' + numero(c.fattore, 2)}</td>
                  <td>{nomeAffidabilita(c.affidabilita)}</td>
                  <td>{formattaData(new Date(c.ultima).toISOString())}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
