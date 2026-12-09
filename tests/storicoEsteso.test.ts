import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contieneSegreti, creaBackup, dividiEccedenze, leggiBackup, preparaRipristino, type Memoria } from '../src/lib/backup.ts'
import { unisciPerId } from '../src/lib/letturaStorico.ts'

function memoria(voci: Record<string, string>): Memoria {
  const m = new Map(Object.entries(voci))
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size
    },
  }
}

const tr = (id: number) => ({
  transaction_id: id,
  date: new Date(Date.parse('2026-01-01T00:00:00Z') + id * 60_000).toISOString(),
  type_id: 34,
  quantity: 1,
  unit_price: 5,
  is_buy: id % 2 === 0,
})
const perId = (x: { transaction_id: number }) => x.transaction_id
const perData = (x: { date: string }) => x.date

test('archivio crescente: unione per ID, niente doppioni, dal più recente', () => {
  const u = unisciPerId([tr(1), tr(2), tr(3)], [tr(3), tr(4)], perId, perData)
  assert.deepEqual(u.map(perId), [4, 3, 2, 1])
})

test('backup e ripristino oltre le 10.000 voci: niente perso, niente token, finestra in localStorage', () => {
  const N = 10_050
  const tutte = Array.from({ length: N }, (_, i) => tr(i + 1)).reverse()
  const sessione = JSON.stringify({ characterId: 7, characterName: 'Prova', accessToken: 'segreto-a', refreshToken: 'segreto-r' })
  // La memoria «completa» del backup vede anche l'archivio: tutte le voci
  const f = creaBackup(memoria({ 'ta.sessione': sessione, 'ta.transazioni': JSON.stringify(tutte) }), 'prova')
  const testo = JSON.stringify(f)
  assert.equal(contieneSegreti(testo), false)
  assert.ok(!testo.includes('segreto-a') && !testo.includes('segreto-r'))
  assert.equal((f.personaggi[0].dati['ta.transazioni'] as unknown[]).length, N)

  // Ripristino su un browser che ha solo la finestra recente
  const letto = leggiBackup(testo)
  assert.ok(letto.ok)
  const dest = memoria({ 'ta.sessione': sessione, 'ta.transazioni': JSON.stringify(tutte.slice(0, 100)) })
  const r = preparaRipristino(dest, letto.file, { modo: 'unisci', personaggi: [7], comuni: false })
  const { scritture, eccedenze } = dividiEccedenze(r.scritture, 7, 10_000)
  const finestra = JSON.parse(scritture['ta.transazioni']!) as { transaction_id: number }[]
  assert.equal(finestra.length, 10_000)
  assert.equal(finestra[0].transaction_id, N) // la più recente
  assert.equal(eccedenze.length, 1)
  assert.equal(eccedenze[0].id, 7)
  assert.equal(eccedenze[0].tipo, 'transazioni')
  const ids = new Set([...finestra.map(perId), ...(eccedenze[0].voci as { transaction_id: number }[]).map(perId)])
  assert.equal(ids.size, N) // finestra + archivio = tutte
})

test('dividiEccedenze: anche i personaggi parcheggiati, e gli elenchi corti restano come sono', () => {
  const lungo = Array.from({ length: 15 }, (_, i) => tr(i + 1)).reverse()
  const parcheggio = JSON.stringify({ nome: 'Altro', sessione: null, dati: { 'ta.transazioni': JSON.stringify(lungo), 'ta.usi': '{}' } })
  const corto = JSON.stringify(lungo.slice(0, 3))
  const { scritture, eccedenze } = dividiEccedenze({ 'ta.pg.9': parcheggio, 'ta.transazioni': corto }, 7, 10)
  assert.equal(scritture['ta.transazioni'], corto)
  const p = JSON.parse(scritture['ta.pg.9']!) as { dati: Record<string, string> }
  assert.equal((JSON.parse(p.dati['ta.transazioni']) as unknown[]).length, 10)
  assert.equal(p.dati['ta.usi'], '{}')
  assert.deepEqual(eccedenze.map((e) => [e.id, e.tipo, e.voci.length]), [[9, 'transazioni', 15]])
})
