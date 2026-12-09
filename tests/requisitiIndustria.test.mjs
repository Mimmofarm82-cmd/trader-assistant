import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Prove dei requisiti industriali della verifica del 9/12/2026 (struttura esatta e disponibilità sul posto,
// esiti dell'invenzione, consuntivo dei lotti industriali, acquisti e preventivo verificati).
// Nessuna chiamata a EVE: fetch è finto. Le quotazioni sono inventate.
const root = resolve(process.env.TRADER_ASSISTANT_ROOT ?? process.cwd())
const require = createRequire(resolve(root, 'package.json'))
const { createServer } = await import(pathToFileURL(require.resolve('vite')).href)
const fetchOriginale = globalThis.fetch
const memory = new Map([['ta.impostazioni', JSON.stringify({ lingua: 'it' })]])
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
const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom' })
after(async () => { globalThis.fetch = fetchOriginale; await server.close() })
const lotto = await server.ssrLoadModule('/src/lib/lotto.ts')
const piano = await server.ssrLoadModule('/src/lib/piano.ts')
const struttura = await server.ssrLoadModule('/src/lib/strutturaIndustria.ts')
const oggi = await server.ssrLoadModule('/src/lib/oggi.ts')
const lotti = await server.ssrLoadModule('/src/lib/lotti.ts')
const consuntivo = await server.ssrLoadModule('/src/lib/consuntivoIndustria.ts')
const { MOTORE_INDUSTRIA } = await server.ssrLoadModule('/src/config.ts')

const ORA = 3_600_000
const ora = Date.UTC(2026, 11, 9, 12)
const JITA = 30000142
const STAZIONE_HUB = 60003760
const ALTRA_STAZIONE = 60003466 // stessa sistema, altra stazione
const STRUTTURA = 1_035_466_617_946 // una struttura dei giocatori
const hub = { sistema: JITA, stazione: STAZIONE_HUB, regione: 10000002, nome: 'Jita' }

// ---------- fixture ----------
const prezzo = (sell, buy, buyVolume = 10) => ({
  sell: { min: String(sell), percentile: String(sell), volume: '100000', orderCount: '10' },
  buy: { max: String(buy), volume: String(buyVolume) },
})
const prezzi = { 11: prezzo(10, 9, 100000), 22: prezzo(2100, 2000, 100), 33: prezzo(2100, 2000, 100), 55: prezzo(50, 40, 100000) }
const ricetta = { blueprint: 222, prodotto: 22, quantita: 1, tempo: 3600, materiali: [{ id: 11, q: 100 }], skill: [], tech: 1, invenzione: null }
const originale = { originale: true, me: 0, te: 0, run: Infinity, copie: 0, occupati: 0 }
const par = {
  me: 0, te: 0, decryptor: 0, alpha: false,
  indici: { produzione: 0.01, invenzione: 0.01, copia: 0.01 },
  modoVendita: 'subito', tasse: { vendita: 0.04, broker: 0.02 }, skill: new Map(),
  miei: new Map([[222, originale]]), linee: 2, laboratori: 2,
}
const dati = (r = ricetta, extra = {}) => ({
  ricetta: r, par, prezzi, adjusted: new Map([[11, 10], [55, 50]]),
  orizzonteGiorni: 7, cassa: 1000000, vendutiAlGiorno: 1000, quotaMercato: 0.1, trasporto: false, ...extra,
})
const risorse = (extra = {}) => ({ ora, orizzonteGiorni: 7, cassa: 1000000, scorte: new Map(), linee: [ora, ora], laboratori: [ora, ora], originali: new Map(), ...extra })
const candidato = (d) => ({ dati: d, runDaSolo: lotto.cercaLotto(d, 'utile').scelto?.run ?? 0 })

// ---------- requisito 1: struttura esatta e disponibilità sul posto ----------

test('Struttura: un blueprint è sul posto solo nella struttura scelta', () => {
  const p = struttura.posizione
  // Con la struttura scelta
  assert.deepEqual(p(STRUTTURA, JITA, JITA, STRUTTURA), { fuori: null, ore: 0, verificata: true })
  assert.deepEqual(p(ALTRA_STAZIONE, JITA, JITA, STRUTTURA), { fuori: ALTRA_STAZIONE, ore: MOTORE_INDUSTRIA.oreSpostamento, verificata: true })
  assert.deepEqual(p(60000004, 30000001, JITA, STRUTTURA), { fuori: 60000004, ore: MOTORE_INDUSTRIA.oreTrasporto, verificata: true })
  // Senza struttura: conta il sistema, ma niente è verificato
  assert.deepEqual(p(ALTRA_STAZIONE, JITA, JITA, null), { fuori: null, ore: 0, verificata: false })
  assert.deepEqual(p(60000004, 30000001, JITA, null), { fuori: 60000004, ore: MOTORE_INDUSTRIA.oreTrasporto, verificata: false })
  // Senza sapere dove sta: non verificato
  assert.equal(p(null, null, JITA, STRUTTURA).verificata, false)
})

test('Struttura: la stazione o struttura di un blueprint viene dagli asset, anche dentro un contenitore', () => {
  const radici = new Map([[5001, STRUTTURA]])
  assert.equal(struttura.radiceDi({ itemId: 5001, luogoId: 9_999_999 }, radici), STRUTTURA) // in un contenitore
  assert.equal(struttura.radiceDi({ itemId: 5002, luogoId: ALTRA_STAZIONE }, radici), ALTRA_STAZIONE)
  assert.equal(struttura.radiceDi({ itemId: 5003, luogoId: 9_999_999 }, null), null)
  assert.equal(struttura.eLuogoDiLavoro(JITA), false)
})

test('Struttura: il viaggio dei materiali dall’hub dipende dalla stazione esatta', () => {
  assert.deepEqual(lotto.viaggioDaHub(hub, JITA, STAZIONE_HUB), { trasporto: false, oreViaggio: 0 })
  assert.deepEqual(lotto.viaggioDaHub(hub, JITA, null), { trasporto: false, oreViaggio: 0 })
  assert.deepEqual(lotto.viaggioDaHub(hub, JITA, STRUTTURA), { trasporto: true, oreViaggio: MOTORE_INDUSTRIA.oreSpostamento })
  assert.deepEqual(lotto.viaggioDaHub(hub, 30000144, STRUTTURA), { trasporto: true, oreViaggio: MOTORE_INDUSTRIA.oreTrasporto })
  // Il ciclo del lotto conta le ore di viaggio (andata e ritorno)
  const s0 = lotto.valutaLotto(dati(), 10)
  const s1 = lotto.valutaLotto(dati(ricetta, lotto.viaggioDaHub(hub, JITA, STRUTTURA)), 10)
  assert.ok(Math.abs(s1.giorniCiclo - s0.giorniCiclo - (2 * MOTORE_INDUSTRIA.oreSpostamento) / 24) < 1e-9)
})

test('Struttura: un originale altrove si porta prima del primo lavoro, una volta sola', () => {
  const d = dati(ricetta, { par: { ...par, linee: 1 } })
  const ris = risorse({
    linee: [ora],
    originali: new Map([[222, [ora + MOTORE_INDUSTRIA.oreSpostamento * ORA]]]),
    luoghiOriginali: new Map([[222, [ALTRA_STAZIONE]]]),
  })
  const p = piano.pianifica([candidato(d), candidato(dati(ricetta, { par: { ...par, linee: 1 }, prezzi: { ...prezzi } }))], ris, 'utile', 1)
  assert.ok(p.lotti.length >= 1)
  const primo = p.lotti[0].lavori.find((x) => x.fase === 'produzione')
  assert.ok(primo.inizio >= ora + MOTORE_INDUSTRIA.oreSpostamento * ORA, 'il lavoro aspetta lo spostamento')
  assert.deepEqual(p.spostamenti, [{ blueprint: 222, itemId: null, da: ALTRA_STAZIONE }])
})

test('Struttura: una copia altrove si porta e il suo lavoro aspetta il viaggio', () => {
  const miei = new Map([[222, { originale: false, me: 0, te: 0, run: 4, copie: 1, runCopie: [4], idCopie: [8001], occupati: 0 }]])
  const c = candidato(dati(ricetta, { par: { ...par, miei, linee: 1 } }))
  const copie = piano.copieDai([c], ora, (id) => (id === 8001 ? { fuori: STRUTTURA, ore: 2 } : { fuori: null, ore: 0 }))
  assert.deepEqual(copie.get(222), [{ itemId: 8001, run: 4, libera: ora + 2 * ORA, fuori: STRUTTURA }])
  const p = piano.pianifica([c], risorse({ linee: [ora], copie }), 'utile', 1)
  const lav = p.lotti[0].lavori.find((x) => x.fase === 'produzione')
  assert.ok(lav.inizio >= ora + 2 * ORA)
  assert.deepEqual(lav.copie, [8001])
  assert.deepEqual(p.spostamenti, [{ blueprint: 222, itemId: 8001, da: STRUTTURA }])
})

test('Struttura: la scelta salvata nelle impostazioni si controlla', async () => {
  memory.set('ta.impostazioni', JSON.stringify({ lingua: 'it', strutturaIndustria: { luogoId: 'x' } }))
  const imp1 = await server.ssrLoadModule('/src/lib/impostazioni.ts?prova=1')
  assert.equal(imp1.leggiImpostazioni().strutturaIndustria, null)
  memory.set('ta.impostazioni', JSON.stringify({ lingua: 'it', strutturaIndustria: { luogoId: STRUTTURA, nome: 'Fabbrica', sistemaId: JITA } }))
  const imp2 = await server.ssrLoadModule('/src/lib/impostazioni.ts?prova=2')
  assert.deepEqual(imp2.leggiImpostazioni().strutturaIndustria, { luogoId: STRUTTURA, nome: 'Fabbrica', sistemaId: JITA })
  memory.set('ta.impostazioni', JSON.stringify({ lingua: 'it' }))
})

// ---------- requisito 2: esiti veri dell'invenzione ----------

const H = ORA
const pianoT2 = (invenzione = { successiNecessari: 1, runPerCopia: 10, runDaInventare: 10 }) => ({
  versione: 1, characterId: 1, creato: ora - H, sistema: JITA, obiettivo: 'utile', orizzonteGiorni: 7,
  cassa: 100e6, cassaImpegnata: 20e6,
  lotti: [{
    prodotto: 11371, blueprint: 11372, blueprintT1: 691, run: 10, cassa: 20e6, utile: 1e6, fineProduzione: ora + 40 * H,
    lavori: [
      { fase: 'invenzione', blueprint: 691, run: 3, posto: 0, inizio: ora, fine: ora + 10 * H },
      { fase: 'produzione', blueprint: 11372, run: 10, posto: 0, inizio: ora + 10 * H, fine: ora + 40 * H },
    ],
    ...(invenzione ? { invenzione } : {}),
  }],
})
const invenzione = (extra = {}) => ({
  id: 1, attivita: 8, blueprintTipo: 691, run: 3, inizio: ora, fine: ora + 10 * H, stato: 'delivered', prodottoTipo: 11372, ...extra,
})

test('Invenzione: consegnata con le copie che servono, la produzione si avvia', () => {
  const r = piano.riconcilia(pianoT2(), [invenzione({ riusciti: 1 })], ora + 11 * H)
  assert.equal(r[0].invenzione.esito, 'riuscita')
  assert.equal(r[0].invenzione.verificataDa, 'lavori')
  const passi = oggi.passiDelPiano(pianoT2(), r, ora + 11 * H)
  assert.deepEqual(passi.map((x) => [x.tipo, x.fase, x.run]), [['avvia', 'produzione', 10]])
})

test('Invenzione: consegnata non vuol dire riuscita (prima: il piano diceva «avvia la produzione»)', () => {
  // Nessun successo: niente produzione
  const r0 = piano.riconcilia(pianoT2(), [invenzione({ riusciti: 0 })], ora + 11 * H)
  assert.equal(r0[0].invenzione.esito, 'scarsa')
  assert.equal(r0[0].invenzione.usciti, 0)
  assert.deepEqual(oggi.passiDelPiano(pianoT2(), r0, ora + 11 * H).map((x) => [x.tipo, x.run]), [['scarsa', 0]])
  // Esito non ancora noto e copie non lette: si verifica, non si avvia
  const r1 = piano.riconcilia(pianoT2(), [invenzione({ riusciti: null })], ora + 11 * H)
  assert.equal(r1[0].invenzione.esito, 'da-verificare')
  assert.deepEqual(oggi.passiDelPiano(pianoT2(), r1, ora + 11 * H).map((x) => [x.tipo, x.fase]), [['verifica', 'invenzione']])
})

test('Invenzione: senza l’esito dei lavori bastano le copie T2 che hai davvero', () => {
  const lav = [invenzione({ riusciti: null })]
  const ok = piano.riconcilia(pianoT2(), lav, ora + 11 * H, new Map([[11372, 10]]))
  assert.equal(ok[0].invenzione.esito, 'riuscita')
  assert.equal(ok[0].invenzione.verificataDa, 'blueprint')
  const poche = piano.riconcilia(pianoT2(), lav, ora + 11 * H, new Map([[11372, 4]]))
  assert.equal(poche[0].invenzione.esito, 'scarsa')
  assert.equal(poche[0].invenzione.runPossibili, 4)
  assert.deepEqual(oggi.passiDelPiano(pianoT2(), poche, ora + 11 * H).map((x) => [x.tipo, x.run]), [['scarsa', 4]])
  // Un piano salvato prima (senza i dati dell'invenzione) usa le copie, o chiede di verificare
  const vecchio = pianoT2(null)
  assert.equal(piano.riconcilia(vecchio, [invenzione({ riusciti: 1 })], ora + 11 * H)[0].invenzione.esito, 'da-verificare')
  assert.equal(piano.riconcilia(vecchio, [invenzione({ riusciti: 1 })], ora + 11 * H, new Map([[11372, 10]]))[0].invenzione.esito, 'riuscita')
})

test('Invenzione: un’invenzione di un altro prodotto non vale per il lotto, una pronta va consegnata', () => {
  const altro = piano.riconcilia(pianoT2(), [invenzione({ prodottoTipo: 99999, riusciti: 3 })], ora + 11 * H)
  assert.equal(altro[0].fasi.find((f) => f.fase === 'invenzione').avviati, 0)
  const pronta = piano.riconcilia(pianoT2(), [invenzione({ stato: 'ready', riusciti: null })], ora + 11 * H)
  assert.equal(pronta[0].invenzione.esito, 'in-attesa')
  assert.deepEqual(oggi.passiDelPiano(pianoT2(), pronta, ora + 11 * H).map((x) => [x.tipo, x.fase]), [['consegna', 'invenzione']])
})

test('Invenzione: i dati per verificarla si salvano con il piano e si controllano', () => {
  const testo = JSON.stringify(pianoT2())
  assert.deepEqual(piano.leggiPianoSalvato(testo).lotti[0].invenzione, { successiNecessari: 1, runPerCopia: 10, runDaInventare: 10 })
  const rotto = pianoT2({ successiNecessari: 'uno', runPerCopia: 10, runDaInventare: 10 })
  assert.equal(piano.leggiPianoSalvato(JSON.stringify(rotto)), null)
})

// ---------- requisito 3: consuntivo dei lotti industriali ----------

const giorno = (n, h = 12) => new Date(Date.UTC(2026, 10, n, h)).toISOString()
const compra = (id, n, typeId, quantity, unit_price) => ({ transaction_id: id, date: giorno(n), type_id: typeId, quantity, unit_price, is_buy: true })
const vende = (id, n, typeId, quantity, unit_price) => ({ transaction_id: id, date: giorno(n), type_id: typeId, quantity, unit_price, is_buy: false })
const tassa = (id, n, transazione, isk) => ({ id, date: giorno(n), ref_type: 'transaction_tax', amount: -isk, context_id: transazione, context_id_type: 'market_transaction_id' })
const produzione = (extra = {}) => ({
  lavoro: 900, tipo: 'produzione', inizio: giorno(2), fine: giorno(3), prodotto: 22, run: 10, pezzi: 10,
  materiali: [{ id: 34, q: 60 }], costoLavoro: 100, costoScienza: 0, stima: [], ...extra,
})

test('Consuntivo: materiali all’avvio, prodotti alla consegna, vendite dei prodotti con il loro costo', () => {
  const c = lotti.costruisciLotti([compra(1, 1, 34, 100, 5), vende(2, 4, 22, 4, 100)], [tassa(10, 4, 2, 10)], {}, undefined, [produzione()])
  const p = c.lotti.find((l) => l.id === 'P900')
  assert.equal(p.origine, 'prodotto')
  assert.equal(p.costo, 400) // 60 × 5 + 100
  assert.equal(p.industria.materiali, 300)
  assert.deepEqual(p.industria.mancano, [])
  assert.equal(p.vendite[0].costo, 160)
  assert.equal(p.risultato, 230) // 400 − 160 − 10
  assert.equal(c.utileIndustriale, 230)
  assert.equal(c.capitaleProdotti, 240)
  assert.equal(c.utileIndustrialeCompleto, true)
  // Il materiale usato non è più capitale del trading, e non è una vendita
  const m = c.lotti.find((l) => l.id === 'A1')
  assert.equal(m.quantitaResidua, 40)
  assert.equal(m.costoResiduo, 200)
  assert.deepEqual(m.consumi, [{ lavoro: 900, data: giorno(2), quantita: 60, costo: 300 }])
  assert.equal(m.vendite.length, 0)
  assert.equal(c.utileRealizzato, 0)
  assert.equal(c.capitaleImpegnato, 200)
})

test('Consuntivo: senza lavori la contabilità resta identica', () => {
  const tx = [compra(1, 1, 34, 100, 5), vende(2, 4, 34, 30, 7), compra(3, 5, 34, 10, 6), vende(4, 6, 34, 50, 8)]
  const reg = [tassa(10, 4, 2, 3)]
  assert.deepEqual(lotti.costruisciLotti(tx, reg, {}, undefined, []), lotti.costruisciLotti(tx, reg))
})

test('Consuntivo: un costo non noto per intero resta non noto, con la parte nota e il perché', () => {
  // Solo 50 pezzi di materiale comprati: 10 senza acquisto documentato
  const c = lotti.costruisciLotti([compra(1, 1, 34, 50, 5), vende(2, 4, 22, 4, 100)], [tassa(10, 4, 2, 10)], {}, undefined, [produzione()])
  const p = c.lotti.find((l) => l.id === 'P900')
  assert.equal(p.costo, null)
  assert.deepEqual(p.industria.mancano, ['materiali'])
  assert.equal(p.industria.pezziSenzaCosto, 10)
  assert.equal(p.industria.parziale, 350) // 250 di materiali + 100 di tassa
  assert.equal(c.lavoriSenzaCosto, 1)
  assert.equal(c.utileIndustriale, 0)
  assert.equal(c.utileIndustrialeCompleto, false)
  assert.equal(c.ricavoSenzaCosto.prodotto, 390) // incasso − tassa, senza costo
  // Ricetta o ME non noti, tassa non letta
  const d = lotti.costruisciLotti([compra(1, 1, 34, 100, 5)], [], {}, undefined, [produzione({ materiali: null, costoLavoro: null })])
  assert.deepEqual(d.lotti.find((l) => l.id === 'P900').industria.mancano, ['ricetta', 'tassa-lavoro'])
})

test('Consuntivo: un lavoro non consegnato è capitale in produzione, e una vendita prima della consegna non usa i suoi prodotti', () => {
  const c = lotti.costruisciLotti([compra(1, 1, 34, 100, 5)], [], {}, undefined, [produzione({ fine: null })])
  assert.equal(c.capitaleInProduzione, 400)
  assert.equal(c.capitaleInProduzioneCompleto, true)
  // Materiali senza acquisto documentato: la parte nota resta, ma il totale è dichiarato incompleto
  const m = lotti.costruisciLotti([compra(1, 1, 34, 50, 5)], [], {}, undefined, [produzione({ fine: null })])
  assert.equal(m.capitaleInProduzione, 350)
  assert.equal(m.capitaleInProduzioneCompleto, false)
  assert.equal(c.lotti.some((l) => l.id === 'P900'), false)
  // Vendita del giorno 2 (prima della consegna del giorno 3): non consuma il lotto prodotto
  const d = lotti.costruisciLotti([compra(1, 1, 34, 100, 5), vende(2, 2, 22, 1, 100)], [], {}, undefined, [produzione({ inizio: giorno(1, 13) })])
  assert.equal(d.lotti.find((l) => l.id === 'P900').quantitaResidua, 10)
  assert.equal(d.lotti.find((l) => l.id === 'V2').origine, 'sconosciuto')
})

test('Consuntivo: l’invenzione va in un fondo e ogni run prodotto con quelle copie ne prende la sua parte', () => {
  const inv = { lavoro: 800, tipo: 'invenzione', inizio: giorno(1, 14), fine: giorno(2), prodotto: 444, run: 3, pezzi: 0,
    materiali: [{ id: 55, q: 6 }], costoLavoro: 50, costoScienza: 0, runOttenuti: 10, stima: [] }
  const t2 = produzione({ lavoro: 901, prodotto: 33, run: 5, pezzi: 5, materiali: [{ id: 34, q: 10 }], costoScienza: null, daFondo: 444 })
  const c = lotti.costruisciLotti([compra(1, 1, 34, 100, 5), compra(2, 1, 55, 6, 25)], [], {}, undefined, [inv, t2])
  const p = c.lotti.find((l) => l.id === 'P901')
  // Fondo: 6 × 25 + 50 = 200 ISK per 10 run; 5 run prendono 100
  assert.equal(p.industria.scienza, 100)
  assert.equal(p.costo, 50 + 100 + 100)
  assert.equal(c.invenzioneDaAttribuire, 100)
  // Con l'esito dell'invenzione non noto, il costo dell'invenzione non è noto
  const d = lotti.costruisciLotti([compra(1, 1, 34, 100, 5), compra(2, 1, 55, 6, 25)], [], {}, undefined, [{ ...inv, runOttenuti: null }, t2])
  assert.deepEqual(d.lotti.find((l) => l.id === 'P901').industria.mancano, ['scienza'])
})

test('Consuntivo: i lavori si salvano una volta, con l’ME letto mentre erano in corso', () => {
  const esi = (extra = {}) => ({ job_id: 7, activity_id: 1, blueprint_type_id: 222, blueprint_id: 5001, product_type_id: 22, runs: 10,
    cost: 100, start_date: giorno(2), end_date: giorno(3), status: 'active', facility_id: STRUTTURA, ...extra })
  const primo = consuntivo.unisciLavori([], [esi(), esi({ job_id: 8, activity_id: 4 })], new Map([[5001, 10]]), giorno(2, 13))
  assert.equal(primo.length, 1) // la ricerca ME non entra
  assert.equal(primo[0].me, 10)
  assert.equal(primo[0].meDopo, false)
  // Consegnato: si aggiornano stato e consegna; l'ME resta quello di allora anche se il blueprint è cambiato
  const dopo = consuntivo.unisciLavori(primo, [esi({ status: 'delivered', completed_date: giorno(3, 14), successful_runs: 10 })], new Map([[5001, 8]]), giorno(4))
  assert.equal(dopo[0].stato, 'delivered')
  assert.equal(dopo[0].consegna, giorno(3, 14))
  assert.equal(dopo[0].me, 10)
  assert.equal(dopo[0].visto, giorno(2, 13))
  // Visto per la prima volta già consegnato: l'ME è segnato come letto dopo
  const tardi = consuntivo.unisciLavori([], [esi({ status: 'delivered' })], new Map([[5001, 10]]), giorno(4))
  assert.equal(tardi[0].meDopo, true)
  assert.equal(consuntivo.lavoriValidi(dopo), true)
  assert.equal(consuntivo.lavoriValidi([{ ...dopo[0], me: 'dieci' }]), false)
})

test('Consuntivo: dai lavori salvati ai lavori per la contabilità', () => {
  const r1 = { blueprint: 222, prodotto: 22, quantita: 2, tempo: 60, materiali: [{ id: 34, q: 100 }], skill: [], tech: 1, invenzione: null }
  const r2 = { blueprint: 444, prodotto: 33, quantita: 1, tempo: 60, materiali: [{ id: 34, q: 10 }], skill: [], tech: 2,
    invenzione: { blueprintT1: 222, probabilita: 0.3, run: 10, tempo: 60, materiali: [{ id: 55, q: 2 }], skill: [], codifica: 0, materialiT1: [] } }
  const base = { blueprintId: 1, riusciti: null, costo: 100, inizio: giorno(2), fine: giorno(3), consegna: giorno(3, 14), stato: 'delivered',
    luogo: ALTRA_STAZIONE, me: 10, meDopo: false, visto: giorno(2) }
  const lavori = [
    { ...base, id: 1, attivita: 1, blueprintTipo: 222, prodotto: 22, run: 10 },
    { ...base, id: 2, attivita: 8, blueprintTipo: 222, prodotto: 444, run: 3, riusciti: 1, luogo: STRUTTURA },
    { ...base, id: 3, attivita: 1, blueprintTipo: 444, prodotto: 33, run: 5, stato: 'active' },
    { ...base, id: 4, attivita: 1, blueprintTipo: 222, prodotto: 22, run: 1, stato: 'cancelled' },
    { ...base, id: 5, attivita: 1, blueprintTipo: 222, prodotto: 22, run: 1, me: null },
  ]
  const p = consuntivo.produzioniContabili(lavori, [r1, r2])
  assert.deepEqual(p.map((x) => x.lavoro), [1, 2, 3, 5])
  assert.deepEqual(p[0].materiali, [{ id: 34, q: 900 }]) // 100 × 10 run con ME 10
  assert.equal(p[0].pezzi, 20)
  assert.equal(p[0].fine, giorno(3, 14))
  assert.equal(p[0].costoScienza, 0)
  assert.equal(p[1].tipo, 'invenzione')
  assert.deepEqual(p[1].materiali, [{ id: 55, q: 6 }])
  assert.equal(p[1].runOttenuti, 10)
  assert.ok(p[1].stima.length >= 2) // struttura dei giocatori e decryptor
  assert.equal(p[2].daFondo, 444)
  assert.equal(p[2].fine, null) // non consegnato
  assert.equal(p[3].materiali, null) // ME non noto
})

// ---------- requisito 4: acquisti e preventivo verificati ----------

const verifica = await server.ssrLoadModule('/src/lib/verificaAcquisti.ts')
const vendita = (order_id, price, volume_remain, location_id = STAZIONE_HUB, type_id = 34) =>
  ({ order_id, type_id, location_id, price, volume_remain, is_buy_order: false })

test('Acquisti: prezzo limite, pezzi disponibili e mancanti sugli ordini veri della stazione', () => {
  const ordini = [vendita(1, 6, 50), vendita(2, 5, 30), vendita(3, 4, 100, ALTRA_STAZIONE), vendita(4, 9, 10), { ...vendita(5, 1, 999), is_buy_order: true }]
  const r = verifica.verificaRiga(34, 70, 350, ordini, STAZIONE_HUB)
  assert.equal(r.disponibili, 90) // solo la stazione dell'hub, solo vendite
  assert.equal(r.coperti, 70)
  assert.equal(r.mancano, 0)
  assert.equal(r.costoVero, 30 * 5 + 40 * 6)
  assert.equal(r.prezzoLimite, 6)
  assert.equal(r.ordini, 2)
  const poco = verifica.verificaRiga(34, 200, 1000, ordini, STAZIONE_HUB)
  assert.equal(poco.mancano, 110)
  assert.equal(poco.prezzoLimite, 9)
  const niente = verifica.verificaRiga(35, 5, 50, ordini, STAZIONE_HUB)
  assert.deepEqual([niente.costoVero, niente.prezzoLimite, niente.mancano], [null, null, 5])
})

test('Acquisti: la cassa del piano si rifà con i costi veri', () => {
  const ok = verifica.riassumiVerifica([verifica.verificaRiga(34, 70, 350, [vendita(1, 6, 100)], STAZIONE_HUB)], 1000, 1100, ora)
  assert.equal(ok.totaleVero, 420)
  assert.equal(ok.cassaVera, 1070) // 1000 − 350 + 420
  assert.equal(ok.basta, true)
  const caro = verifica.riassumiVerifica([verifica.verificaRiga(34, 70, 350, [vendita(1, 10, 100)], STAZIONE_HUB)], 1000, 1100, ora)
  assert.equal(caro.basta, false)
  const manca = verifica.riassumiVerifica([verifica.verificaRiga(34, 70, 350, [vendita(1, 1, 10)], STAZIONE_HUB)], 1000, 1e9, ora)
  assert.equal(manca.incompleti, 1)
  assert.equal(manca.basta, false)
})

test('Acquisti: la lista del piano porta la stima di ogni oggetto', () => {
  const d = dati(ricetta, { par: { ...par, linee: 1 } })
  const p = piano.pianifica([candidato(d)], risorse({ linee: [ora] }), 'utile', 1)
  const a = piano.acquistiPiano(p)
  assert.equal(a.length, 1)
  assert.equal(a[0].id, 11)
  assert.equal(a[0].stimato, a[0].quantita * 10) // prezzo di vendita di 11 nei dati: 10
})

test('Preventivo: si dice «corrisponde» solo se il gioco dà lo stesso importo, entro l’arrotondamento', () => {
  assert.equal(verifica.confrontaPreventivo(1234567.4, 1234567).esito, 'corrisponde')
  assert.equal(verifica.confrontaPreventivo(1234567, 1234570).esito, 'diverso')
  assert.equal(verifica.confrontaPreventivo(1000, 1003, 3).esito, 'corrisponde') // tre lavori, tre arrotondamenti
  const d = verifica.confrontaPreventivo(1000, 1100)
  assert.equal(d.differenza, 100)
  assert.ok(Math.abs(d.relativa - 100 / 1100) < 1e-12)
  // Importi scritti come nel gioco
  assert.equal(verifica.leggiIsk('1.234.567,89 ISK'), 1234567.89)
  assert.equal(verifica.leggiIsk('1,234,567.89'), 1234567.89)
  assert.equal(verifica.leggiIsk('1 234 567'), 1234567)
  assert.equal(verifica.leggiIsk('1.500'), 1500)
  assert.equal(verifica.leggiIsk('12,5'), 12.5)
  assert.equal(verifica.leggiIsk('dieci'), null)
  assert.equal(verifica.leggiIsk(''), null)
})
