import { expect, it } from 'vitest'
import { ringPieces } from './ring'

it('cuts the ring by share, open at the bottom', () => {
  const [half, other] = ringPieces([50, 50])
  expect(half.path.startsWith('M')).toBe(true)
  // The first piece ends just left of the top, and the second starts just right of it.
  expect(Number(half.path.split('1 1 ').at(-1)!.split('L')[0].split('0 0 1 ').at(-1)!.split(' ')[0])).toBeLessThan(100)
  expect(Number(other.path.slice(1).split(' ')[0])).toBeGreaterThan(100)
})
it('turns the long way for a piece over two thirds and never breaks on a sliver', () => {
  const [big, tiny] = ringPieces([999, 1])
  expect(big.path).toContain(' 0 1 1 ')
  expect(tiny.path).not.toContain('NaN')
  expect(tiny.corner).toBeGreaterThan(0)
  expect(tiny.corner).toBeLessThan(1)
  expect(ringPieces([])).toEqual([])
})
