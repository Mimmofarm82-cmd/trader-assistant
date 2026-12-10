import type { DecisioneMotore } from './lib/motoreOccasioni'
import { formattaIsk, formattaNumero } from './lib/esi'
import { locale, t } from './lib/lingua'
import { testoTempo } from './lib/velocita'
import './MotoreOccasioni.css'

export default function DettaglioMotore({decisione:d}:{decisione:DecisioneMotore}) {
  const l=d.lotto
  if(!l)return null
  return <section className="esito-motore" aria-label={t('Valutazione del motore')}>
    <div className="scenari-motore">
      <div><span>{t('Prudente: lento + ribasso')}</span><strong>{formattaIsk(l.alGiorno.prudente)}</strong><small>{t('ISK al giorno, scenario')}</small></div>
      <div><span>{t('Riferimento')}</span><strong>{formattaIsk(l.alGiorno.riferimento)}</strong><small>{t('ISK al giorno, scenario')}</small></div>
      <div><span>{t('Favorevole: flusso più rapido')}</span><strong>{formattaIsk(l.alGiorno.favorevole)}</strong><small>{t('ISK al giorno, scenario')}</small></div>
    </div>
    {typeof d.scambiRegione==='number'&&<p className="piccolo">{t('Si scambia circa {n} volte al giorno nella regione.',{n:formattaNumero(Math.round(d.scambiRegione))})}{' '}
      {d.lati&&t('Negli ultimi 7 giorni circa il {a}% dei pezzi è stato venduto agli ordini di acquisto (come il tuo) e il {v}% comprato dagli ordini di vendita.',
        {a:Math.round(d.lati.acquisto*100),v:Math.round(d.lati.vendita*100)})}{' '}
      {d.raggiunti&&(Math.min(d.raggiunti.acquisto,d.raggiunti.vendita)>=d.raggiunti.giorni
        ?t('In tutti gli ultimi {g} giorni di scambi si è scambiato vicino ai tuoi prezzi di acquisto e di vendita.',{g:d.raggiunti.giorni})
        :t('Su {g} giorni di scambi si è scambiato vicino al tuo prezzo di acquisto in {a} e vicino a quello di vendita in {v}: i tempi ne tengono conto.',
          {g:d.raggiunti.giorni,a:d.raggiunti.acquisto,v:d.raggiunti.vendita}))}</p>}
    <p className="piccolo">{t('Fiducia nei tempi: {fiducia}. Rientro ipotizzato: {rapido} – {lento}.',{
      fiducia:d.fiducia==='alta'?t('alta'):d.fiducia==='media'?t('media'):t('bassa'),rapido:testoTempo(l.giorni.rapido),lento:testoTempo(l.giorni.lento)})}</p>
    <details>
      <summary>{t('Perché questo risultato? Dati, ipotesi e costi')}</summary>
      <p className="piccolo">{t('Scambi regionali: {n} pezzi al giorno. Non sono vendite osservate nella stazione né tuoi riempimenti.',{n:formattaNumero(d.volumeRegione)})}</p>
      <p className="piccolo">{t('Acquisti: {acquisto}. Vendite: {vendita}.',{
        acquisto:d.origineFlussi.acquisto==='calibrato'?t('ipotesi calibrata sui tuoi ordini'):t('ipotesi iniziale'),
        vendita:d.origineFlussi.vendita==='calibrato'?t('ipotesi calibrata sui tuoi ordini'):t('ipotesi iniziale')})}</p>
      <p className="piccolo">{t('Le bande sono scenari di sensibilità, non percentuali di successo né intervalli statistici. Anche lo scenario prudente può risultare troppo ottimista.')}</p>
      <dl className="costi-motore">
        <dt>{t('Pezzi del lotto')}</dt><dd>{formattaNumero(l.quantita)}</dd>
        <dt>{t('Incasso della vendita, dopo i ribassi previsti')}</dt><dd>{formattaIsk(l.costi.venditaLorda)}</dd>
        <dt>{t('Costo della merce, dopo i rialzi previsti')}</dt><dd>{formattaIsk(l.costi.acquisto)}</dd>
        <dt>{t('Broker di acquisto e vendita')}</dt><dd>{formattaIsk(l.costi.brokerAcquisto+l.costi.brokerVendita)}</dd>
        <dt>{t('Accantonamento per modifiche')}</dt><dd>{formattaIsk(l.costi.reinserimenti)}</dd>
        <dt>{t('Tassa di vendita')}</dt><dd>{formattaIsk(l.costi.tassaVendita)}</dd>
        <dt>{t('Utile del giro, riferimento')}</dt><dd>{formattaIsk(l.costi.netto)}</dd>
        <dt>{t('Utile del giro dopo il ribasso di prova')}</dt><dd>{formattaIsk(l.stress.netto)}</dd>
      </dl>
      <p className="piccolo">{t('Prezzi verificati alle {ora}. Importi e tempi valgono per questa quantità; il piano del capitale ricalcola ogni lotto.',{ora:new Date(d.input.dati.oraPrezzi).toLocaleTimeString(locale)})}</p>
    </details>
  </section>
}
