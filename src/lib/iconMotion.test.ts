import { expect, it } from 'vitest'
import { scribble } from './iconMotion'

it('writes a line from the left, as far as it has got', () => {
  expect(scribble(8, 12, 8, .5, 0).split('L').at(-1)).toBe('12 12')
})
it('settles into the straight printed line', () => {
  const points = scribble(8, 12, 8, 1, 0).slice(1).split('L')
  expect(points.every(p => p.endsWith(' 12'))).toBe(true)
  expect(points.at(-1)).toBe('16 12')
})
