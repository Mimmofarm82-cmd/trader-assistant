import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Piano condiviso e T2: una cassa sola, scorte prenotate una volta, linee e originali che non fanno
// due lavori insieme, lavori lunghi in più giorni, copia → invenzione → produzione, tentativi interi,
// lavori del gioco contati una volta. Nessuna chiamata a EVE: fetch è finto.
const root = resolve(process.cwd())
const require = createRequire(resolve(root, 'package.json'))
const { createServer } = await import(pathToFileURL(require.resolve('vite')).href)
const originalFetch = globalThis.fetch
const memory = new Map()
globalThis.localStorage = {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
  key: (i) => [...memory.keys()][i] ?? null,
  get length() { return memory.size },
}
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} }
globalThis.window = { location: { origin: 'http://localhost:5173', search: '' }, addEventListener() {}, removeEventListener() {} }
globalThis.fetch = async () => { throw new Error('Rete non prevista') }
memory.set('ta.impostazioni', JSON.stringify({ lingua: 'it' }))
const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom' })
after(async () => { globalThis.fetch = originalFetch; await server.close() })
const ind = await server.ssrLoadModule('/src/lib/industria.ts')
const lotto = await server.ssrLoadModule('/src/lib/lotto.ts')
const piano = await server.ssrLoadModule('/src/lib/piano.ts')

const ORA = 3_600_000
const ora = Date.UTC(2026, 11, 9, 12)
const lato = (min, max, volume) => ({ sell: { min: String(min), percentile: String(min), volume: '1000000', orderCount: '10' }, buy: { max: String(max), volume: String(volume) } })
const prezzi = {
  11: lato(10, 9, 1000000),
  55: lato(100, 90, 100000), // datacore
  22: lato(3000, 2900, 10), // compratori per 10 pezzi
  33: lato(1600, 1500, 10),
  66: lato(65000, 60000, 5),
}
const adjusted = new Map([[11, 10], [55, 100]])
const t1 = { blueprint: 222, prodotto: 22, quantita: 1, tempo: 3600, materiali: [{ id: 11, q: 100 }], skill: [], tech: 1, invenzione: null }
const altro = { blueprint: 333, prodotto: 33, quantita: 1, tempo: 3600, materiali: [{ id: 11, q: 50 }], skill: [], tech: 1, invenzione: null }
const t2 = {
  blueprint: 444, prodotto: 66, quantita: 1, tempo: 3600, materiali: [{ id: 11, q: 200 }], skill: [], tech: 2,
  invenzione: {
    blueprintT1: 222, probabilita: 0.4, run: 10, tempo: 3600, materiali: [{ id: 55, q: 2 }], skill: [], codifica: 0,
    materialiT1: t1.materiali, copiaT1: { tempo: 1800, runMassimi: 10 },
  },
}
const originale = { originale: true, me: 0, te: 0, run: Infinity, copie: 0, occupati: 0 }
const miei = new Map([[222, originale], [333, originale]])
const par = {
  me: 0, te: 0, decryptor: 0, alpha: false,
  indici: { produzione: 0.05, invenzione: 0.05, copia: 0.05 },
  modoVendita: 'subito', tasse: { vendita: 0.04, broker: 0.02 }, skill: new Map(), miei, linee: 2, laboratori: 2,
}
const dati = (ricetta, extra = {}) => ({
  ricetta, par, prezzi, adjusted, orizzonteGiorni: 3, cassa: null, vendutiAlGiorno: null,
  quotaMercato: 0.1, trasporto: false, ...extra,
})
const candidato = (d) => ({ dati: d, runDaSolo: lotto.cercaLotto(d, 'utile').scelto?.run ?? 0 })
const risorse = (extra = {}) => ({
  ora, orizzonteGiorni: 3, cassa: 1e9, scorte: new Map(), linee: [ora, ora], laboratori: [ora, ora],
  originali: new Map([[222, [ora]], [333, [ora]]]), ...extra,
})
/** Su ogni linea (o laboratorio) i lavori non si sovrappongono; un originale non fa due lavori insieme. */
function senzaSovrapposizioni(p, fasi) {
  const lavori = p.lotti.flatMap((l) => l.lavori).filter((x) => fasi.includes(x.fase))
  for (const posto of new Set(lavori.map((x) => x.posto))) {
    const qui = lavori.filter((x) => x.posto === posto).sort((a, b) => a.inizio - b.inizio)
    for (let i = 1; i < qui.length; i++) assert.ok(qui[i].inizio >= qui[i - 1].fine, `posto ${posto}: lavori sovrapposti`)
  }
}

