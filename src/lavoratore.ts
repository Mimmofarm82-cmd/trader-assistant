// Web Worker: i calcoli pesanti girano qui, così la pagina resta reattiva.
// Ogni richiesta ha un id: la pagina tiene solo la risposta dell'ultima.
import { dividi } from './lib/divisione'
import type { RichiestaDivisione, RispostaDivisione } from './lib/sottofondo'

type Messaggio = { id: number; tipo: 'dividi'; dati: RichiestaDivisione }

self.onmessage = (e: MessageEvent<Messaggio>) => {
  const { id, tipo, dati } = e.data
  if (tipo !== 'dividi') return
  try {
    // Avanzamento: il piano principale vale metà, gli scenari l'altra metà
    const scenari = dati.scenari ?? []
    const parti = 1 + scenari.length
    let fatte = 0
    const avanza = (p: number, m: number) => self.postMessage({ id, avanzamento: (fatte + p / m) / parti })
    const d = dividi(dati.occasioni, dati.capitale, dati.ordiniLiberi, dati.esposizioni, dati.massimoOggetti, avanza)
    fatte++
    const perScenario = scenari.map(({ k, occasioni }) => {
      const x = dividi(occasioni, dati.capitale, dati.ordiniLiberi, dati.esposizioni, dati.massimoOggetti, avanza)
      fatte++
      return { k, d: x }
    })
    const risultato: RispostaDivisione = { d, perScenario: dati.scenari ? perScenario : null }
    self.postMessage({ id, risultato })
  } catch (err) {
    self.postMessage({ id, errore: String((err as Error)?.message ?? err) })
  }
}
