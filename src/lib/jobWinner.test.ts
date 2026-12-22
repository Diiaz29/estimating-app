import { describe, expect, it } from 'vitest'
import { suggestedWinner, winnerRows } from './jobWinner'

describe('job conversion', () => {
  const links = ['one', 'two'].map(customer_id => ({ bid_id: 'bid', customer_id, won_through: false }))
  it('requires a choice for no linked contractor or several candidates', () => {
    expect(suggestedWinner([])).toBe('')
    expect(suggestedWinner(links)).toBe('')
    expect(() => winnerRows('bid', links, '')).toThrow()
  })
  it('preselects a sole contractor or a single recorded winner', () => {
    expect(suggestedWinner(links.slice(0, 1))).toBe('one')
    expect(suggestedWinner(winnerRows('bid', links, 'two'))).toBe('two')
  })
  it('preserves losing links and records exactly one winner even when adding a new contractor', () => {
    const previous = winnerRows('bid', links, 'two')
    expect(winnerRows('bid', previous, 'one')).toEqual([{ ...links[0], won_through: true }, links[1]])
    expect(winnerRows('bid', previous, 'three')).toEqual([...links, { bid_id: 'bid', customer_id: 'three', won_through: true }])
  })
})
