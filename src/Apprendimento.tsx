// «Cosa ho imparato dai tuoi ordini»: per oggetto, stazione e lato (acquisti e vendite separati),
// quanti ordini osservati, da quanto tempo, quanti pezzi si sono riempiti e come cambia la stima.
// Gli ordini spariti senza prova sono contati a parte: non migliorano le stime.
import { useEffect, useState } from 'react'
import { APPRENDIMENTO } from './config'
import { chiaveCalibrazione, type Calibrazione } from './lib/apprendimento'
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
  const [ipotesi, setIpotesi] = useState(0)
  const [nonVerificabili, setNonVerificabili] = useState(0)
  const [nomi, setNomi] = useState<Map<number, string>>(new Map())

  useEffect(() => {
    if (!attiva) return
    const c = [...leggiCalibrazioni().values()].sort(
      (a, b) => a.typeId - b.typeId || a.luogoId - b.luogoId || Number(b.acquisto) - Number(a.acquisto),
    )
    setRighe(c)
    const oss = Object.values(leggiOsservazioni())
    setInAttesa(oss.filter((o) => o.stato === 'in-attesa').length)
    setIpotesi(oss.filter((o) => o.stato === 'completato-ipotesi').length)
    setNonVerificabili(oss.filter((o) => o.stato === 'non-verificabile').length)
    if (c.length) nomiOggetti(c.map((x) => x.typeId)).then(setNomi).catch(() => undefined)
  }, [attiva])

  const a = APPRENDIMENTO
  return (
    <div className="pannello blocco apprendimento">
      <h3>{t('Cosa ho imparato dai tuoi ordini')}</h3>
      <p className="tenue piccolo">
                {t('A ogni controllo degli ordini ricordo quanti pezzi si sono riempiti e in quanto tempo, anche per gli ordini ancora aperti, annullati o scaduti. Con dati sufficienti correggo la quota personale delle occasioni future di quell\'oggetto in quella stazione, separatamente per acquisti e vendite; le previsioni già salvate non cambiano.')}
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
          {t('Osservo solo mentre il programma è aperto: un ordine finito mentre eri via lo chiudo alla data delle transazioni che lo dimostrano, altrimenti quando me ne accorgo, quindi la stima resta prudente.')}
        </li>
        <li className="tenue">
          {t('Un ordine sparito è «completato» solo se lo confermano lo storico di CCP o le tue transazioni (quantità e numero, ognuna attribuita a un solo ordine). Altrimenti di quell\'ordine uso solo i pezzi che ho visto riempirsi mentre era aperto.')}
        </li>
        {inAttesa > 0 && <li>{t('{n} ordini spariti in attesa di conferma dallo storico di CCP: non li uso ancora.', { n: inAttesa })}</li>}
        {ipotesi > 0 && (
          <li>
            {t('{n} ordini spariti e assenti dallo storico: probabilmente completati, ma i pezzi non sono dimostrati e non migliorano le stime.', { n: ipotesi })}
          </li>
        )}
        {nonVerificabili > 0 && (
          <li>
            {t('{n} ordini spariti mentre eri via da troppo tempo: lo storico di CCP non arriva fin lì, quindi l\'esito non è verificabile e non migliora le stime.', { n: nonVerificabili })}
          </li>
        )}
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
                <th scope="col">{t('Lato')}</th>
                <th scope="col">{t('Ordini (chiusi, annullati)')}</th>
                <th scope="col">{t('Esiti incerti')}</th>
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
                <tr key={chiaveCalibrazione(c.typeId, c.luogoId, c.acquisto)}>
                  <th scope="row">{nomi.get(c.typeId) ?? t('Oggetto {id}', { id: c.typeId })}</th>
                  <td>{c.acquisto ? t('Acquisti') : t('Vendite')}</td>
                  <td>
                    {formattaNumero(c.ordini)} ({formattaNumero(c.chiusi)}, {formattaNumero(c.annullati)})
                  </td>
                  <td>{formattaNumero(c.incerti)}</td>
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
