import test from 'node:test'
import assert from 'node:assert/strict'
import { aggiungiFoto, analizzaBook, analizzaStorico, nuoviAvvisi, type FotoBook, type GiornoStorico } from '../src/lib/radar.ts'

const P = { giorniRiferimento: 30, campioniMinimi: 10, soglia: 3.5, variazioneMinima: 0.1, ritardoMassimoGiorni: 2,
  fotoMinime: 5, fotoMassime: 48, intervalloFotoMs: 300_000, raffreddamentoOre: 12, oggettiMassimi: 40 }
const ora = Date.parse('2026-12-06T10:00:00Z')
const giorni = (n: number, f: (i: number) => Partial<GiornoStorico> = () => ({})): GiornoStorico[] =>
  Array.from({ length: n }, (_, i) => ({
    date: new Date(Date.parse('2026-12-05') - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10),
    average: 100 + (i % 3), highest: 105, lowest: 95, volume: 1000 + (i % 5) * 10, ...f(i),
  }))

test('radar: un picco di prezzo viene spiegato con riferimento e periodo', () => {
  const s = giorni(31, (i) => (i === 30 ? { average: 160, highest: 170, lowest: 150 } : {}))
  const e = analizzaStorico(s, ora, P)
  assert.ok(e.valutabile)
  const prezzo = e.valutabile ? e.segnali.find((x) => x.tipo === 'prezzo-alto') : undefined
  assert.ok(prezzo)
  assert.equal(prezzo!.riferimento, 101)
  assert.equal(prezzo!.quando, '2026-12-05')
})

test('radar: mercato normale senza segnali; pochi dati o dati vecchi = non valutabile', () => {
  const e = analizzaStorico(giorni(31), ora, P)
  assert.deepEqual(e, { valutabile: true, segnali: [] })
  assert.deepEqual(analizzaStorico(giorni(5), ora, P), { valutabile: false, motivo: 'pochi-dati' })
  assert.deepEqual(analizzaStorico(giorni(31), ora + 5 * 86_400_000, P), { valutabile: false, motivo: 'dati-vecchi' })
  assert.deepEqual(analizzaStorico([], ora, P), { valutabile: false, motivo: 'pochi-dati' })
})

test('radar: giorni doppi non cambiano il risultato, volume crollato = liquidità ridotta', () => {
  const s = giorni(31, (i) => (i === 30 ? { volume: 100 } : {}))
  const doppio = [...s, ...s]
  const a = analizzaStorico(s, ora, P), b = analizzaStorico(doppio, ora, P)
  assert.deepEqual(a, b)
  assert.ok(a.valutabile && a.segnali.some((x) => x.tipo === 'liquidita-ridotta'))
})

test('radar book: fotografie rispettano la cache; spread ampliato e concorrenti in più', () => {
  let foto: FotoBook[] = []
  for (let i = 0; i < 8; i++)
    foto = aggiungiFoto(foto, { quando: i * 600_000, venditori: 10 + (i % 2), compratori: 20, migliorVendita: 100, migliorAcquisto: 95 }, P)
  assert.equal(aggiungiFoto(foto, { ...foto[7], quando: foto[7].quando + 1000 }, P).length, 8) // troppo presto
  assert.deepEqual(analizzaBook(foto, P), { valutabile: true, segnali: [] })
  const strana = aggiungiFoto(foto, { quando: 9_000_000, venditori: 30, compratori: 5, migliorVendita: 100, migliorAcquisto: 70 }, P)
  const e = analizzaBook(strana, P)
  assert.ok(e.valutabile)
  assert.deepEqual(e.valutabile && e.segnali.map((s) => s.tipo).sort(), ['meno-compratori', 'piu-concorrenti', 'spread-ampliato'])
  assert.deepEqual(analizzaBook(foto.slice(0, 3), P), { valutabile: false, motivo: 'pochi-dati' })
})

test('radar avvisi: lo stesso segnale non si ripete prima del raffreddamento', () => {
  const s = { tipo: 'prezzo-alto' as const, fonte: 'storico' as const, valore: 1, riferimento: 1, scarto: 5, campioni: 1, da: '', a: '', quando: '' }
  const a = nuoviAvvisi([{ typeId: 34, s }], {}, ora, P)
  assert.equal(a.nuovi.length, 1)
  assert.equal(nuoviAvvisi([{ typeId: 34, s }], a.avvisati, ora + 3_600_000, P).nuovi.length, 0)
  assert.equal(nuoviAvvisi([{ typeId: 34, s }], a.avvisati, ora + 13 * 3_600_000, P).nuovi.length, 1)
})
