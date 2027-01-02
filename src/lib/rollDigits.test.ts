import { expect, it } from 'vitest'
import { reelsFor, wentUp } from './rollDigits'

it('spins every digit the first time, each ending on its own number and lasting longer to the right', () => {
  const reels = reelsFor('$96,400')
  expect(reels.map(r => r.char).join('')).toBe('$96,400')
  expect(reels.map(r => r.strip?.at(-1) ?? r.char)).toEqual(['$', 9, 6, ',', 4, 0, 0])
  const lengths = reels.flatMap(r => r.strip ? [r.strip.length] : [])
  expect(lengths).toEqual([...lengths].sort((a, b) => a - b))
  expect(reels.every(r => !r.strip || r.strip.every(d => d >= 0 && d <= 9))).toBe(true)
})
it('turns only the digits that changed afterwards', () => {
  expect(reelsFor('$1,250.00', '$1,230.00').map(r => r.strip)).toEqual([null, null, null, null, [3, 4, 5], null, null, null, null])
  expect(reelsFor('$98', '$101').map(r => r.strip)).toEqual([null, [0, 9], [1, 0, 9, 8]])
})
it('lines up from the right when the amount gets longer', () => {
  expect(reelsFor('$1,005', '$995').map(r => r.strip?.[0])).toEqual([undefined, 0, undefined, 9, 9, undefined])
})
it('knows which way an amount went, below zero too', () => {
  expect([wentUp('$10', '$20'), wentUp('$20', '$10'), wentUp('\u2212$20', '\u2212$10'), wentUp('$5', '-$5')]).toEqual([true, false, true, false])
})
