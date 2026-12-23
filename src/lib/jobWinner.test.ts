import { describe, expect, it } from 'vitest'
import { splitContractors, suggestedWinner, winnerRows } from './jobWinner'
import type { Customer } from './types'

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

describe('contractors on a project', () => {
  const customers = [['a', 'Alder'], ['b', 'Birch'], ['c', 'Cedar']].map(([id, company]) => ({ id, company }) as Customer)
  const link = (customer_id: string, won_through = false) => ({ bid_id: 'bid', customer_id, won_through })
  it('lists the winner first, then by name, and offers only the rest', () => {
    const { linked, available } = splitContractors(customers, [link('b'), link('a'), link('c', true)])
    expect(linked.map(c => c.company)).toEqual(['Cedar', 'Alder', 'Birch'])
    expect(available).toEqual([])
    expect(splitContractors(customers, [link('b')]).available.map(c => c.id)).toEqual(['a', 'c'])
  })
  it('still lists a linked contractor missing from the company list', () => {
    expect(splitContractors([], [link('z')]).linked[0].company).toBe('Unnamed contractor')
  })
})
