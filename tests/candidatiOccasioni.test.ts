import { test } from 'node:test'
import assert from 'node:assert/strict'
import { perAttivita, perScambi, potenziale, preliminari, sogliaScambi } from '../src/lib/candidatiOccasioni.ts'

const TASSE = { vendita: 0.05, broker: 0.02 }
const riga = (buy: number, sell: number, ordiniAcquisto: number, ordiniVendita: number, pezzi = 1000) => ({
  buy: { max: String(buy), orderCount: String(ordiniAcquisto), volume: String(pezzi) },
  sell: { min: String(sell), orderCount: String(ordiniVendita), volume: String(pezzi) },
})
const opzioni = { impegnati: new Set<number>(), perNome: false, margineMassimo: 0.6 }

test('Candidati: prezzi da station trading, con gli ordini in stazione contati su entrambi i lati', () => {
  const scarti: string[] = []
  const p = preliminari(
    { 1: riga(100, 130, 40, 60), 2: riga(100, 101, 5, 5), 3: riga(0, 50, 1, 1), 4: riga(100, 130, 2, 2), 5: riga(5e6, 7e6, 9, 9) },
    TASSE,
    1_000_000,
    { ...opzioni, impegnati: new Set([4]) },
    (m) => scarti.push(m),
  )
  assert.deepEqual(
    p.map((x) => [x.typeId, x.ordini]),
    [[1, 100]],
  )
  assert.deepEqual(scarti.sort(), ['esposizione', 'prefiltro', 'prefiltro', 'quotazioni'])
  assert.equal(p[0].acquisto, 100.1) // un tick sopra: il gioco tiene 4 cifre significative
  assert.equal(p[0].vendita, 129.9)
})

test('Candidati: i più attivi in stazione per primi (a loro si legge lo storico)', () => {
  const p = preliminari({ 1: riga(100, 130, 3, 4), 2: riga(10, 13, 200, 150), 3: riga(1000, 1300, 30, 20) }, TASSE, 1e9, opzioni, () => {})
  assert.deepEqual(
    perAttivita(p).map((x) => x.typeId),
    [2, 3, 1],
  )
})

test('Candidati: ISK al giorno possibili, senza superare il capitale per oggetto', () => {
  const [p] = preliminari({ 1: riga(100, 130, 10, 10) }, TASSE, 1e9, opzioni, () => {})
  // 10.000 pezzi al giorno nella regione, ne prendi il 5%: 500 pezzi
  assert.ok(Math.abs(potenziale(p, 10_000, 0.05, 1e9, 0.6) - p.margine * p.acquisto * 500) < 1e-6)
  // Con 20.001 ISK ne compri solo 200
  assert.ok(Math.abs(potenziale(p, 10_000, 0.05, 20_002, 0.6) - p.margine * p.acquisto * (20_002 / p.acquisto)) < 1e-6)
})

test('Candidati: agli ordini veri vanno i più scambiati, non quelli che fanno girare più ISK (prima: per ISK)', () => {
  const p = preliminari({ 1: riga(100, 130, 10, 10), 2: riga(1e6, 1.3e6, 10, 10), 3: riga(1000, 1300, 10, 10) }, TASSE, 1e9, opzioni, () => {})
  const per = (id: number) => p.find((x) => x.typeId === id)!
  // L'oggetto economico da 1.200 scambi al giorno passa davanti a quello caro da 60
  const f = [
    { p: per(2), scambi: 60, valore: 9e6 },
    { p: per(1), scambi: 1200, valore: 1e4 },
    { p: per(3), scambi: 1200, valore: 5e4 },
  ]
  assert.deepEqual(
    perScambi(f).map((x) => x.p.typeId),
    [3, 1, 2],
  )
})

test('soglia di scambi: 50 negli hub grandi, negli hub piccoli quanto basta per i 250 più scambiati, mai sotto 20 (prima: sempre 50)',()=>{
  const serie=(n:number,da:number,passo:number)=>Array.from({length:n},(_,i)=>da-i*passo)
  // Come Jita: più di 500 oggetti oltre 50 scambi al giorno
  assert.equal(sogliaScambi(serie(1200,1500,1),50,20,250),50)
  // Come Dodixie: il 250° più scambiato si scambia 23 volte al giorno (solo 60 oggetti arrivano a 50)
  const dodixie=serie(1200,272,1)
  assert.equal(dodixie[249],23)
  assert.equal(sogliaScambi(dodixie,50,20,250),23)
  // Mercato piccolissimo, o meno di 250 oggetti con lo storico: la minima
  assert.equal(sogliaScambi(serie(1200,100,.5),50,20,250),20)
  assert.equal(sogliaScambi([900,800,700],50,20,250),20)
  // I valori non numerici non contano
  assert.equal(sogliaScambi([...serie(250,300,1),NaN],50,20,250),50)
})
