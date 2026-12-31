import { describe, expect, it } from 'vitest'
import { gaugeArcs, gaugePercent, shareOf } from './gauge'

describe('gauge', () => {
  it('has no share without a total', () => {
    expect(shareOf(5, 0)).toBeNull()
    expect(shareOf(0, 8)).toBe(0)
    expect(shareOf(12, 8)).toBe(1.5)
    expect(gaugePercent(null)).toBe('—')
    expect(gaugePercent(1.5)).toBe('150%')
  })
  it('fills the ring and stops at its ends', () => {
    expect([null, -1, .5, 2].map(s => gaugeArcs(s).fill)).toEqual([0, 0, 50, 100])
    expect(gaugeArcs(2).over).toBeNull()
  })
  it('puts anything past a limit on its own piece', () => {
    expect(gaugeArcs(1, true)).toMatchObject({ fill: 77, main: 77, pastFrom: 83, past: 17, over: null })
    expect(gaugeArcs(1.125, true).over).toBeCloseTo(8.5)
    expect(gaugeArcs(9, true).over).toBe(17)
  })
})
