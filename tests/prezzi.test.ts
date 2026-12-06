import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prezzoAlTick, prezzoSotto, prezzoValido, testoPerIlGioco } from '../src/lib/prezzi.ts'

test('un tick sotto il concorrente, con gli scatti del gioco (4 cifre significative)', () => {
  assert.equal(prezzoSotto(10_000), 9_999)
  assert.equal(prezzoSotto(1_000), 999.9)
  assert.equal(prezzoSotto(100), 99.99)
  assert.equal(prezzoSotto(12_345_000), 12_340_000)
  assert.equal(prezzoSotto(1_000_000), 999_900)
  assert.equal(prezzoSotto(0.02), 0.01)
  assert.equal(prezzoSotto(0.01), 0.01) // sotto 0,01 non si va
})

test('ogni proposta è un prezzo che il gioco accetta, e il testo copiato è lo stesso prezzo', () => {
  for (const c of [0.05, 0.99, 1, 9.99, 10, 99.99, 100, 999.9, 1000, 9999, 10000, 123456, 1e6, 987654321]) {
    const p = prezzoSotto(c)
    assert.ok(prezzoValido(p), `${c} → ${p}`)
    assert.ok(p < c || c === 0.01)
    assert.equal(Number(testoPerIlGioco(p)), p)
  }
})

test('prezzi scritti a mano: fuori scatto non valido, con i vicini validi', () => {
  assert.equal(prezzoValido(9999.99), false) // la vecchia proposta «−0,01» per 10.000
  assert.equal(prezzoValido(9999), true)
  assert.equal(prezzoValido(0.009), false)
  assert.equal(prezzoAlTick(12_345.6, 'giu'), 12_340)
  assert.equal(prezzoAlTick(12_345.6, 'su'), 12_350)
})
