import { test } from 'node:test'
import assert from 'node:assert/strict'
import { creaRicerca, SONDA, type FontiErrori, type ParametriRicerca, type RigaFuzzwork } from '../src/lib/ricercaErrori.ts'

const HUB = { stazione: 60003760, sistema: 30000142, regione: 10000002 }
const ADESSO = Date.UTC(2026, 11, 10, 12)
const MINUTO = 60_000
const P: ParametriRicerca = {
  sconto: 0.3,
  guadagnoMinimo: 1_000_000,
  giorniConScambiMinimi: 3,
  giorniRivendita: 7,
  quotaRivendita: 0.1,
  variazioneMassima: 3,
  storiePerGiro: 1000,
  ricontrolloMinuti: 60,
  scansioneMassimaMinuti: 60,
}
const TASSE = { vendita: 0.0375, broker: 0.015 }
const ERRORE = 5000

const riga = (min: number, percentile: number, volume: number, ordini = 5): RigaFuzzwork => ({
  buy: { max: '0' },
  sell: { min: String(min), percentile: String(percentile), volume: String(volume), orderCount: String(ordini) },
})
const settimana = (prezzi: number[], volume = 100_000) =>
  prezzi.map((average, i) => ({ date: new Date(ADESSO - (prezzi.length - i) * 86_400_000).toISOString().slice(0, 10), volume, average }))
const vende = (id: number, typeId: number, price: number, volume_remain: number) => ({
  order_id: id,
  type_id: typeId,
  location_id: HUB.stazione,
  system_id: HUB.sistema,
  price,
  volume_remain,
  is_buy_order: false,
})

/**
 * Un hub finto: 1.000 oggetti normali; 120 sospetti finti più «scontati» dell'errore vero (60 con il prezzo che
 * crolla, 60 che si vendono davvero a poco); 10 sospetti che CCP smentisce (il venditore economico non c'è più);
 * l'errore vero, 35% sotto, che nella classifica per sconto di prima veniva dopo il 120° posto.
 */
function hubFinto() {
  const righe: Record<string, RigaFuzzwork> = {}
  const storie = new Map<number, ReturnType<typeof settimana>>()
  const ordini = new Map<number, ReturnType<typeof vende>[]>()
  for (let i = 1; i <= 1000; i++) righe[i] = riga(100, 101, 1000)
  for (let i = 0; i < 120; i++) {
    const id = 1000 + i
    righe[id] = riga(400 + i, 1000, 5_000)
    storie.set(id, i < 60 ? settimana([1000, 1000, 1000, 1000, 1000, 500, 450]) : settimana([450, 450, 460, 450, 440, 450, 450]))
  }
  for (let i = 0; i < 10; i++) {
    const id = 2000 + i
    righe[id] = riga(600, 1000, 100_000)
    storie.set(id, settimana([1000, 1000, 1000, 1000, 1000, 1000, 1000]))
    ordini.set(id, [vende(id * 10, id, 1000, 500), vende(id * 10 + 1, id, 1001, 50)])
  }
  righe[ERRORE] = riga(650, 1000, 10_500)
  storie.set(ERRORE, settimana([1000, 1000, 1000, 1000, 1000, 1000, 1000]))
  ordini.set(ERRORE, [vende(1, ERRORE, 650, 10_000), vende(2, ERRORE, 1000, 500)])
  return { righe, storie, ordini }
}

/** 1.131 oggetti: ogni scansione sono 2 blocchi da Fuzzwork. */
const BLOCCHI = 2

function fontiFinte(m = hubFinto()) {
  const chiamate = { tipi: 0, sonda: 0, blocchi: 0, storie: 0, ordini: 0 }
  let sonda = 1
  let bloccoVecchio = 0 // quanti blocchi la cache di Fuzzwork darà ancora con i dati di prima
  const rigaSonda = (v: number) => Object.fromEntries(SONDA.map((id) => [id, riga(v, 1, 1)]))
  const fonti: FontiErrori = {
    async tipi() {
      chiamate.tipi++
      return Object.keys(m.righe).map(Number)
    },
    async prezziMedi() {
      return new Map()
    },
    async riassunti(_stazione, tipi) {
      if (tipi === SONDA) {
        chiamate.sonda++
        return rigaSonda(sonda)
      }
      chiamate.blocchi++
      assert.ok(tipi.length <= 1000 + SONDA.length)
      const vecchio = bloccoVecchio > 0
      if (vecchio) bloccoVecchio--
      return { ...Object.fromEntries(tipi.filter((id) => m.righe[id]).map((id) => [id, m.righe[id]])), ...rigaSonda(vecchio ? sonda - 1 : sonda) }
    },
    async storia(_regione, typeId) {
      chiamate.storie++
      return { giorni: m.storie.get(typeId) ?? [], scade: ADESSO + 23 * 60 * MINUTO }
    },
    async ordini(_regione, typeId) {
      chiamate.ordini++
      return m.ordini.get(typeId) ?? []
    },
  }
  return {
    fonti,
    chiamate,
    m,
    cambiaSonda: (blocchiVecchi = 0) => {
      sonda++
      bloccoVecchio = blocchiVecchi
    },
  }
}