test('una cassa sola: la somma delle casse dei lotti non supera quella disponibile', () => {
  const p = piano.pianifica([candidato(dati(t1)), candidato(dati(altro))], risorse({ cassa: 15000 }), 'utile')
  assert.ok(p.cassaImpegnata <= 15000 + 1e-6, `cassa impegnata ${p.cassaImpegnata}`)
  assert.equal(p.lotti.reduce((s, l) => s + l.scenario.cassa, 0), p.cassaImpegnata)
  // Il primo lotto prende 10 run (i compratori); il secondo deve accontentarsi del resto
  const [a, b] = p.lotti
  assert.equal(a.scenario.run, 10)
  assert.ok(b.ridotto && b.scenario.run < 10, 'il secondo lotto è ridotto dalla cassa')
  // Senza cassa per nemmeno un run il lotto resta fuori, con il motivo
  const poca = piano.pianifica([candidato(dati(t1))], risorse({ cassa: 500 }), 'utile')
  assert.equal(poca.cassaImpegnata, 0)
  assert.deepEqual(poca.esclusi, [{ candidato: 0, motivo: 'cassa' }])
})

test('gli incassi futuri non finanziano gli acquisti: la cassa resta quella di adesso', () => {
  // Il primo lotto si vende subito con un bel guadagno, ma il secondo vede solo la cassa che resta
  const p = piano.pianifica([candidato(dati(t1)), candidato(dati(altro))], risorse({ cassa: 12000 }), 'utile')
  const primo = p.lotti[0].scenario
  assert.ok(primo.utile > 0)
  const secondo = p.lotti[1]?.scenario
  if (secondo) assert.ok(secondo.cassa <= 12000 - primo.cassa + 1e-6)
})

test('le scorte si prenotano una volta: due lotti non usano lo stesso materiale due volte', () => {
  const p = piano.pianifica([candidato(dati(t1)), candidato(dati(altro))], risorse({ scorte: new Map([[11, 1200]]) }), 'utile')
  const usati = p.lotti.map((l) => l.scenario.scorte.find((u) => u.id === 11)?.usati ?? 0)
  assert.deepEqual(usati, [1000, 200])
  assert.equal(p.scorteUsate.get(11), 1200)
  // Gli acquisti del piano sono i materiali meno le scorte usate
  const comprare = piano.acquistiPiano(p).find((x) => x.id === 11).quantita
  assert.equal(comprare, 1000 + 500 - 1200)
})

test('linee condivise nel tempo e lavori da 36 ore: niente sovrapposizioni, chi non entra resta fuori', () => {
  const lungo = { ...t1, tempo: 36 * 3600 }
  const lungo2 = { ...altro, tempo: 36 * 3600 }
  const due = piano.pianifica([candidato(dati(lungo)), candidato(dati(lungo2))], risorse(), 'utile')
  assert.deepEqual(due.lotti.map((l) => l.scenario.run), [2, 2]) // 72 ore ciascuno, su due linee
  senzaSovrapposizioni(due, ['produzione'])
  assert.ok(due.fine <= ora + 3 * 86_400_000)
  // Una linea sola: il secondo lotto non finisce entro 3 giorni
  const una = piano.pianifica([candidato(dati(lungo)), candidato(dati(lungo2))], risorse({ linee: [ora] }), 'utile')
  assert.equal(una.lotti.length, 1)
  assert.deepEqual(una.esclusi.map((e) => e.motivo), ['linee'])
  // Su 7 giorni con una linea: il secondo parte quando il primo finisce
  const sette = piano.pianifica(
    [candidato(dati(lungo, { orizzonteGiorni: 7 })), candidato(dati(lungo2, { orizzonteGiorni: 7 }))],
    risorse({ linee: [ora], orizzonteGiorni: 7 }),
    'utile',
  )
  senzaSovrapposizioni(sette, ['produzione'])
  if (sette.lotti.length === 2) assert.ok(sette.lotti[1].inizio >= sette.lotti[0].lavori.at(-1).fine)
  assert.ok(sette.fine <= ora + 7 * 86_400_000)
})

