import { describe, expect, it } from 'vitest'
import { gaugePercent, gaugePoint, needleAngle, shareOf } from './gauge'

describe('gauge', () => {
  it('has no share without a total', () => {
    expect(shareOf(5, 0)).toBeNull()
    expect(shareOf(0, 8)).toBe(0)
    expect(shareOf(12, 8)).toBe(1.5)
    expect(gaugePercent(null)).toBe('—')
    expect(gaugePercent(1.5)).toBe('150%')
  })
  it('stops the needle at both ends of the dial', () => {
    expect([gaugePoint(null), gaugePoint(-1), gaugePoint(.5), gaugePoint(2)]).toEqual([0, 0, 50, 100])
    expect([gaugePoint(1, true), gaugePoint(1.1, true), gaugePoint(3, true)].map(Math.round)).toEqual([80, 88, 100])
    expect([0, 50, 100].map(needleAngle)).toEqual([-90, 0, 90])
  })
})
