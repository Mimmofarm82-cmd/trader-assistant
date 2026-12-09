import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applicaRipristino, contieneSegreti, creaBackup, leggiBackup, preparaRipristino, SCHEMA, type Memoria,
} from '../src/lib/backup.ts'

class Finta implements Memoria {
  m = new Map<string, string>()
  get length() { return this.m.size }
  key(i: number) { return [...this.m.keys()][i] ?? null }
  getItem(k: string) { return this.m.get(k) ?? null }
  setItem(k: string, v: string) { this.m.set(k, v) }
  removeItem(k: string) { this.m.delete(k) }
}

const tr = (id: number, data = '2026-11-0' + ((id % 9) + 1) + 'T10:00:00Z') => ({
  transaction_id: id, date: data, type_id: 34, quantity: 10, unit_price: 5, is_buy: id % 2 === 0, location_id: 1,
})

function browser() {
  const mem = new Finta()
  mem.setItem('ta.sessione', JSON.stringify({ characterId: 111, characterName: 'Pilota Uno', accessToken: 'SEGRETO-A', refreshToken: 'SEGRETO-R' }))
  mem.setItem('ta.pkce', JSON.stringify({ code_verifier: 'SEGRETO-P' }))
  mem.setItem('ta.transazioni', JSON.stringify([tr(1), tr(2)]))
  mem.setItem('ta.registro', JSON.stringify([{ id: 9, date: '2026-11-01T10:00:00Z', ref_type: 'brokers_fee', amount: -3 }]))
  mem.setItem('ta.origini', JSON.stringify({ 1230: 'estratto' }))
  mem.setItem('ta.impostazioni', JSON.stringify({ hubIndice: 2, lingua: 'it' }))
  mem.setItem('ta.nascosti', JSON.stringify([5, 6]))
  mem.setItem('ta.pg.222', JSON.stringify({ nome: 'Pilota Due', sessione: JSON.stringify({ refreshToken: 'SEGRETO-2' }), dati: { 'ta.transazioni': JSON.stringify([tr(50)]) } }))
  return mem
}

test('il backup contiene i dati dei personaggi ma nessun segreto', () => {
  const mem = browser()
  const f = creaBackup(mem, 'prova', new Date('2026-12-06T10:00:00Z'))
  const testo = JSON.stringify(f)
  assert.equal(f.schema, SCHEMA)
  assert.deepEqual(f.personaggi.map((p) => p.id), [111, 222])
  assert.equal((f.personaggi[0].dati['ta.transazioni'] as unknown[]).length, 2)
  assert.ok(!/SEGRETO/.test(testo))
  assert.ok(!contieneSegreti(testo))
  assert.ok(contieneSegreti('{"refresh_token":"x"}'))
})

test('due importazioni dello stesso file non duplicano i record', () => {
  const sorgente = browser()
  const testo = JSON.stringify(creaBackup(sorgente, 'prova'))
  const letto = leggiBackup(testo)
  assert.ok(letto.ok)
  const mem = browser()
  mem.setItem('ta.transazioni', JSON.stringify([tr(1)])) // ne manca una
  const scelte = { modo: 'unisci' as const, personaggi: [111, 222], comuni: false }
  const r1 = preparaRipristino(mem, letto.file, scelte)
  applicaRipristino(mem, r1.scritture)
  assert.equal(JSON.parse(mem.getItem('ta.transazioni')!).length, 2)
  const r2 = preparaRipristino(mem, letto.file, scelte)
  assert.deepEqual(r2.scritture, {}) // niente da cambiare la seconda volta
  applicaRipristino(mem, r2.scritture)
  assert.equal(JSON.parse(mem.getItem('ta.transazioni')!).length, 2)
})

test('un file rotto o di un altro programma viene rifiutato e non cambia niente', () => {
  assert.deepEqual(leggiBackup('{ non è json'), { ok: false, errore: { codice: 'non-json' } })
  assert.deepEqual(leggiBackup('{"ciao":1}'), { ok: false, errore: { codice: 'formato' } })
  const buono = creaBackup(browser(), 'prova')
  const rotto = structuredClone(buono) as unknown as { personaggi: { dati: Record<string, unknown> }[] }
  rotto.personaggi[0].dati['ta.transazioni'] = [{ transaction_id: 'x' }]
  const r = leggiBackup(JSON.stringify(rotto))
  assert.deepEqual(r, { ok: false, errore: { codice: 'struttura', dove: 'ta.transazioni' } })
  const futuro = { ...buono, schema: SCHEMA + 1 }
  assert.equal((leggiBackup(JSON.stringify(futuro)) as { ok: false; errore: { codice: string } }).errore.codice, 'versione-nuova')
})