test('un originale occupato da un lavoro del gioco: il lotto parte quando si libera', () => {
  const lungo = { ...t1, tempo: 36 * 3600 }
  const occupato = risorse({ originali: new Map([[222, [ora + 24 * ORA]]]) })
  const p = piano.pianifica([candidato(dati(lungo))], occupato, 'utile')
  const l = p.lotti[0]
  assert.equal(l.inizio, ora + 24 * ORA)
  assert.equal(l.scenario.run, 1) // 24 + 36 ore entrano in 3 giorni, 24 + 72 no
  assert.ok(l.ridotto)
  // Con un originale solo il lotto è un lavoro solo, anche con due linee libere
  assert.equal(l.lavori.filter((x) => x.fase === 'produzione').length, 1)
})

test('senza il blueprint il lotto resta fuori dal piano, con il blueprint che manca', () => {
  const senza = { ...par, miei: new Map([[333, originale]]) }
  const p = piano.pianifica([candidato(dati(t1, { par: senza })), candidato(dati(altro, { par: senza }))], risorse(), 'utile')
  assert.deepEqual(p.esclusi, [{ candidato: 0, motivo: 'blueprint', blueprint: 222 }])
  assert.equal(p.lotti.length, 1)
})

test('T2: tentativi interi, probabilità dichiarata, tempi di copia e invenzione sui laboratori', () => {
  const c = ind.calcola(t2, { ...par, run: 5, tentativi: 5 }, prezzi, adjusted)
  const inv = c.invenzione
  assert.equal(inv.successiNecessari, 1)
  assert.equal(inv.tentativiMedi, 2.5)
  assert.equal(inv.tentativiPianificati, 5)
  assert.ok(Math.abs(inv.probabilitaRiuscita - 0.92224) < 1e-9)
  assert.ok(Math.abs(inv.cassaTentativi - 5 * inv.costoTentativo) < 1e-6)
  assert.ok(inv.costo < inv.cassaTentativi) // il costo attribuito al lotto non è la cassa che serve
  assert.equal(inv.runDaCopiare, 5)
  assert.deepEqual(inv.lavoriCopia, [5]) // un originale: una copia alla volta
  assert.deepEqual(inv.lavoriInvenzione, [3, 2]) // due laboratori
  assert.equal(inv.durataCopia, 5 * 1800)
  assert.equal(inv.durataInvenzione, 3 * 3600)
  // Senza scelta: i tentativi attesi arrotondati per eccesso; mai meno delle copie che servono
  assert.equal(ind.calcola(t2, { ...par, run: 5 }, prezzi, adjusted).invenzione.tentativiPianificati, 3)
  assert.equal(ind.calcola(t2, { ...par, run: 25, tentativi: 1 }, prezzi, adjusted).invenzione.tentativiPianificati, 3)
  // Datacore da comprare: per i tentativi interi
  assert.deepEqual(ind.datacoreNecessari(c), [{ id: 55, quantita: 10 }])
  // Le copie T1 che hai si usano prima di copiare
  const conCopie = new Map([[222, { originale: false, me: 0, te: 0, run: 3, copie: 1, runCopie: [3], occupati: 0 }]])
  const cc = ind.calcola(t2, { ...par, run: 5, tentativi: 5, miei: conCopie }, prezzi, adjusted)
  assert.equal(cc.invenzione.runCopieT1, 3)
  assert.equal(cc.invenzione.runDaCopiare, 2)
  assert.equal(cc.blueprintMancante, 222) // 2 run da copiare e nessun originale
  // Nel lotto la cassa conta i tentativi interi e i giorni includono copia e invenzione
  const s = lotto.valutaLotto(dati(t2, { par: { ...par, tentativi: 5 } }), 5)
  assert.ok(Math.abs(s.cassa - (s.daComprare + s.calcolo.costoLavoro + inv.cassaTentativi)) < 1e-6)
  assert.ok(Math.abs(s.giorniScienza - (5 * 1800 + 3 * 3600) / 86400) < 1e-9)
})