test('Primo giro: tutti i sospetti, non solo i primi 90; ordini letti solo per chi può essere un errore', async () => {
  const { fonti, chiamate } = fontiFinte()
  const { errori, conti } = await creaRicerca(fonti, P).giro(HUB, TASSE, null, ADESSO)
  assert.deepEqual(
    errori.map((e) => e.typeId),
    [ERRORE],
  ) // prima: oltre il 120° posto per sconto, mai controllato
  assert.equal(conti.sospetti, 131)
  assert.equal(conti.storieLette, 131)
  assert.equal(conti.scartatiDalloStorico, 60) // prezzo che crolla
  assert.equal(conti.scartatiSenzaOrdini, 60) // si vendono davvero a poco: niente ordini da leggere
  assert.equal(conti.verificati, 11)
  assert.deepEqual(chiamate, { tipi: 1, sonda: 1, blocchi: BLOCCHI, storie: 131, ordini: 11 })
})

test('Giri dopo, senza dati nuovi da Fuzzwork: una richiesta piccola e solo l’errore riletto', async () => {
  const { fonti, chiamate } = fontiFinte()
  const ricerca = creaRicerca(fonti, P)
  await ricerca.giro(HUB, TASSE, null, ADESSO)
  const { errori, conti } = await ricerca.giro(HUB, TASSE, null, ADESSO + 5 * MINUTO)
  assert.equal(errori.length, 1)
  assert.equal(conti.scansione, false)
  assert.equal(conti.storieLette, 0)
  assert.equal(conti.verificati, 1) // l'errore trovato si ricontrolla sempre
  assert.equal(conti.invariati, 10)
  assert.deepEqual(chiamate, { tipi: 1, sonda: 2, blocchi: BLOCCHI, storie: 131, ordini: 12 })
  // Dopo un'ora si riscarica comunque e si riverifica tutto
  const tardi = await ricerca.giro(HUB, TASSE, null, ADESSO + 61 * MINUTO)
  assert.equal(tardi.conti.scansione, true)
  assert.equal(tardi.conti.verificati, 11)
})

test('Dati nuovi da Fuzzwork: riscarico l’hub una volta e riverifico solo dove la stazione è cambiata', async () => {
  const { fonti, chiamate, m, cambiaSonda } = fontiFinte()
  const ricerca = creaRicerca(fonti, P)
  await ricerca.giro(HUB, TASSE, null, ADESSO)
  cambiaSonda()
  m.righe[2003] = riga(590, 1000, 100_000) // un venditore nuovo in uno dei sospetti
  const r2 = await ricerca.giro(HUB, TASSE, null, ADESSO + 5 * MINUTO)
  assert.equal(r2.conti.scansione, true)
  assert.equal(r2.conti.verificati, 2) // l'errore e il sospetto cambiato
  const r3 = await ricerca.giro(HUB, TASSE, null, ADESSO + 10 * MINUTO)
  assert.equal(r3.conti.scansione, false)
  assert.equal(chiamate.blocchi, 2 * BLOCCHI)
  assert.equal(chiamate.storie, 131) // lo storico vale tutto il giorno
})

test('Un blocco vecchio dalla cache di Fuzzwork si riconosce dalla sonda: riscarico al giro dopo', async () => {
  const { fonti, chiamate, cambiaSonda } = fontiFinte()
  const ricerca = creaRicerca(fonti, P)
  await ricerca.giro(HUB, TASSE, null, ADESSO)
  cambiaSonda(1)
  assert.equal((await ricerca.giro(HUB, TASSE, null, ADESSO + 5 * MINUTO)).conti.scansione, true)
  assert.equal((await ricerca.giro(HUB, TASSE, null, ADESSO + 10 * MINUTO)).conti.scansione, true)
  assert.equal((await ricerca.giro(HUB, TASSE, null, ADESSO + 15 * MINUTO)).conti.scansione, false)
  assert.equal(chiamate.blocchi, 3 * BLOCCHI)
})