test('chiavi non ammesse nel file vengono ignorate, mai scritte', () => {
  const f = creaBackup(browser(), 'prova') as unknown as { personaggi: { dati: Record<string, unknown> }[]; comuni: Record<string, unknown> }
  f.personaggi[0].dati['ta.sessione'] = { accessToken: 'X' }
  f.comuni['ta.pkce'] = { code_verifier: 'Y' }
  const letto = leggiBackup(JSON.stringify(f))
  assert.ok(letto.ok)
  assert.deepEqual(letto.ignorate, ['ta.pkce', 'ta.sessione'])
  const mem = new Finta()
  const r = preparaRipristino(mem, letto.file, { modo: 'sostituisci', personaggi: [111, 222], comuni: true })
  assert.ok(!Object.keys(r.scritture).includes('ta.sessione'))
  assert.ok(!Object.keys(r.scritture).includes('ta.pkce'))
  assert.throws(() => applicaRipristino(mem, { 'ta.sessione': '{}' }))
})

test('i dati di un altro personaggio non sostituiscono quelli del personaggio attivo', () => {
  const letto = leggiBackup(JSON.stringify(creaBackup(browser(), 'prova')))
  assert.ok(letto.ok)
  const mem = new Finta()
  mem.setItem('ta.sessione', JSON.stringify({ characterId: 333, characterName: 'Terzo' }))
  mem.setItem('ta.transazioni', JSON.stringify([tr(77)]))
  const r = preparaRipristino(mem, letto.file, { modo: 'sostituisci', personaggi: [111, 222], comuni: false })
  assert.deepEqual(r.personaggi.map((p) => p.destinazione), ['nuovo', 'nuovo'])
  applicaRipristino(mem, r.scritture)
  assert.equal(JSON.parse(mem.getItem('ta.transazioni')!)[0].transaction_id, 77) // intatto
  const parch = JSON.parse(mem.getItem('ta.pg.111')!)
  assert.equal(parch.sessione, null) // nessun login dal backup
  assert.equal(JSON.parse(parch.dati['ta.transazioni']).length, 2)
})

test('un personaggio già collegato conserva la sua sessione', () => {
  const letto = leggiBackup(JSON.stringify(creaBackup(browser(), 'prova')))
  assert.ok(letto.ok)
  const mem = browser()
  const r = preparaRipristino(mem, letto.file, { modo: 'unisci', personaggi: [222], comuni: false })
  assert.equal(r.personaggi[1].destinazione, 'collegato')
  applicaRipristino(mem, r.scritture)
  assert.match(JSON.parse(mem.getItem('ta.pg.222')!).sessione, /SEGRETO-2/)
})

test('«Unisci» tiene i dati di questo browser sui conflitti, «Sostituisci» quelli del file; si può annullare', () => {
  const sorgente = browser()
  sorgente.setItem('ta.transazioni', JSON.stringify([{ ...tr(1), unit_price: 999 }, tr(2)]))
  const letto = leggiBackup(JSON.stringify(creaBackup(sorgente, 'prova')))
  assert.ok(letto.ok)

  const mem = browser()
  const unisci = preparaRipristino(mem, letto.file, { modo: 'unisci', personaggi: [111], comuni: false })
  const conto = unisci.personaggi[0].chiavi.find((c) => c.chiave === 'ta.transazioni')!
  assert.equal(conto.conflitti, 1)
  assert.equal(conto.uguali, 1)
  assert.equal(unisci.scritture['ta.transazioni'], undefined)

  const prima = mem.getItem('ta.transazioni')
  const sost = preparaRipristino(mem, letto.file, { modo: 'sostituisci', personaggi: [111], comuni: false })
  const precedenti = applicaRipristino(mem, sost.scritture)
  assert.equal(JSON.parse(mem.getItem('ta.transazioni')!).find((x: { transaction_id: number }) => x.transaction_id === 1).unit_price, 999)
  applicaRipristino(mem, precedenti) // annulla
  assert.equal(mem.getItem('ta.transazioni'), prima)
})