test('T2 nel piano: la produzione parte dopo l’invenzione, che parte dopo la copia', () => {
  const p = piano.pianifica([candidato(dati(t2, { par: { ...par, tentativi: 5 } }))], risorse(), 'utile')
  const l = p.lotti[0]
  assert.ok(l, 'il lotto T2 entra nel piano')
  const fase = (f) => l.lavori.filter((x) => x.fase === f)
  const fineCopie = Math.max(...fase('copia').map((x) => x.fine))
  const fineInvenzione = Math.max(...fase('invenzione').map((x) => x.fine))
  assert.ok(fase('invenzione').every((x) => x.inizio >= fineCopie))
  assert.ok(fase('produzione').every((x) => x.inizio >= fineInvenzione))
  assert.equal(fase('invenzione').reduce((s, x) => s + x.run, 0), l.scenario.calcolo.invenzione.tentativiPianificati)
  senzaSovrapposizioni(p, ['copia', 'invenzione'])
  // Senza l'originale T1 non si copia: fuori dal piano
  const senzaT1 = piano.pianifica([candidato(dati(t2, { par: { ...par, miei: new Map() } }))], risorse(), 'utile')
  assert.deepEqual(senzaT1.esclusi, [{ candidato: 0, motivo: 'blueprint', blueprint: 222 }])
})

test('il piano prova più ordini e tiene il migliore per l’obiettivo', () => {
  const candidati = [candidato(dati(altro)), candidato(dati(t1))]
  const p = piano.pianifica(candidati, risorse({ cassa: 12000 }), 'utile')
  assert.ok(p.prove > 1)
  const soloPrimo = piano.pianifica(candidati, risorse({ cassa: 12000 }), 'utile', 1)
  assert.equal(soloPrimo.prove, 1)
  assert.ok(p.valore >= soloPrimo.valore)
  assert.equal(p.valore, p.utile)
})

test('piano salvato: si rilegge, uno rovinato o di un’altra versione no', () => {
  const p = piano.pianifica([candidato(dati(t1))], risorse(), 'utile')
  const s = piano.salvabile(p, 90000001, 30000142)
  assert.deepEqual(piano.leggiPianoSalvato(JSON.stringify(s)), s)
  assert.equal(piano.leggiPianoSalvato('{rotto'), null)
  assert.equal(piano.leggiPianoSalvato(JSON.stringify({ ...s, versione: 2 })), null)
  assert.equal(piano.leggiPianoSalvato(null), null)
  assert.equal(JSON.stringify(s).includes('token'), false)
})

test('riconciliazione con i lavori del gioco: ogni lavoro conta una volta, i vecchi e gli annullati no', () => {
  const lavoro = (x) => ({ id: 1, attivita: 1, blueprintTipo: 222, run: 4, inizio: ora + ORA, fine: ora + 5 * ORA, stato: 'active', ...x })
  const s = {
    versione: 1, characterId: 1, creato: ora, sistema: 1, obiettivo: 'utile', orizzonteGiorni: 3, cassa: 1, cassaImpegnata: 1,
    lotti: [
      { prodotto: 22, blueprint: 222, blueprintT1: null, run: 4, cassa: 1, utile: 1, fineProduzione: ora, lavori: [{ fase: 'produzione', blueprint: 222, run: 4, posto: 0, inizio: ora, fine: ora + 4 * ORA }] },
      { prodotto: 22, blueprint: 222, blueprintT1: null, run: 2, cassa: 1, utile: 1, fineProduzione: ora, lavori: [{ fase: 'produzione', blueprint: 222, run: 2, posto: 1, inizio: ora, fine: ora + 2 * ORA }] },
    ],
  }
  const vecchio = lavoro({ id: 2, inizio: ora - 86_400_000 })
  const annullato = lavoro({ id: 3, stato: 'cancelled' })
  assert.deepEqual(piano.riconcilia(s, [vecchio, annullato], ora + 2 * ORA).map((l) => l.stato), ['da-avviare', 'da-avviare'])
  const r = piano.riconcilia(s, [lavoro({ run: 3 }), vecchio, annullato], ora + 2 * ORA)
  assert.deepEqual(r[0].fasi, [{ fase: 'produzione', pianificati: 4, avviati: 3, pronti: 0, consegnati: 0 }])
  assert.deepEqual(r.map((l) => l.stato), ['in-corso', 'da-avviare'])
  // Un lavoro da 6 run copre il primo lotto (4) e il secondo (2), non due volte lo stesso
  const fatto = piano.riconcilia(s, [lavoro({ run: 6, stato: 'delivered' })], ora + 9 * ORA)
  assert.deepEqual(fatto.map((l) => l.stato), ['consegnato', 'consegnato'])
  const pronto = piano.riconcilia(s, [lavoro({ run: 4, fine: ora + 2 * ORA })], ora + 3 * ORA)
  assert.deepEqual(pronto.map((l) => l.stato), ['pronto', 'da-avviare'])
})
