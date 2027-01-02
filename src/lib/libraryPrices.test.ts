import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkedAgo, priceState, sentenceCase, unitWords } from './libraryPrices'

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()

describe('library prices', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime('2026-12-25T18:00:00Z') })
  afterEach(() => vi.useRealTimers())

  it('flags a price on the day it reaches the limit, and a missing one always', () => {
    expect(priceState({ cost: 5, cost_updated_at: ago(89) }, 90)).toBe('ok')
    expect(priceState({ cost: 5, cost_updated_at: ago(90) }, 90)).toBe('old')
    expect(priceState({ cost: null, cost_updated_at: ago(0) }, 90)).toBe('missing')
    expect(priceState({ cost: 0, cost_updated_at: ago(0) }, 90)).toBe('ok')
  })

  it('says how long ago in words', () => {
    expect([0, 1, 59, 60, 122, 729, 731].map(days => checkedAgo(ago(days))))
      .toEqual(['Today', 'Yesterday', '59 days ago', '60 days ago', '4 months ago', '23 months ago', '2 years ago'])
  })

  it('reads units and categories as words', () => {
    expect([unitWords('EACH'), unitWords('SQ/FT'), unitWords('BOX')]).toEqual(['each', 'per sq ft', 'per box'])
    expect(sentenceCase('WOOD PANEL')).toBe('Wood panel')
  })
})
