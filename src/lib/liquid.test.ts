import { describe, expect, it } from 'vitest'
import { bodies, liquidPath } from './liquid'

const details = { left: 10, right: 90 }, estimate = { left: 90, right: 180 }, costs = { left: 480, right: 550 }
const points = (path: string) => [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [+x, +y])
const reach = (path: string) => { const x = points(path).map(p => p[0]); return [Math.min(...x), Math.max(...x)] }

describe('the blob between tabs', () => {
  it('starts as the old tab and ends as the new one', () => {
    for (const [a, b] of [[details, estimate], [costs, details]]) {
      for (const [t, tab] of [[0, a], [1, b]] as const) {
        const [left, right] = reach(liquidPath(a, b, 4, 40, t))
        expect(Math.abs(left - tab.left)).toBeLessThan(1.5)
        expect(Math.abs(right - tab.right)).toBeLessThan(1.5)
      }
    }
  })

  it('is always there, and never taller than a tab', () => {
    for (let t = 0; t <= 1; t += 0.02) {
      const path = liquidPath(details, costs, 4, 40, t)
      expect(path).not.toBe('')
      for (const [, y] of points(path)) { expect(y).toBeGreaterThanOrEqual(4); expect(y).toBeLessThanOrEqual(44) }
    }
  })

  it('crosses as a small drop', () => {
    const [left, right] = reach(liquidPath(details, costs, 0, 40, 0.48))
    expect(left).toBeGreaterThan(details.right)
    expect(right).toBeLessThan(costs.left)
    expect(right - left).toBeLessThan(70)
  })

  it('moves the same way in both directions', () => {
    const there = bodies(details, costs, 40, 0.3), mirrored = bodies({ left: -90, right: -10 }, { left: -550, right: -480 }, 40, 0.3)
    expect(mirrored.map(i => [-i.to, -i.from, i.r].map(Math.round))).toEqual(there.map(i => [i.from, i.to, i.r].map(Math.round)))
  })
})