test('se la memoria si riempie a metà, il ripristino rimette tutto com\'era', () => {
  const mem = browser()
  const prima = new Map(mem.m)
  const piena = new (class extends Finta {
    scritte = 0
    setItem(k: string, v: string) {
      if (++this.scritte === 2) throw new Error('QuotaExceededError')
      super.setItem(k, v)
    }
  })()
  prima.forEach((v, k) => piena.m.set(k, v))
  assert.throws(() => applicaRipristino(piena, { 'ta.transazioni': '[]', 'ta.registro': '[]', 'ta.nascosti': '[]' }))
  assert.deepEqual(piena.m, prima)
})

test('le impostazioni del file si ripristinano solo se scelto', () => {
  const sorgente = browser()
  sorgente.setItem('ta.impostazioni', JSON.stringify({ hubIndice: 4 }))
  const letto = leggiBackup(JSON.stringify(creaBackup(sorgente, 'prova')))
  assert.ok(letto.ok)
  const mem = browser()
  const no = preparaRipristino(mem, letto.file, { modo: 'sostituisci', personaggi: [], comuni: false })
  assert.deepEqual(no.scritture, {})
  const si = preparaRipristino(mem, letto.file, { modo: 'sostituisci', personaggi: [], comuni: true })
  assert.equal(JSON.parse(si.scritture['ta.impostazioni']!).hubIndice, 4)
  const unisci = preparaRipristino(mem, letto.file, { modo: 'unisci', personaggi: [], comuni: true })
  assert.equal(unisci.scritture['ta.impostazioni'], undefined) // con «Unisci» restano quelle di questo browser
})

test('il piano di produzione seguito va nel backup, si ripristina per personaggio e un piano rovinato blocca il file', () => {
  const piano = (id: number, creato: number) => ({
    versione: 1, characterId: id, creato, sistema: 30000142, obiettivo: 'utile', orizzonteGiorni: 7, cassa: 1e8, cassaImpegnata: 2e7,
    lotti: [{ prodotto: 587, blueprint: 691, blueprintT1: null, run: 10, cassa: 2e7, utile: 3e6, fineProduzione: creato + 1e6,
      lavori: [{ fase: 'produzione', blueprint: 691, run: 10, posto: 0, inizio: creato, fine: creato + 1e6 }] }],
    nomi: { '587': 'Rifter' },
  })
  const sorgente = browser()
  sorgente.setItem('ta.piano-industria', JSON.stringify({ 111: piano(111, 1000), 222: piano(222, 2000) }))
  const testo = JSON.stringify(creaBackup(sorgente, 'prova'))
  assert.ok(!contieneSegreti(testo))
  const letto = leggiBackup(testo)
  assert.ok(letto.ok)
  assert.deepEqual(Object.keys(letto.file.comuni['ta.piano-industria'] as object), ['111', '222'])

  // «Unisci»: il piano che questo browser segue già resta; quello che manca si aggiunge
  const mem = browser()
  mem.setItem('ta.piano-industria', JSON.stringify({ 111: piano(111, 5000) }))
  const unisci = preparaRipristino(mem, letto.file, { modo: 'unisci', personaggi: [], comuni: true })
  const dopo = JSON.parse(unisci.scritture['ta.piano-industria']!)
  assert.equal(dopo['111'].creato, 5000)
  assert.equal(dopo['222'].creato, 2000)

  // Un piano messo sotto un altro personaggio, o senza lavori validi, rende il file non valido: non cambia niente
  const f = JSON.parse(testo)
  f.comuni['ta.piano-industria'] = { 111: piano(222, 1) }
  assert.deepEqual(leggiBackup(JSON.stringify(f)), { ok: false, errore: { codice: 'struttura', dove: 'ta.piano-industria' } })
  f.comuni['ta.piano-industria'] = { 111: { ...piano(111, 1), lotti: [{ prodotto: 587, blueprint: 691, run: 'tanti', lavori: [] }] } }
  assert.deepEqual(leggiBackup(JSON.stringify(f)), { ok: false, errore: { codice: 'struttura', dove: 'ta.piano-industria' } })
})
