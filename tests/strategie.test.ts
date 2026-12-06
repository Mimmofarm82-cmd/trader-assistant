import test from 'node:test'
import assert from 'node:assert/strict'
import { applica, archivioValido, esportaStrategia, importaStrategia, validaStrategia, type Strategia } from '../src/lib/strategie.ts'

const s: Strategia = {
  id: 'a', nome: 'Minerali sicuri',
  gruppo: { tipo: 'tutte', regole: [
    { campo: 'margine', op: '>=', valore: 8 },
    { campo: 'rischio', op: '<=', valore: 'medio' },
    { tipo: 'almeno-una', regole: [{ campo: 'categoria', op: '=', valore: 'Materials' }, { campo: 'volume', op: '>=', valore: 100_000 }] },
  ] },
}

test('strategie: E/O con spiegazione di ogni condizione', () => {
  assert.deepEqual(validaStrategia(s), [])
  const si = applica(s.gruppo, { margine: 10, rischio: 'basso', categoria: 'materials', volume: 5 })
  assert.equal(si.passa, true)
  assert.equal(si.spiegazioni.length, 4)
  const no = applica(s.gruppo, { margine: 10, rischio: 'alto', categoria: 'Ships', volume: 500_000 })
  assert.equal(no.passa, false)
  assert.equal(no.spiegazioni.find((x) => x.condizione.campo === 'rischio')!.ok, false)
})

test('strategie: un dato mancante non fa mai passare la condizione', () => {
  const r = applica(s.gruppo, { rischio: 'basso', categoria: 'Materials' })
  assert.equal(r.passa, false)
  assert.equal(r.spiegazioni[0].mancante, true)
  const o = applica({ tipo: 'almeno-una', regole: [{ campo: 'durata', op: '<=', valore: 3 }] }, { durata: NaN })
  assert.equal(o.passa, false)
})

test('strategie: errori di valore, operatore, campo e combinazioni impossibili', () => {
  const errori = validaStrategia({ id: 'x', nome: '', gruppo: { tipo: 'tutte', regole: [
    { campo: 'margine', op: '>=', valore: 20 }, { campo: 'margine', op: '<=', valore: 10 },
    { campo: 'rischio', op: '>=', valore: 'altissimo' }, { campo: 'volume', op: '=', valore: 3 }, { campo: 'eval', op: '>=', valore: 1 },
  ] } })
  assert.deepEqual(errori.map((e) => e.codice).sort(), ['campo', 'impossibile', 'nome', 'operatore', 'valore'])
})

test('strategie: esporta e importa; file malformati o con codice non vengono applicati', () => {
  const f = esportaStrategia(s)
  const r = importaStrategia(f, 'nuovo')
  assert.ok(r.ok)
  assert.deepEqual(r.ok && r.strategia.gruppo, s.gruppo)
  assert.equal(importaStrategia('{', 'n').ok, false)
  assert.equal(importaStrategia(JSON.stringify({ formato: 'altro', versione: 1, strategia: {} }), 'n').ok, false)
  const conCodice = JSON.parse(f)
  conCodice.strategia.gruppo.regole[0].valore = 'alert(1)'
  assert.equal(importaStrategia(JSON.stringify(conCodice), 'n').ok, false)
  // campi in più nel file vengono scartati
  const extra = JSON.parse(f)
  extra.strategia.gruppo.regole[0].script = 'x'
  const e = importaStrategia(JSON.stringify(extra), 'n')
  assert.ok(e.ok && !('script' in (e.strategia.gruppo.regole[0] as object)))
  assert.equal(archivioValido({ attiva: 'a', elenco: [s] }), true)
  assert.equal(archivioValido({ attiva: 'a', elenco: [{ ...s, nome: '' }] }), false)
})
