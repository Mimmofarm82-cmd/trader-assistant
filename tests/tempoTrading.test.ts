import test from 'node:test'
import assert from 'node:assert/strict'
import { adattaAlTempo, oggettiOggi, tempoValido, TEMPO_PREDEFINITO } from '../src/lib/tempoTrading.ts'

const P = { minutiPerOggetto: 5, tolleranza: { bassa: 0.5, media: 1, alta: 2 }, fattoreMinimo: 0.25 }

test('tempo: se riesci a fare i cambi che servono il profitto resta intero', () => {
  const a = adattaAlTempo(2, { ...TEMPO_PREDEFINITO, oreFraAccessi: 8, tolleranza: 'media' }, P) // 3 accessi × 1
  assert.equal(a.possibili, 3)
  assert.equal(a.adatta, true)
  assert.equal(a.fattore, 1)
})

test('tempo: con pochi accessi resta una parte, mai sotto il minimo', () => {
  const a = adattaAlTempo(3, { ...TEMPO_PREDEFINITO, oreFraAccessi: 24, tolleranza: 'media' }, P)
  assert.equal(a.fattore, 1 / 3)
  const b = adattaAlTempo(20, { ...TEMPO_PREDEFINITO, oreFraAccessi: 48, tolleranza: 'bassa' }, P)
  assert.equal(b.fattore, 0.25)
  // più tolleranza = più cambi accettati = classifica diversa, in modo spiegabile
  assert.ok(adattaAlTempo(3, { ...TEMPO_PREDEFINITO, tolleranza: 'alta' }, P).fattore > a.fattore)
})

test('oggetti gestibili: il minimo fra scelta e minuti disponibili', () => {
  assert.equal(oggettiOggi({ ...TEMPO_PREDEFINITO, minutiOggi: 12, oggettiGestibili: 10 }, P), 2)
  assert.equal(oggettiOggi({ ...TEMPO_PREDEFINITO, minutiOggi: 600, oggettiGestibili: 4 }, P), 4)
  assert.equal(oggettiOggi({ ...TEMPO_PREDEFINITO, minutiOggi: 0 }, P), 0)
})

test('tempo salvato rovinato: valori sensati tenuti, gli altri predefiniti', () => {
  assert.deepEqual(tempoValido({ minutiOggi: 30, oreFraAccessi: -2, oggettiGestibili: 'x', tolleranza: 'alta' }), {
    minutiOggi: 30, oreFraAccessi: 24, oggettiGestibili: 5, tolleranza: 'alta',
  })
  assert.deepEqual(tempoValido(null), TEMPO_PREDEFINITO)
})
