// Fixture SOLO DI TEST: non è una pagina della PWA e non entra nel build di produzione.
import { createRoot } from 'react-dom/client'
import { Scheda } from '../src/Occasioni'
import { LOGICA_TRADING, HUB } from '../src/config'
import { valutaTrading } from '../src/lib/logicaTrading'
import { calcolaPunteggio } from '../src/lib/punteggio'
import type { Occasione } from '../src/lib/occasioni'
import '../src/index.css'
import '../src/App.css'

const ora = Date.now()
const oggi = Math.floor(ora / 86_400_000) * 86_400_000
const storia = Array.from({ length: 60 }, (_, i) => ({
  data: new Date(oggi - (60 - i) * 86_400_000).toISOString().slice(0, 10),
  media: 120000, alto: 150000, basso: 90000, volume: 10000,
}))
const tasse = { broker: .02, vendita: .05, accounting: 3, brokerRelations: 3, standing: null }
const v = valutaTrading({ acquisto: 100000, vendita: 150000, budget: 10000000,
  tasse, storia, prezziConfermati: true, oraPrezzi: ora, ora }, LOGICA_TRADING)
if (!v.costi) throw new Error('Fixture senza valutazione')
const misure = { profittoStimato: v.profittoGiornaliero, pezziAlGiorno: v.quantita / v.giorniGiro,
  investimento: v.costi.capitaleNecessario, prezzoAcquisto: 100000, prezzoVendita: 150000,
  massimo30: 150000, minimo30: 90000, altoTipico: 150000, variazione7: 0, instabilita: 0,
  giorniDiMerce: 2, cambiUltimaOra: 0 }
const o: Occasione = { typeId: 34, nome: 'Oggetto dimostrativo — dati simulati',
  prezzoAcquisto: 100000, prezzoVendita: 150000, guadagnoUnitario: v.costi.netto / v.quantita,
  margine: v.costi.rendimento, volumeGiornaliero: 10000, pezziAlGiorno: v.quantita,
  profittoGiornaliero: v.profittoGiornaliero, investimento: v.costi.capitaleNecessario,
  concorrentiAcquisto: 3, concorrentiVendita: 3, merceInVendita: 20000,
  prezzoSubitoAcquisto: 150100, prezzoSubitoVendita: 99900,
  quotaAcquisti: .5, storia, media30: 120000, variazione7: 0, segnali: [], rischio: 'basso',
  misure, profittoAtteso: 0, fattori: [], prezzi: { fonte: 'ccp', ora, esche: 0 },
  valutazioneTrading: v, tariffeTrading: tasse, categoriaTrading: 'Ship Equipment' }
const punteggio = calcolaPunteggio(misure)
createRoot(document.getElementById('root')!).render(<main style={{ maxWidth: 1050, margin: 'auto', padding: 16 }}>
  <h1>Trader Assistant — verifica locale</h1><p>Dati simulati: nessun ordine nel gioco.</p>
  <ol className="occasioni"><Scheda o={o} p={punteggio} obiettivo="profitto" posizione={1}
    hub={HUB[0]} tasse={tasse} onNascondi={() => {}} onScelta={() => {}} /></ol>
</main>)