test('Uno storico che non arriva non si richiede a ogni giro', async () => {
  const { fonti, chiamate } = fontiFinte()
  const vera = fonti.storia
  let tentativi = 0
  fonti.storia = async (regione, typeId) => {
    if (typeId === 1000) {
      tentativi++
      throw new Error('rete')
    }
    return vera(regione, typeId)
  }
  const ricerca = creaRicerca(fonti, P)
  assert.equal((await ricerca.giro(HUB, TASSE, null, ADESSO)).conti.storieFallite, 1)
  assert.equal((await ricerca.giro(HUB, TASSE, null, ADESSO + 5 * MINUTO)).conti.storieLette, 0)
  assert.equal((await ricerca.giro(HUB, TASSE, null, ADESSO + 16 * MINUTO)).conti.storieFallite, 1) // un quarto d'ora dopo riprovo
  assert.equal(tentativi, 2)
  assert.equal(chiamate.storie, 130)
})

test('Storici: al massimo tanti per giro, i più promettenti prima; scaduti, si rileggono', async () => {
  const { fonti, chiamate } = fontiFinte()
  const ricerca = creaRicerca(fonti, { ...P, storiePerGiro: 50 })
  const r1 = await ricerca.giro(HUB, TASSE, null, ADESSO)
  assert.equal(r1.conti.storieLette, 50)
  assert.equal(r1.conti.storieInAttesa, 81)
  assert.deepEqual(
    r1.errori.map((e) => e.typeId),
    [ERRORE],
  ) // ISK in gioco: l'errore vero è fra i primi 50
  await ricerca.giro(HUB, TASSE, null, ADESSO + 5 * MINUTO)
  const r3 = await ricerca.giro(HUB, TASSE, null, ADESSO + 10 * MINUTO)
  assert.equal(r3.conti.storieInAttesa, 0)
  assert.equal(chiamate.storie, 131)
  await ricerca.giro(HUB, TASSE, null, ADESSO + 24 * 60 * MINUTO) // il giorno dopo
  assert.equal(chiamate.storie, 181)
})

test('Con più ISK nel portafoglio si riverifica chi era scartato per la cassa', async () => {
  const { fonti, chiamate } = fontiFinte()
  const ricerca = creaRicerca(fonti, P)
  // Con 1 M ISK non vale la pena nemmeno leggere gli ordini: 1.538 pezzi, al massimo circa 0,48 M
  const pochissima = await ricerca.giro(HUB, TASSE, 1_000_000, ADESSO)
  assert.equal(pochissima.conti.verificati, 0)
  // Con 2,145 M sì, ma dopo tassa e commissione i 3.300 pezzi rendono circa 0,98 M: sotto il minimo
  const poca = await ricerca.giro(HUB, TASSE, 2_145_000, ADESSO + 5 * MINUTO)
  assert.equal(poca.errori.length, 0)
  assert.equal(poca.conti.verificati, 11)
  const ancoraPoca = await ricerca.giro(HUB, TASSE, 2_145_000, ADESSO + 10 * MINUTO)
  assert.equal(ancoraPoca.conti.verificati, 0)
  const tanta = await ricerca.giro(HUB, TASSE, 100_000_000, ADESSO + 15 * MINUTO)
  assert.deepEqual(
    tanta.errori.map((e) => e.typeId),
    [ERRORE],
  )
  assert.equal(tanta.conti.verificati, 1) // solo lui: gli altri erano scartati per gli ordini, non per la cassa
  assert.equal(chiamate.ordini, 12)
})

test('Due giri chiesti insieme diventano uno solo', async () => {
  const { fonti, chiamate } = fontiFinte()
  const ricerca = creaRicerca(fonti, P)
  const [a, b] = await Promise.all([ricerca.giro(HUB, TASSE, null, ADESSO), ricerca.giro(HUB, TASSE, null, ADESSO)])
  assert.equal(a, b)
  assert.equal(chiamate.blocchi, BLOCCHI)
})

test('Se CCP non risponde mentre ricontrollo un errore già trovato, l’errore resta (niente secondo avviso)', async () => {
  const { fonti } = fontiFinte()
  const ricerca = creaRicerca(fonti, P)
  assert.equal((await ricerca.giro(HUB, TASSE, null, ADESSO)).errori.length, 1)
  const vera = fonti.ordini
  fonti.ordini = async () => {
    throw new Error('rete')
  }
  const giu = await ricerca.giro(HUB, TASSE, null, ADESSO + 5 * MINUTO)
  assert.deepEqual(
    giu.errori.map((e) => e.typeId),
    [ERRORE],
  )
  fonti.ordini = vera
  assert.equal((await ricerca.giro(HUB, TASSE, null, ADESSO + 10 * MINUTO)).errori.length, 1)
})
