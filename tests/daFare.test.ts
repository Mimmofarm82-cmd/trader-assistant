import { test } from 'node:test'
import assert from 'node:assert/strict'

const memoria = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => memoria.get(k) ?? null,
  setItem: (k: string, v: string) => void memoria.set(k, v),
  removeItem: (k: string) => void memoria.delete(k),
}
const { pubblica, tutteLeCose, coseNascoste, nascondi, rimetti, rimettiTutte } = await import('../src/lib/daFare.ts')

const cosa = (id: string, priorita: 1 | 2 | 3 = 1) => ({ id, fonte: 'ordini' as const, priorita, icona: '📤', titolo: id })

test('da fare: «Non ora» toglie la cosa dalla lista e «Rimetti» la riporta', () => {
  pubblica('ordini', [cosa('ordine-1'), cosa('ordine-2'), cosa('ordine-3', 2)])
  nascondi('ordine-2')
  assert.deepEqual(tutteLeCose().map((c) => c.id), ['ordine-1', 'ordine-3'])
  assert.deepEqual(coseNascoste().map((c) => c.id), ['ordine-2'])
  // ripubblicata (nuovo controllo degli ordini): resta nascosta
  pubblica('ordini', [cosa('ordine-1'), cosa('ordine-2')])
  assert.deepEqual(tutteLeCose().map((c) => c.id), ['ordine-1'])
  rimetti('ordine-2')
  assert.deepEqual(tutteLeCose().map((c) => c.id), ['ordine-1', 'ordine-2'])
  nascondi('ordine-1')
  nascondi('ordine-2')
  assert.equal(tutteLeCose().length, 0)
  rimettiTutte()
  assert.equal(coseNascoste().length, 0)
})

test('da fare: le cose in «Non ora» da più di 30 giorni si dimenticano', () => {
  memoria.set('ta.da-fare-nascoste', JSON.stringify({ 'ordine-1': Date.now() - 31 * 86_400_000, 'ordine-2': Date.now() }))
  pubblica('ordini', [cosa('ordine-1'), cosa('ordine-2')])
  assert.deepEqual(tutteLeCose().map((c) => c.id), ['ordine-1'])
})
